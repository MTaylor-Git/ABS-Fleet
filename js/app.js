// ABS Fleet: the screens. Board of locations with draggable vehicles, the
// vehicle page (details, service records, photos, history), settings,
// Excel export / import and the Google Drive sync button.
import * as store from './store.js';
import * as drive from './drive.js';
import * as sync from './sync.js';
import * as excel from './excel.js';
import {
  TYPES, typeById, STATUSES, SERVICE_CATEGORIES, FIELDS, uid, nowIso, isoDate,
  fmtDate, fmtMonth, fmtMiles, fmtMoney, suggestUnitId, displayName, vehicleAlerts,
  parseNumberLoose, planImport, normVin, slug, ARCHIVED, isArchived, matchPhotoToVehicle, isImageName,
  vinCheck, dataIssues, DQ_CHECKS, DOC_TYPES, recentlyDeleted, parseCsv, planMileageImport
} from './model.js';
import { readZip } from './zip.js';
import { loadBitmap, resize, processImport } from './images.js';
import * as inbox from './inbox.js';
import { renderPdf } from './pdfview.js';
import { vehicleSvg, icon, VEHICLE_PICTURES } from './icons.js';
import { startScanner } from './qr.js';
import { printLabels, printVehicle } from './print.js';

const APP_VERSION = '1.7.1';
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FIELD = Object.fromEntries(FIELDS.map((f) => [f.key, f]));
// Reminders including the vehicle's documents (open recalls, expiring papers).
const alertsFor = (v) => vehicleAlerts(v, new Date(), store.docsFor(v.id));
const GROUPS = [
  { title: 'Vehicle', keys: ['type', 'unitId', 'oldId', 'year', 'makeModel', 'vin', 'tag', 'regExp'] },
  { title: 'Assignment', keys: ['location', 'status', 'soldDate', 'driver', 'decal', 'decalCompleted', 'samsara'] },
  { title: 'Mileage & Service', keys: ['mileage', 'mileageUpdated', 'inspectionDue', 'nextServiceDate', 'nextServiceMiles'] }
];

const filter = { q: '', type: 'all', shop: false, attention: false, overdue: false, reg: false, spend: false };
let sheet = null;          // what the big dialog shows: { kind, ... }
let deferredInstall = null;

// ------------------------------------------------------------ settings

const LS = {
  get(k, d) { try { const v = localStorage.getItem('absFleet.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('absFleet.' + k, JSON.stringify(v)); } catch (e) { /* blocked */ } }
};
const clientId = () => LS.get('clientId', '') || (window.ABS_FLEET_CONFIG && window.ABS_FLEET_CONFIG.googleClientId) || '';

// ------------------------------------------------------------ small UI

let toastTimer = null;
function toast(msg, { action, onAction, timeout = 4500, error = false } = {}) {
  const t = $('#toast');
  t.className = 'toast show' + (error ? ' error' : '');
  t.innerHTML = '<span>' + esc(msg) + '</span>' + (action ? '<button type="button">' + esc(action) + '</button>' : '');
  if (action) $('button', t).onclick = () => { t.className = 'toast'; onAction && onAction(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, timeout);
}

function confirmBox({ title, text = '', ok = 'OK', danger = false }) {
  const d = $('#confirmDlg');
  d.innerHTML = '<form method="dialog" class="confirm-inner"><h3>' + esc(title) + '</h3>' + (text ? '<p>' + esc(text) + '</p>' : '') +
    '<div class="row-end"><button value="cancel" class="btn ghost">Cancel</button><button value="ok" class="btn ' + (danger ? 'danger' : 'primary') + '">' + esc(ok) + '</button></div></form>';
  d.showModal();
  return new Promise((resolve) => { d.onclose = () => resolve(d.returnValue === 'ok'); });
}

function relTime(iso) {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  return fmtDate(isoDate(new Date(iso)));
}
const fmtDateTime = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : fmtDate(isoDate(d)) + ' ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };

function downloadFile(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}

function pickFiles(input) {
  return new Promise((resolve) => {
    input.value = '';
    input.onchange = () => resolve([...input.files]);
    input.click();
  });
}

// ------------------------------------------------------------ photos

const urlCache = new Map();

// Phone pictures are shrunk to 1600 px (about 250 KB) before saving.
async function processImage(file) {
  const bmp = await loadBitmap(file);
  return { full: await resize(bmp, 1600, 0.82), thumb: await resize(bmp, 360, 0.72) };
}

async function photoUrl(p, size = 'thumb') {
  const key = p.id + ':' + size;
  if (urlCache.has(key)) return urlCache.get(key);
  let b = await store.getBlob(p.id);
  if ((!b || !b[size]) && p.driveId && drive.tokenValid()) {
    const full = await drive.downloadBlob(p.driveId);
    const thumb = await resize(await loadBitmap(full), 360, 0.72);
    b = { full, thumb };
    await store.putBlob(p.id, b);
  }
  if (!b || !b[size]) return null;
  const u = URL.createObjectURL(b[size]);
  urlCache.set(key, u);
  return u;
}

function hydratePhotos(root) {
  for (const img of $$('img[data-photo]', root)) {
    const p = store.byId('photos', img.dataset.photo);
    if (!p) continue;
    photoUrl(p, img.dataset.size || 'thumb').then((u) => {
      if (u) img.src = u;
      else img.closest('.thumb')?.classList.add('missing');
    }).catch(() => img.closest('.thumb')?.classList.add('missing'));
  }
}

async function addPhotos(files, { vehicleId, kind = 'vehicle', serviceId = null }) {
  const out = [];
  for (const f of files) {
    try {
      const b = await processImage(f);
      const p = { id: uid(), vehicleId, serviceId, kind, caption: '', takenAt: nowIso() };
      await store.putBlob(p.id, b);
      out.push(await store.save('photos', p));
    } catch (e) {
      toast(e.message || 'Could not add that picture', { error: true });
    }
  }
  return out;
}

function thumbHtml(p, { removable = false } = {}) {
  return '<button type="button" class="thumb" data-act="photo" data-id="' + p.id + '">' +
    '<img data-photo="' + p.id + '" alt="' + esc(p.caption || (p.kind === 'receipt' ? 'Receipt' : 'Vehicle photo')) + '">' +
    (p.driveId ? '' : '<span class="thumb-flag" title="Not in Google Drive yet">' + icon('upload') + '</span>') +
    ((store.byId('vehicles', p.vehicleId) || {}).coverPhotoId === p.id ? '<span class="thumb-star" title="Vehicle picture">★</span>' : '') +
    (removable ? '<span class="thumb-x" data-act="unreceipt" data-id="' + p.id + '" title="Remove">' + icon('close') + '</span>' : '') +
    '</button>';
}

// Left-edge colour on a tile / table row: red overdue, blue in the shop,
// amber due soon.
function bandOf(v, worst) {
  if (worst === undefined) { const a = alertsFor(v); worst = a.some((x) => x.level === 'bad') ? 'bad' : a.length ? 'warn' : ''; }
  if (worst === 'bad') return 'bad';
  if (v.status === 'In Shop' || v.status === 'Out of Service') return 'shop';
  return worst === 'warn' ? 'warn' : '';
}

// ------------------------------------------------------------ dashboard strip

function spentThisMonth() {
  const m = isoDate().slice(0, 7);
  const byVehicle = new Map();
  let total = 0, n = 0;
  for (const x of store.live('services')) {
    if (!String(x.date || '').startsWith(m)) continue;
    const v = store.byId('vehicles', x.vehicleId);
    if (!v || v.deleted) continue;
    n++; total += Number(x.cost) || 0;
    byVehicle.set(v.id, (byVehicle.get(v.id) || 0) + (Number(x.cost) || 0));
  }
  return { total, n, byVehicle };
}

function renderDash(vehicles, shopN) {
  const month = new Date().toLocaleString('en-US', { month: 'long' });
  const ym = isoDate().slice(0, 7);
  const overdueN = vehicles.filter((v) => alertsFor(v).some((a) => a.level === 'bad')).length;
  const regN = vehicles.filter((v) => v.regExp === ym).length;
  const sp = spentThisMonth();
  const money = '$' + Math.round(sp.total).toLocaleString('en-US');
  const tile = (key, cls, ic, num, label, sub) => '<button type="button" class="dash-tile ' + cls + (filter[key] ? ' on' : '') + '" data-dash="' + key + '" aria-pressed="' + !!filter[key] + '">' +
    '<span class="dash-ico">' + icon(ic) + '</span><span class="dash-num">' + esc(num) + '</span><span class="dash-label">' + esc(label) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span></button>';
  $('#dash').innerHTML =
    tile('shop', 'shop', 'wrench', shopN, 'In shop', 'or out of service') +
    tile('overdue', 'bad', 'alert', overdueN, 'Overdue', 'registration, DOT, service') +
    tile('reg', 'blue', 'calendar', regN, 'Registrations', 'due in ' + month) +
    tile('spend', 'ok', 'dollar', money, 'Spent in ' + month, sp.n + ' service record' + (sp.n === 1 ? '' : 's'));
}

// ------------------------------------------------------------ table view

const view = () => LS.get('view', 'board');
const TABLE_COLS = [
  { key: 'unitId', label: 'New ID', val: (v) => displayName(v) },
  { key: 'type', label: 'Type', val: (v) => typeById(v.type).label.replace(/ \(.*\)/, '') },
  { key: 'year', label: 'Year', num: true, val: (v) => v.year || '' },
  { key: 'makeModel', label: 'Make & Model', val: (v) => v.makeModel || '' },
  { key: 'location', label: 'Location', val: (v) => store.locationName(v.location) },
  { key: 'status', label: 'Status', val: (v) => v.status || 'Active' },
  { key: 'driver', label: 'Driver / Route', val: (v) => v.driver || '' },
  { key: 'tag', label: 'Tag', val: (v) => v.tag || '' },
  { key: 'vin', label: 'VIN', mono: true, val: (v) => v.vin || '' },
  { key: 'mileage', label: 'Mileage', num: true, val: (v) => (v.mileage === '' || v.mileage === null || v.mileage === undefined ? '' : Number(v.mileage)), show: (x) => fmtMiles(x) },
  { key: 'mileageUpdated', label: 'Updated', val: (v) => v.mileageUpdated || '', show: (x) => fmtDate(x) },
  { key: 'regExp', label: 'Reg. Exp.', val: (v) => v.regExp || '', show: (x) => fmtMonth(x) },
  { key: 'alerts', label: 'Reminders', val: (v) => alertsFor(v).map((a) => a.text).join('; ') }
];

function tableHtml(list) {
  const sort = LS.get('tableSort', { key: 'unitId', dir: 1 });
  const col = TABLE_COLS.find((c) => c.key === sort.key) || TABLE_COLS[0];
  const rows = list.map((v) => ({ v, vals: TABLE_COLS.map((c) => c.val(v)) }));
  const i = TABLE_COLS.indexOf(col);
  rows.sort((a, b) => {
    const x = a.vals[i], y = b.vals[i];
    if (x === '' && y !== '') return 1;
    if (y === '' && x !== '') return -1;
    const r = col.num ? Number(x) - Number(y) : String(x).localeCompare(String(y), 'en', { numeric: true });
    return (r || cmp(a.v, b.v)) * sort.dir;
  });
  if (!list.length) return '<div class="lot-empty">No vehicles match the filter.</div>';
  return '<div class="table-wrap"><table class="fleet-table"><caption>' + list.length + ' vehicle' + (list.length === 1 ? '' : 's') + ' · tap a heading to sort</caption><thead><tr>' +
    TABLE_COLS.map((c) => '<th data-sort="' + c.key + '"' + (c.num ? ' class="num"' : '') + ' aria-sort="' + (c === col ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none') + '">' + esc(c.label) + (c === col ? (sort.dir > 0 ? ' ▲' : ' ▼') : '') + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows.map(({ v, vals }) => {
      const band = bandOf(v);
      return '<tr data-id="' + v.id + '"' + (band ? ' class="band-' + band + '"' : '') + ' tabindex="0">' + TABLE_COLS.map((c, k) => {
        const x = vals[k];
        const shown = c.show ? c.show(x) : x;
        return '<td' + (c.num ? ' class="num"' : c.mono ? ' class="mono"' : c.key === 'alerts' && x ? ' class="alerts"' : '') + '>' + (k === 0 ? '<b>' + esc(shown) + '</b>' : esc(shown)) + '</td>';
      }).join('') + '</tr>';
    }).join('') + '</tbody></table></div>';
}

// ------------------------------------------------------------ board

function matches(v) {
  if (filter.type !== 'all' && v.type !== filter.type) return false;
  if (filter.shop && v.status !== 'In Shop' && v.status !== 'Out of Service') return false;
  if (filter.attention && !alertsFor(v).length) return false;
  if (filter.overdue && !alertsFor(v).some((a) => a.level === 'bad')) return false;
  if (filter.reg && v.regExp !== isoDate().slice(0, 7)) return false;
  if (filter.spend && !spentThisMonth().byVehicle.has(v.id)) return false;
  const q = filter.q.trim().toLowerCase();
  if (!q) return true;
  return [v.unitId, v.oldId, v.vin, v.tag, v.driver, v.makeModel, v.year, v.decal, v.notes].some((x) => String(x ?? '').toLowerCase().includes(q));
}

// The vehicle's own picture when one is chosen (star in Photos), else its drawing.
function coverPhoto(v) {
  const p = v && v.coverPhotoId ? store.byId('photos', v.coverPhotoId) : null;
  return p && !p.deleted ? p : null;
}
function artHtml(v) {
  const p = coverPhoto(v);
  return p ? '<img class="veh-photo" data-cover="' + p.id + '" data-type="' + esc(v.type) + '" alt="' + esc(displayName(v)) + '">' : vehicleSvg(v.type);
}
// Load chosen pictures; show the drawing when one isn't on this device yet.
function hydrateCovers(root) {
  for (const img of $$('img[data-cover]', root)) {
    const p = store.byId('photos', img.dataset.cover);
    const fallback = () => { if (img.isConnected) img.outerHTML = vehicleSvg(img.dataset.type); };
    if (!p) { fallback(); continue; }
    photoUrl(p, 'thumb').then((u) => { if (u) img.src = u; else fallback(); }).catch(fallback);
  }
}

function tileHtml(v) {
  const t = typeById(v.type);
  const alerts = alertsFor(v);
  const worst = alerts.some((a) => a.level === 'bad') ? 'bad' : alerts.length ? 'warn' : '';
  const status = v.status && v.status !== 'Active' ? '<span class="badge ' + (v.status === 'In Shop' ? 'shop' : 'oos') + '">' + esc(v.status) + '</span>' : '';
  const band = bandOf(v, worst);
  const meta = [v.driver, v.tag].filter(Boolean).map(esc).join(' · ');
  return '<button type="button" class="tile' + (band ? ' band-' + band : '') + '" data-id="' + v.id + '" style="--tc:' + t.color + '" aria-label="' + esc(displayName(v)) + ', ' + esc(t.label) + '">' +
    '<span class="tile-art">' + artHtml(v) + '</span>' +
    '<span class="tile-id">' + esc(displayName(v)) + '</span>' +
    '<span class="tile-sub">' + esc([v.year, v.makeModel].filter(Boolean).join(' ') || t.label) + '</span>' +
    (meta ? '<span class="tile-meta">' + meta + '</span>' : '') +
    status +
    (worst ? '<span class="alert-dot ' + worst + '" title="' + esc(alerts.map((a) => a.text).join('\n')) + '">!</span>' : '') +
    '</button>';
}

function lotHtml(loc, list, all) {
  const groups = TYPES.map((t) => ({ t, items: list.filter((v) => v.type === t.id) })).filter((g) => g.items.length);
  const mix = TYPES.map((t) => { const n = all.filter((v) => v.type === t.id).length; return n ? n + ' ' + (n === 1 ? t.label.replace(/ \(.*\)/, '') : t.plural) : ''; }).filter(Boolean).join(' · ');
  const body = groups.length
    ? groups.map((g) => '<div class="group"><h3>' + esc(g.t.plural) + ' <span>' + g.items.length + '</span></h3><div class="tiles">' + g.items.map(tileHtml).join('') + '</div></div>').join('')
    : '<div class="lot-empty">' + (all.length ? 'No vehicles match the filter.' : (loc.id ? 'Drag a vehicle here, or add one.' : '')) + '</div>';
  return '<section class="lot" ' + (loc.id ? 'data-drop="' + esc(loc.id) + '"' : '') + ' aria-label="' + esc(loc.name) + '">' +
    '<header class="lot-head"><div class="lot-title"><h2>' + esc(loc.name) + '</h2><span class="count">' + all.length + '</span></div>' +
    (loc.id ? '<div class="row-wrap"><button type="button" class="btn small ghost" data-act="mileage" data-loc="' + esc(loc.id) + '" title="Update mileage for this location">' + icon('edit') + 'Mileage</button>' +
      '<button type="button" class="btn small ghost" data-act="add-here" data-loc="' + esc(loc.id) + '">' + icon('plus') + 'Add</button></div>' : '') +
    '<div class="lot-mix">' + esc(mix || 'No vehicles yet') + '</div></header>' +
    '<div class="lot-body">' + body + '</div></section>';
}

function renderBoard() {
  const everything = store.live('vehicles');
  const vehicles = everything.filter((v) => !isArchived(v));
  const archivedN = everything.length - vehicles.length;
  // Type chips with counts.
  $('#typeChips').innerHTML = [{ id: 'all', plural: 'All' }].concat(TYPES).map((t) => {
    const n = t.id === 'all' ? vehicles.length : vehicles.filter((v) => v.type === t.id).length;
    return '<button type="button" class="chip' + (filter.type === t.id ? ' on' : '') + '" data-type="' + t.id + '">' +
      (t.id === 'all' ? '' : '<span class="chip-dot" style="background:' + t.color + '"></span>') + esc(t.plural) + ' <b>' + n + '</b></button>';
  }).join('');
  const shopN = vehicles.filter((v) => v.status === 'In Shop' || v.status === 'Out of Service').length;
  const attnN = vehicles.filter((v) => alertsFor(v).length).length;
  $('#toggleChips').innerHTML =
    '<button type="button" class="chip bad' + (filter.attention ? ' on' : '') + '" data-toggle="attention">' + icon('alert') + 'Reminders <b>' + attnN + '</b></button>' +
    '<button type="button" class="chip dq" data-open="dq">' + icon('check') + 'Data check <b>' + dataIssues(everything).length + '</b></button>' +
    '<button type="button" class="chip" data-open="archive">' + icon('history') + 'Archive <b>' + archivedN + '</b></button>';

  const locs = store.locations();
  const known = new Set(locs.map((l) => l.id));
  renderDash(vehicles, shopN);
  if (view() === 'table') {
    $('#board').innerHTML = tableHtml(vehicles.filter(matches));
    $('#board').classList.add('as-table');
    $('#board').classList.toggle('empty-fleet', !everything.length);
    $('#emptyFleet').hidden = !!everything.length;
    $('.board-hint').hidden = true;
    for (const b of $$('#viewToggle [data-view]')) b.classList.toggle('on', b.dataset.view === 'table');
    return;
  }
  $('#board').classList.remove('as-table');
  $('.board-hint').hidden = false;
  for (const b of $$('#viewToggle [data-view]')) b.classList.toggle('on', b.dataset.view === 'board');
  const lots = locs.map((l) => {
    const all = vehicles.filter((v) => v.location === l.id);
    return lotHtml(l, all.filter(matches).sort(cmp), all);
  });
  const orphans = vehicles.filter((v) => !known.has(v.location));
  if (orphans.length) lots.push(lotHtml({ id: '', name: 'Unassigned' }, orphans.filter(matches).sort(cmp), orphans));
  $('#board').innerHTML = lots.join('');
  hydrateCovers($('#board'));
  $('#board').classList.toggle('empty-fleet', !everything.length);
  $('#emptyFleet').hidden = !!everything.length;
}
const cmp = (a, b) => String(a.unitId || a.oldId || '').localeCompare(String(b.unitId || b.oldId || ''), 'en', { numeric: true });

async function moveVehicle(id, to, note = 'Moved on the board') {
  const v = store.byId('vehicles', id);
  if (!v || v.location === to) return;
  const from = v.location;
  await store.save('vehicles', { ...v, location: to });
  const mv = await store.save('moves', { id: uid(), vehicleId: id, from, to, at: nowIso(), note });
  renderBoard();
  if (sheet && sheet.kind === 'vehicle') renderSheet();
  const tile = $('.tile[data-id="' + id + '"]');
  if (tile) { tile.classList.add('landed'); tile.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  toast(displayName(v) + ' moved to ' + store.locationName(to), {
    action: 'Undo',
    onAction: async () => {
      await store.save('vehicles', { ...store.byId('vehicles', id), location: from });
      await store.save('moves', { ...store.byId('moves', mv.id), deleted: true });
      renderBoard();
      if (sheet && sheet.kind === 'vehicle') renderSheet();
    }
  });
}

// Drag a tile to another lot (mouse: press and move; touch: press and hold,
// then drag). While dragging, a bar at the bottom lists every location as a
// drop target, so on a phone there is no need to scroll to the other lot.
function setupDrag() {
  const board = $('#board');
  const dock = $('#dropDock');
  let d = null;
  let suppressClick = false;

  function begin() {
    if (!d || d.active) return;
    const v = store.byId('vehicles', d.id);
    if (!v) { d = null; return; }
    clearTimeout(d.timer);
    d.active = true;
    const r = d.tile.getBoundingClientRect();
    d.ox = d.x0 - r.left; d.oy = d.y0 - r.top;
    // Under a finger, float the tile above it so the finger doesn't hide it.
    if (d.touch) { d.ox = r.width / 2; d.oy = r.height + 16; }
    d.ghost = d.tile.cloneNode(true);
    d.ghost.classList.add('ghost');
    d.ghost.style.width = r.width + 'px';
    document.body.appendChild(d.ghost);
    d.tile.classList.add('lifted');
    document.body.classList.add('dragging');
    dock.innerHTML = '<div class="dock-label">Move ' + esc(displayName(v)) + ' to</div><div class="dock-targets">' +
      store.locations().map((l) => '<div class="dock-target' + (l.id === v.location ? ' here' : '') + '" data-drop="' + esc(l.id) + '">' + esc(l.name) + (l.id === v.location ? '<small>current</small>' : '') + '</div>').join('') + '</div>';
    dock.hidden = false;
    if (navigator.vibrate) navigator.vibrate(12);
    place();
    autoScroll();
  }
  function place() {
    d.ghost.style.transform = 'translate(' + (d.x - d.ox) + 'px,' + (d.y - d.oy) + 'px) rotate(-2deg)';
    const el = document.elementFromPoint(d.x, d.y);
    const target = el && el.closest('[data-drop]');
    if (target !== d.target) {
      if (d.target) d.target.classList.remove('over');
      d.target = target;
      if (target) target.classList.add('over');
    }
  }
  function autoScroll() {
    if (!d || !d.active) return;
    const dockTop = dock.getBoundingClientRect().top;
    if (d.y < 80) window.scrollBy(0, -14);
    else if (d.y > dockTop - 60 && d.y < dockTop) window.scrollBy(0, 14);
    requestAnimationFrame(autoScroll);
  }
  function finish(drop) {
    const sess = d;
    d = null;
    if (!sess) return;
    clearTimeout(sess.timer);
    if (!sess.active) return;
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 80);
    sess.ghost.remove();
    sess.tile.classList.remove('lifted');
    if (sess.target) sess.target.classList.remove('over');
    document.body.classList.remove('dragging');
    dock.hidden = true;
    const to = drop && sess.target && sess.target.dataset.drop;
    if (to) moveVehicle(sess.id, to);
  }

  board.addEventListener('pointerdown', (e) => {
    const tile = e.target.closest('.tile');
    if (!tile || (e.pointerType === 'mouse' && e.button !== 0)) return;
    d = { tile, id: tile.dataset.id, pid: e.pointerId, touch: e.pointerType !== 'mouse', x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, active: false };
    if (d.touch) d.timer = setTimeout(begin, 380);
  });
  window.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.pid) return;
    d.x = e.clientX; d.y = e.clientY;
    if (!d.active) {
      const dist = Math.hypot(d.x - d.x0, d.y - d.y0);
      if (!d.touch && dist > 6) begin();
      else if (d.touch && dist > 10) { clearTimeout(d.timer); d = null; }   // a scroll, not a drag
      return;
    }
    e.preventDefault();
    place();
  }, { passive: false });
  window.addEventListener('pointerup', (e) => { if (d && e.pointerId === d.pid) finish(true); });
  window.addEventListener('pointercancel', (e) => { if (d && e.pointerId === d.pid) finish(false); });
  window.addEventListener('touchmove', (e) => { if (d && d.active) e.preventDefault(); }, { passive: false });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && d && d.active) finish(false); });
  board.addEventListener('keydown', (e) => { const r = e.target.closest('tr[data-id]'); if (r && e.key === 'Enter') openVehicle(r.dataset.id); });
  board.addEventListener('contextmenu', (e) => { if (e.target.closest('.tile')) e.preventDefault(); });
  board.addEventListener('click', (e) => {
    if (suppressClick) { e.preventDefault(); return; }
    const tile = e.target.closest('.tile, tr[data-id]');
    if (tile) return openVehicle(tile.dataset.id);
    const th = e.target.closest('th[data-sort]');
    if (th) {
      const cur = LS.get('tableSort', { key: 'unitId', dir: 1 });
      LS.set('tableSort', { key: th.dataset.sort, dir: cur.key === th.dataset.sort ? -cur.dir : 1 });
      renderBoard();
      return;
    }
    const add = e.target.closest('[data-act="add-here"]');
    if (add) newVehicle(add.dataset.loc);
    const mil = e.target.closest('[data-act="mileage"]');
    if (mil) openSheet({ kind: 'mileage', loc: mil.dataset.loc });
  });
}

// ------------------------------------------------------------ the dialog

function openSheet(s) {
  sheet = s;
  renderSheet();
  const d = $('#sheet');
  if (!d.open) d.showModal();
  $('.sheet-body', d)?.scrollTo(0, 0);
}
function closeSheet() { const d = $('#sheet'); if (d.open) d.close(); }

function renderSheet() {
  if (!sheet) return;
  const d = $('#sheet');
  const scroll = $('.sheet-body', d)?.scrollTop || 0;
  if (sheet.kind === 'vehicle') d.innerHTML = vehicleSheetHtml();
  else if (sheet.kind === 'settings') d.innerHTML = settingsHtml();
  else if (sheet.kind === 'export') d.innerHTML = exportHtml();
  else if (sheet.kind === 'import') d.innerHTML = importHtml();
  else if (sheet.kind === 'archive') d.innerHTML = archiveHtml();
  else if (sheet.kind === 'mileage') d.innerHTML = mileageHtml();
  else if (sheet.kind === 'photos') d.innerHTML = photoImportHtml();
  else if (sheet.kind === 'dq') d.innerHTML = dqHtml();
  else if (sheet.kind === 'trash') d.innerHTML = trashHtml();
  else if (sheet.kind === 'samsara') d.innerHTML = samsaraHtml();
  else if (sheet.kind === 'labels') d.innerHTML = labelsHtml();
  hydratePhotos(d);
  hydrateDocs(d);
  hydrateCovers(d);
  if (sheet.keepScroll) { const b = $('.sheet-body', d); if (b) b.scrollTop = scroll; sheet.keepScroll = false; }
  if (sheet.kind === 'vehicle' && (sheet.mode === 'edit' || sheet.mode === 'new')) wireVehicleForm();
}

function head({ art = '', title, sub = '', tags = '', color = '#0070C0' }) {
  return '<header class="sheet-head" style="--tc:' + color + '">' +
    (art ? '<div class="sheet-art">' + art + '</div>' : '') +
    '<div class="sheet-title"><h2>' + esc(title) + '</h2>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + (tags ? '<div class="sheet-tags">' + tags + '</div>' : '') + '</div>' +
    '<button type="button" class="icon-btn" data-act="close" aria-label="Close">' + icon('close') + '</button></header>';
}

// ---------------------------------------------------------- vehicle page

function openVehicle(id, tab = 'details', back = '') { openSheet({ kind: 'vehicle', id, tab, mode: 'view', back }); }
const BACK_LABEL = { dq: 'Data check', archive: 'Archive' };
function newVehicle(location) {
  openSheet({ kind: 'vehicle', id: null, tab: 'details', mode: 'new', draft: { type: 'truck', status: 'Active', location: location || (store.locations()[0] || {}).id } });
}

function vehicleSheetHtml() {
  if (sheet.mode === 'new') {
    const t = typeById(sheet.draft.type);
    return '<div class="sheet-inner">' + head({ art: vehicleSvg(t.id), title: 'Add vehicle', sub: t.label, color: t.color }) +
      '<div class="sheet-body">' + vehicleFormHtml(sheet.draft) + '</div></div>';
  }
  const v = store.byId('vehicles', sheet.id);
  if (!v || v.deleted) return '<div class="sheet-inner">' + head({ title: 'Vehicle not found' }) + '<div class="sheet-body"><p>This vehicle was deleted.</p></div></div>';
  const t = typeById(v.type);
  const nSvc = store.servicesFor(v.id).length, nPh = store.photosFor(v.id).length, nDoc = store.docsFor(v.id).length;
  const tags = '<span class="loc-tag">' + esc(store.locationName(v.location) || 'Unassigned') + '</span>' +
    (v.status && v.status !== 'Active' ? '<span class="badge ' + (v.status === 'In Shop' ? 'shop' : 'oos') + '">' + esc(v.status) + '</span>' : '<span class="badge ok">Active</span>');
  const tabs = [['details', 'Details', 'info'], ['service', 'Service' + (nSvc ? ' (' + nSvc + ')' : ''), 'wrench'], ['photos', 'Photos' + (nPh ? ' (' + nPh + ')' : ''), 'camera'], ['docs', 'Documents' + (nDoc ? ' (' + nDoc + ')' : ''), 'file'], ['history', 'History', 'history']];
  let body;
  if (sheet.mode === 'edit') body = vehicleFormHtml(sheet.draft || v);
  else if (sheet.tab === 'service') body = serviceTabHtml(v);
  else if (sheet.tab === 'photos') body = photosTabHtml(v);
  else if (sheet.tab === 'docs') body = docsTabHtml(v);
  else if (sheet.tab === 'history') body = historyTabHtml(v);
  else body = detailsHtml(v);
  if (sheet.back && BACK_LABEL[sheet.back] && sheet.mode === 'view') body = '<button type="button" class="btn small ghost back-btn" data-act="back">‹ ' + esc(BACK_LABEL[sheet.back]) + '</button>' + body;
  return '<div class="sheet-inner">' +
    head({ art: artHtml(v), title: displayName(v), sub: [v.year, v.makeModel].filter(Boolean).join(' ') || t.label, tags, color: t.color }) +
    (sheet.mode === 'edit' ? '' : '<nav class="tabs" role="tablist">' + tabs.map(([k, l, i]) => '<button type="button" role="tab" class="tab' + (sheet.tab === k ? ' on' : '') + '" data-tab="' + k + '" aria-selected="' + (sheet.tab === k) + '">' + icon(i) + '<span>' + esc(l) + '</span></button>').join('') + '</nav>') +
    '<div class="sheet-body">' + body + '</div></div>';
}

function valueHtml(f, v) {
  const x = v[f.key];
  if (x === undefined || x === null || x === '') return '<span class="muted">—</span>';
  switch (f.kind) {
    case 'type': return esc(typeById(x).label);
    case 'location': return esc(store.locationName(x));
    case 'date': return esc(fmtDate(x));
    case 'month': return esc(fmtMonth(x));
    case 'miles': return esc(fmtMiles(x));
    case 'vin': return '<span class="mono">' + esc(x) + '</span> <button type="button" class="icon-btn tiny" data-act="copy" data-text="' + esc(x) + '" aria-label="Copy VIN">' + icon('copy') + '</button>';
    default: return esc(x);
  }
}

function detailsHtml(v) {
  const alerts = isArchived(v) ? [] : alertsFor(v);
  const locs = store.locations();
  return (isArchived(v) ? '<div class="archived-note">' + icon('history') + '<div><b>In the Archive</b><small>' + esc(ARCHIVED + (v.soldDate ? ' on ' + fmtDate(v.soldDate) : '')) + '. It is not on the board.</small></div>' +
      '<button type="button" class="btn small" data-act="unarchive">Return to fleet</button></div>' : '') +
    (alerts.length ? '<ul class="alert-list">' + alerts.map((a) => '<li class="' + a.level + '">' + icon('alert') + esc(a.text) + '</li>').join('') + '</ul>' : '') +
    dqInlineHtml(v) +
    '<div class="move-row"><span class="label">Location</span><div class="seg">' +
    locs.map((l) => '<button type="button" class="seg-btn' + (l.id === v.location ? ' on' : '') + '" data-act="move-to" data-loc="' + esc(l.id) + '">' + esc(l.name) + '</button>').join('') +
    '</div></div>' +
    GROUPS.map((g) => '<section class="dl-group"><h3>' + esc(g.title) + '</h3><dl class="dl">' +
      g.keys.filter((k) => k !== 'location').map((k) => '<div' + (k === 'vin' ? ' class="wide-sm"' : '') + '><dt>' + esc(FIELD[k].label) + '</dt><dd>' + valueHtml(FIELD[k], v) + '</dd></div>').join('') +
      '</dl></section>').join('') +
    '<section class="dl-group"><h3>Notes</h3><p class="notes">' + (v.notes ? esc(v.notes) : '<span class="muted">No notes</span>') + '</p></section>' +
    '<div class="row-between sticky-actions"><button type="button" class="btn ghost danger-text" data-act="delete-vehicle">' + icon('trash') + '<span class="hide-xs">Delete</span></button>' +
    '<div class="row-end"><button type="button" class="btn ghost" data-act="print-vehicle" title="Print a one-page record">' + icon('print') + '<span class="hide-xs">Print</span></button>' +
    '<button type="button" class="btn ghost" data-act="label-one" title="Print a QR sticker">' + icon('qr') + '<span class="hide-xs">QR sticker</span></button>' +
    '<button type="button" class="btn primary" data-act="edit-vehicle">' + icon('edit') + 'Edit</button></div></div>';
}

function inputHtml(f, v) {
  const val = v[f.key] ?? '';
  const name = 'name="' + f.key + '" id="f-' + f.key + '"';
  switch (f.kind) {
    case 'type':
      return '<div class="type-pick" role="radiogroup">' + TYPES.map((t) => '<label class="type-opt" style="--tc:' + t.color + '"><input type="radio" name="type" value="' + t.id + '"' + (val === t.id ? ' checked' : '') + '>' + vehicleSvg(t.id) + '<span>' + esc(t.label) + '</span></label>').join('') + '</div>';
    case 'status':
      return '<select ' + name + '>' + STATUSES.map((s) => '<option' + ((val || 'Active') === s ? ' selected' : '') + '>' + s + '</option>').join('') + '</select>';
    case 'location':
      return '<select ' + name + '>' + store.locations().map((l) => '<option value="' + esc(l.id) + '"' + (val === l.id ? ' selected' : '') + '>' + esc(l.name) + '</option>').join('') + '</select>';
    case 'select':
      return '<select ' + name + '>' + f.options.map((o) => '<option value="' + esc(o) + '"' + (val === o ? ' selected' : '') + '>' + esc(o || '—') + '</option>').join('') + '</select>';
    case 'textarea': return '<textarea ' + name + ' rows="3">' + esc(val) + '</textarea>';
    case 'month': return '<input type="month" ' + name + ' value="' + esc(val) + '" placeholder="YYYY-MM">';
    case 'date': return '<input type="date" ' + name + ' value="' + esc(val) + '">';
    case 'number': return '<input type="number" inputmode="numeric" min="1950" max="2100" ' + name + ' value="' + esc(val) + '">';
    case 'miles': return '<input type="text" inputmode="numeric" ' + name + ' value="' + esc(val === '' ? '' : fmtMiles(val)) + '">';
    case 'vin': return '<input type="text" class="mono" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="17" ' + name + ' value="' + esc(val) + '"><small class="hint" id="vinHint"></small>';
    default:
      return '<input type="text" ' + name + ' value="' + esc(val) + '"' + (f.key === 'unitId' ? ' autocapitalize="characters" autocomplete="off"' : '') + '>' + (f.hint ? '<small class="hint">' + esc(f.hint) + '</small>' : '');
  }
}

function vehicleFormHtml(v) {
  const isNew = sheet.mode === 'new';
  return '<form id="vehForm" class="form" autocomplete="off">' +
    GROUPS.map((g) => '<fieldset><legend>' + esc(g.title) + '</legend><div class="grid">' +
      g.keys.map((k) => '<label class="field' + (k === 'type' ? ' wide' : '') + '"><span>' + esc(FIELD[k].label) + '</span>' + inputHtml(FIELD[k], v) + '</label>').join('') +
      '</div></fieldset>').join('') +
    '<fieldset><legend>Notes</legend>' + inputHtml(FIELD.notes, v) + '</fieldset>' +
    '<div class="row-end sticky-actions"><button type="button" class="btn ghost" data-act="cancel-edit">Cancel</button><button type="submit" class="btn primary">' + (isNew ? 'Add vehicle' : 'Save') + '</button></div>' +
    '</form>';
}

function wireVehicleForm() {
  const form = $('#vehForm');
  if (!form) return;
  const unit = form.elements.unitId;
  let lastSuggestion = suggestUnitId((sheet.draft || {}).type, (sheet.draft || {}).year, (sheet.draft || {}).vin);
  const update = () => {
    const type = (form.querySelector('input[name="type"]:checked') || {}).value;
    const s = suggestUnitId(type, form.elements.year.value, form.elements.vin.value);
    unit.placeholder = s || 'e.g. V174660';
    if (s && (!unit.value || unit.value === lastSuggestion)) unit.value = s;
    lastSuggestion = s;
    const vin = normVin(form.elements.vin.value);
    const hint = $('#vinHint');
    if (hint) {
      const vc = vin.length === 17 ? vinCheck(vin) : null;
      hint.textContent = !vin ? 'Type all 17 characters from the VIN plate or title' : vin.length + ' of 17 characters' + (vc ? (vc.ok ? ' ✓ check digit OK' : ' ✗ ' + vc.text) : '');
      hint.classList.toggle('error-text', !!vc && !vc.ok);
    }
    if (sheet.mode === 'new' && type) {
      const t = typeById(type);
      const h = $('.sheet-head');
      h.style.setProperty('--tc', t.color);
      $('.sheet-art', h).innerHTML = vehicleSvg(type);
      $('.sheet-title p', h).textContent = t.label;
    }
  };
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  update();
  form.addEventListener('submit', (e) => { e.preventDefault(); saveVehicleForm(form); });
}

async function saveVehicleForm(form) {
  const fd = new FormData(form);
  const out = {};
  for (const f of FIELDS) {
    let x = fd.get(f.key);
    if (x === null) continue;
    x = String(x).trim();
    if (f.kind === 'miles' || f.kind === 'number') x = parseNumberLoose(x);
    else if (f.key === 'vin') x = normVin(x);
    else if (f.key === 'unitId') x = x.toUpperCase();
    out[f.key] = x;
  }
  if (out.status === ARCHIVED && !out.soldDate) out.soldDate = isoDate();
  if (!out.unitId && !out.vin && !out.makeModel) { toast('Enter at least a New ID, VIN or Make & Model.', { error: true }); return; }
  const prev = sheet.mode === 'new' ? null : store.byId('vehicles', sheet.id);
  if (out.vin && (!prev || normVin(prev.vin) !== out.vin)) {
    const vc = vinCheck(out.vin, out.year);
    if (!vc.ok && !(await confirmBox({ title: 'Check the VIN', text: vc.text + '. Compare it with the VIN plate or the title. Save anyway?', ok: 'Save anyway' }))) return;
  }
  const others = store.live('vehicles').filter((v) => v.id !== sheet.id);
  if (out.vin && others.some((v) => normVin(v.vin) === out.vin)) {
    if (!(await confirmBox({ title: 'Same VIN as another vehicle', text: 'Another vehicle already has VIN ' + out.vin + '. Save anyway?', ok: 'Save' }))) return;
  }
  if (sheet.mode === 'new') {
    const v = await store.save('vehicles', { id: uid(), createdAt: nowIso(), ...out, mileageUpdated: out.mileageUpdated || (out.mileage ? isoDate() : '') });
    renderBoard();
    toast(displayName(v) + ' added to ' + store.locationName(v.location));
    openVehicle(v.id);
    return;
  }
  const before = store.byId('vehicles', sheet.id);
  const next = { ...before, ...out };
  if (out.mileage !== before.mileage && out.mileageUpdated === (before.mileageUpdated || '')) next.mileageUpdated = isoDate();
  await store.save('vehicles', next);
  if (before.location !== next.location) await store.save('moves', { id: uid(), vehicleId: next.id, from: before.location, to: next.location, at: nowIso(), note: 'Changed in details' });
  sheet.mode = 'view'; sheet.draft = null;
  renderBoard(); renderSheet();
  toast(!isArchived(before) && isArchived(next) ? displayName(next) + ' moved to the Archive' : 'Saved');
}

// -------------------------------------------------------- service records

function serviceTabHtml(v) {
  if (sheet.svc) return serviceFormHtml(v, sheet.svc);
  const list = store.servicesFor(v.id);
  const total = list.reduce((t, s) => t + (Number(s.cost) || 0), 0);
  return '<div class="row-between"><div class="muted">' + list.length + ' record' + (list.length === 1 ? '' : 's') + (total ? ' · ' + fmtMoney(total) + ' total' : '') + '</div>' +
    '<button type="button" class="btn primary" data-act="new-service">' + icon('plus') + 'Add service record</button></div>' +
    (list.length ? '<ul class="svc-list">' + list.map((s) => {
      const ph = (s.photoIds || []).map((id) => store.byId('photos', id)).filter((p) => p && !p.deleted);
      return '<li class="svc"><div class="svc-top"><div><b>' + esc(fmtDate(s.date) || 'No date') + '</b> · ' + esc(s.category || 'Service') + '</div><div class="svc-cost">' + esc(fmtMoney(s.cost)) + '</div></div>' +
        '<div class="svc-meta">' + [s.vendor, s.mileage ? fmtMiles(s.mileage) + ' mi' : '', s.invoiceNo ? 'Invoice ' + s.invoiceNo : ''].filter(Boolean).map(esc).join(' · ') + '</div>' +
        (s.description ? '<p class="svc-desc">' + esc(s.description) + '</p>' : '') +
        (ph.length ? '<div class="thumbs small">' + ph.map((p) => thumbHtml(p)).join('') + '</div>' : '') +
        '<div class="row-end"><button type="button" class="btn small ghost" data-act="edit-service" data-id="' + s.id + '">' + icon('edit') + 'Edit</button></div></li>';
    }).join('') + '</ul>' : '<div class="empty-note">' + icon('wrench', 'i big') + '<p>No service records yet.</p><p class="muted">Add one after each repair or PM. Take a picture of the receipt with your phone and it is saved with the record.</p></div>');
}

function serviceFormHtml(v, s) {
  const cats = SERVICE_CATEGORIES.map((c) => '<option' + (s.category === c ? ' selected' : '') + '>' + esc(c) + '</option>').join('');
  const existing = (s.photoIds || []).map((id) => store.byId('photos', id)).filter((p) => p && !p.deleted && !(s.removed || []).includes(p.id));
  const pending = s.pending || [];
  return '<form id="svcForm" class="form" autocomplete="off"><fieldset><legend>' + (s.id ? 'Edit service record' : 'New service record') + '</legend><div class="grid">' +
    '<label class="field"><span>Date</span><input type="date" name="date" value="' + esc(s.date || '') + '" required></label>' +
    '<label class="field"><span>Mileage</span><input type="text" inputmode="numeric" name="mileage" value="' + esc(s.mileage ? fmtMiles(s.mileage) : '') + '" placeholder="' + esc(v.mileage ? 'Last: ' + fmtMiles(v.mileage) : '') + '"></label>' +
    '<label class="field"><span>Category</span><select name="category">' + cats + '</select></label>' +
    '<label class="field"><span>Vendor / Shop</span><input type="text" name="vendor" value="' + esc(s.vendor || '') + '" list="vendorList"></label>' +
    '<label class="field"><span>Cost</span><input type="text" inputmode="decimal" name="cost" value="' + esc(s.cost ?? '') + '" placeholder="$0.00"></label>' +
    '<label class="field"><span>Invoice #</span><input type="text" name="invoiceNo" value="' + esc(s.invoiceNo || '') + '"></label>' +
    '<label class="field wide"><span>What was done</span><textarea name="description" rows="3">' + esc(s.description || '') + '</textarea></label>' +
    '</div><datalist id="vendorList">' + [...new Set(store.live('services').map((x) => x.vendor).filter(Boolean))].map((x) => '<option value="' + esc(x) + '">').join('') + '</datalist>' +
    '<p class="hint dot-hint" id="dotHint"' + (s.category === 'DOT Inspection' ? '' : ' hidden') + '>Saving sets the next DOT inspection due one year after this date.</p></fieldset>' +
    '<fieldset><legend>Receipt pictures</legend><div class="row-wrap">' +
    '<button type="button" class="btn" data-act="receipt-camera">' + icon('camera') + 'Take picture</button>' +
    '<button type="button" class="btn ghost" data-act="receipt-library">' + icon('image') + 'Choose from photos</button></div>' +
    '<div class="thumbs">' + existing.map((p) => thumbHtml(p, { removable: true })).join('') +
    pending.map((p) => '<div class="thumb"><img src="' + p.url + '" alt="New receipt"><span class="thumb-x" data-act="unpending" data-id="' + p.id + '" title="Remove">' + icon('close') + '</span></div>').join('') + '</div></fieldset>' +
    '<div class="row-between sticky-actions">' + (s.id ? '<button type="button" class="btn ghost danger-text" data-act="delete-service">' + icon('trash') + 'Delete</button>' : '<span></span>') +
    '<div class="row-end"><button type="button" class="btn ghost" data-act="cancel-service">Cancel</button><button type="submit" class="btn primary">Save record</button></div></div></form>';
}

function readServiceForm() {
  const f = $('#svcForm');
  if (!f) return;
  const fd = new FormData(f);
  Object.assign(sheet.svc, {
    date: fd.get('date'), mileage: parseNumberLoose(fd.get('mileage')), category: fd.get('category'), vendor: String(fd.get('vendor') || '').trim(),
    cost: parseNumberLoose(fd.get('cost')), invoiceNo: String(fd.get('invoiceNo') || '').trim(), description: String(fd.get('description') || '').trim()
  });
}

async function addReceipt(camera) {
  readServiceForm();
  const files = await pickFiles(camera ? $('#fileCamera') : $('#fileLibrary'));
  for (const f of files) {
    try {
      const b = await processImage(f);
      const id = uid();
      sheet.svc.pending = (sheet.svc.pending || []).concat({ id, ...b, url: URL.createObjectURL(b.thumb) });
    } catch (e) { toast(e.message, { error: true }); }
  }
  sheet.keepScroll = true;
  renderSheet();
}

async function saveService() {
  readServiceForm();
  const s = sheet.svc;
  const v = store.byId('vehicles', sheet.id);
  if (!s.date) { toast('Enter the service date.', { error: true }); return; }
  const id = s.id || uid();
  const keep = (s.photoIds || []).filter((pid) => !(s.removed || []).includes(pid));
  for (const pid of s.removed || []) await store.remove('photos', pid);
  const added = [];
  for (const p of s.pending || []) {
    await store.putBlob(p.id, { full: p.full, thumb: p.thumb });
    await store.save('photos', { id: p.id, vehicleId: v.id, serviceId: id, kind: 'receipt', caption: [s.category, s.vendor].filter(Boolean).join(' - '), takenAt: nowIso() });
    added.push(p.id);
  }
  const rec = { id, vehicleId: v.id, date: s.date, mileage: s.mileage, category: s.category, vendor: s.vendor, cost: s.cost, invoiceNo: s.invoiceNo, description: s.description, photoIds: keep.concat(added) };
  await store.save('services', { ...(store.byId('services', id) || {}), ...rec });
  // Keep the vehicle's mileage and DOT inspection date current.
  const upd = {};
  if (s.mileage && (!v.mileage || s.mileage > Number(v.mileage))) { upd.mileage = s.mileage; upd.mileageUpdated = s.date; }
  if (s.category === 'DOT Inspection') {
    const [y, m, dd] = s.date.split('-').map(Number);
    const next = isoDate(new Date(y + 1, m - 1, dd));
    if (!v.inspectionDue || next > v.inspectionDue) upd.inspectionDue = next;
  }
  if (Object.keys(upd).length) await store.save('vehicles', { ...store.byId('vehicles', v.id), ...upd });
  sheet.svc = null;
  renderBoard(); renderSheet();
  toast('Service record saved');
}

// ------------------------------------------------------------ photos tab

function photosTabHtml(v) {
  const all = store.photosFor(v.id);
  const veh = all.filter((p) => p.kind !== 'receipt'), rec = all.filter((p) => p.kind === 'receipt');
  return '<div class="row-wrap"><button type="button" class="btn primary" data-act="photo-camera">' + icon('camera') + 'Take picture</button>' +
    '<button type="button" class="btn ghost" data-act="photo-library">' + icon('image') + 'Choose from photos</button></div>' +
    '<section class="dl-group"><h3>Vehicle pictures <span class="muted">' + veh.length + '</span></h3>' +
    (veh.length ? '<div class="thumbs">' + veh.map((p) => thumbHtml(p)).join('') + '</div>' : '<p class="muted">No pictures yet. Take one of each side, the VIN plate and any damage.</p>') + '</section>' +
    '<section class="dl-group"><h3>Receipts <span class="muted">' + rec.length + '</span></h3>' +
    (rec.length ? '<div class="thumbs">' + rec.map((p) => thumbHtml(p)).join('') + '</div>' : '<p class="muted">Receipts added to service records show here.</p>') + '</section>';
}

function historyTabHtml(v) {
  const moves = store.movesFor(v.id);
  const svcs = store.servicesFor(v.id);
  const events = moves.map((m) => ({ at: m.at, html: icon('move') + '<div><b>' + esc(store.locationName(m.from) || '—') + ' → ' + esc(store.locationName(m.to)) + '</b><small>' + esc(fmtDateTime(m.at)) + (m.note ? ' · ' + esc(m.note) : '') + '</small></div>' }))
    .concat(svcs.map((s) => ({ at: (s.date || '') + 'T12:00:00', html: icon('wrench') + '<div><b>' + esc(s.category || 'Service') + (s.cost ? ' · ' + esc(fmtMoney(s.cost)) : '') + '</b><small>' + esc(fmtDate(s.date)) + (s.vendor ? ' · ' + esc(s.vendor) : '') + '</small></div>' })))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return '<ul class="timeline">' + events.map((e) => '<li>' + e.html + '</li>').join('') +
    '<li>' + icon('plus') + '<div><b>Added to ABS Fleet</b><small>' + esc(fmtDateTime(v.createdAt)) + '</small></div></li></ul>' +
    '<p class="muted small">Last changed ' + esc(fmtDateTime(v.updatedAt)) + '</p>';
}

function openLightbox(id) {
  const p = store.byId('photos', id);
  if (!p) return;
  const d = $('#lightbox');
  const v = store.byId('vehicles', p.vehicleId) || {};
  d.innerHTML = '<div class="lb-inner"><div class="lb-top"><div><b>' + esc(displayName(v)) + '</b> · ' + (p.kind === 'receipt' ? 'Receipt' : 'Vehicle picture') + '<small>' + esc(fmtDateTime(p.takenAt)) + '</small></div>' +
    '<button type="button" class="icon-btn light" data-lb="close" aria-label="Close">' + icon('close') + '</button></div>' +
    '<div class="lb-img"><img data-photo="' + p.id + '" data-size="full" alt=""></div>' +
    '<div class="lb-bar"><input type="text" id="lbCaption" placeholder="Add a caption" value="' + esc(p.caption || '') + '">' +
    (p.driveId ? '<a class="btn ghost light" target="_blank" rel="noopener" href="' + drive.fileLink(p.driveId) + '">' + icon('drive') + 'Drive</a>' : '<span class="muted small">Not in Drive yet</span>') +
    '<button type="button" class="btn light' + (v.coverPhotoId === p.id ? ' ghost' : ' primary') + '" data-lb="cover">★ ' + (v.coverPhotoId === p.id ? 'Remove as vehicle picture' : 'Use as vehicle picture') + '</button>' +
    '<button type="button" class="btn ghost light" data-lb="todoc" title="For a letter, registration or other paper">' + icon('file') + 'Move to Documents</button>' +
    '<button type="button" class="btn ghost light" data-lb="save">' + icon('download') + 'Save</button>' +
    '<button type="button" class="btn danger" data-lb="delete">' + icon('trash') + '</button></div></div>';
  hydratePhotos(d);
  d.showModal();
  d.onclick = async (e) => {
    const b = e.target.closest('[data-lb]');
    if (e.target === d || (b && b.dataset.lb === 'close')) { d.close(); return; }
    if (!b) return;
    if (b.dataset.lb === 'cover') {
      const cur = store.byId('vehicles', p.vehicleId);
      if (!cur) return;
      const on = cur.coverPhotoId !== p.id;
      await store.save('vehicles', { ...cur, coverPhotoId: on ? p.id : '' });
      d.close(); renderBoard(); renderSheet();
      toast(on ? 'This picture now shows on ' + displayName(cur) + '\'s tile' : displayName(cur) + ' shows its drawing again');
      return;
    }
    if (b.dataset.lb === 'todoc') {
      let full = (await store.getBlob(p.id) || {}).full;
      if (!full && p.driveId && drive.tokenValid()) full = await drive.downloadBlob(p.driveId).catch(() => null);
      if (!full) { toast('This picture isn\'t on this device yet. Sign in to sync first.', { error: true }); return; }
      const thumb = await resize(await loadBitmap(full), 360, 0.72);
      const cap = (($('#lbCaption', d) || {}).value || p.caption || '').trim();
      d.onclose = null; d.close();
      openSheet({ kind: 'vehicle', id: p.vehicleId, tab: 'docs', mode: 'view', doc: {
        docType: /recall|campaign|\bcil\b/i.test(cap) ? 'Recall' : 'Other', title: cap, issued: isoDate(new Date(p.takenAt)), status: 'Open', fromPhoto: p.id,
        pending: { full, thumb, fileName: 'picture.jpg', mimeType: 'image/jpeg', url: URL.createObjectURL(thumb) } } });
      return;
    }
    if (b.dataset.lb === 'save') {
      const blob = (await store.getBlob(p.id) || {}).full;
      if (blob) downloadFile(blob, sync.photoFileName(p));
    } else if (b.dataset.lb === 'delete') {
      if (!(await confirmBox({ title: 'Delete this picture?', text: 'You can restore it from Settings → Recently deleted for 30 days.', ok: 'Delete', danger: true }))) return;
      await store.remove('photos', p.id);
      const owner = store.byId('vehicles', p.vehicleId);
      if (owner && owner.coverPhotoId === p.id) await store.save('vehicles', { ...owner, coverPhotoId: '' });
      for (const s of store.live('services').filter((x) => (x.photoIds || []).includes(p.id))) await store.save('services', { ...s, photoIds: s.photoIds.filter((x) => x !== p.id) });
      d.close(); renderSheet(); renderBoard();
      toast('Picture deleted', { action: 'Undo', timeout: 8000, onAction: async () => { await store.restore('photos', p.id); renderSheet(); renderBoard(); } });
    }
  };
  d.onclose = async () => {
    const cap = ($('#lbCaption', d) || {}).value;
    const cur = store.byId('photos', p.id);
    if (cur && !cur.deleted && cap !== undefined && cap !== (cur.caption || '')) { await store.save('photos', { ...cur, caption: cap.trim() }); }
  };
}

// ------------------------------------------------------------ settings

function syncLabel() {
  const st = sync.status;
  if (!drive.isConnected()) return { cls: 'off', text: 'Local only', title: 'Data is saved on this device only. Connect Google Drive in Settings.' };
  if (!navigator.onLine || st.state === 'offline') return { cls: 'off', text: 'Offline', title: 'Changes are saved here and sync when back online.' };
  if (st.state === 'syncing') return { cls: 'busy', text: st.progress ? st.progress.replace('Uploading files', 'Files') : 'Syncing…', title: st.progress || 'Syncing with Google Drive' };
  if (!drive.tokenValid() || st.state === 'auth') return { cls: 'warn', text: 'Sign in to sync', title: 'Your Google sign-in expired. Tap to sign in again.' };
  if (st.state === 'error') return { cls: 'bad', text: 'Sync error', title: st.error };
  return { cls: 'ok', text: st.lastSync ? 'Synced ' + relTime(st.lastSync) : 'Sync now', title: 'Google Drive: ABS Fleet folder. Tap to sync now.' };
}
function renderSyncPill() {
  const l = syncLabel();
  const b = $('#syncPill');
  b.className = 'pill ' + l.cls;
  b.title = l.title;
  b.innerHTML = icon('sync', 'i' + (l.cls === 'busy' ? ' spin' : '')) + '<span>' + esc(l.text) + '</span>';
  if (sheet && sheet.kind === 'settings') { const s = $('#syncState'); if (s) s.innerHTML = syncStateHtml(); }
}
async function onSyncPill() {
  if (!drive.isConnected()) return openSheet({ kind: 'settings' });
  if (!drive.tokenValid()) return startSignIn();
  try { await sync.syncNow({ force: true }); toast('Synced with Google Drive'); } catch (e) { if (!(e instanceof drive.AuthError)) toast(e.message, { error: true }); }
}
function startSignIn(silent = false) {
  const id = clientId();
  if (!id) { openSheet({ kind: 'settings' }); toast('Add the Google Client ID first (see the setup steps).', { error: true }); return; }
  if (!navigator.onLine) { toast('You are offline.', { error: true }); return; }
  drive.signIn(id, { silent, read: inbox.isOn() });
}

function syncStateHtml() {
  const a = drive.getAuth();
  const st = sync.status;
  if (!drive.isConnected()) return '<p>Not connected. Fleet data is saved on this device only.</p>';
  const folders = drive.cachedFolders();
  return '<p>Connected' + (a.email ? ' as <b>' + esc(a.email) + '</b>' : '') + '. ' + (st.lastSync ? 'Last sync ' + esc(relTime(st.lastSync)) + '.' : 'Not synced yet.') + '</p>' +
    (st.state === 'error' ? '<p class="error-text">' + esc(st.error) + '</p>' : '') +
    (st.state === 'syncing' && st.progress ? '<p>' + esc(st.progress) + '… keep the app open until it finishes.</p>' : '') +
    (folders.root ? '<p><a href="' + drive.folderLink(folders.root) + '" target="_blank" rel="noopener">' + icon('drive') + 'Open the ABS Fleet folder in Google Drive</a></p>' : '');
}

function settingsHtml() {
  const cid = clientId();
  const connected = drive.isConnected();
  const locs = store.locations();
  const counts = (id) => store.live('vehicles').filter((v) => v.location === id).length;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  return '<div class="sheet-inner">' + head({ title: 'Settings', sub: 'ABS Fleet ' + APP_VERSION }) + '<div class="sheet-body">' +
    '<section class="card"><h3>' + icon('drive') + 'Google Drive sync</h3><div id="syncState">' + syncStateHtml() + '</div>' +
    '<div class="row-wrap">' +
    (connected
      ? '<button type="button" class="btn primary" data-act="sync-now">' + icon('sync') + 'Sync now</button>' +
        (drive.tokenValid() ? '' : '<button type="button" class="btn" data-act="sign-in">Sign in again</button>') +
        '<button type="button" class="btn ghost danger-text" data-act="disconnect">Disconnect</button>'
      : '<button type="button" class="btn primary" data-act="sign-in"' + (cid ? '' : ' disabled') + '>' + icon('drive') + 'Connect Google Drive</button>') +
    '</div>' +
    '<label class="check"><input type="checkbox" id="autoSignIn"' + (LS.get('autoSignIn', true) ? ' checked' : '') + '> Sign in again automatically when the app opens</label>' +
    '<details' + (cid ? '' : ' open') + '><summary>Google Client ID (one-time setup)</summary>' +
    '<p class="small">Create an OAuth client of type <b>Web application</b> in the <b>ABS Agents</b> Google Cloud project, then paste its Client ID here. Full steps are in the <b>README</b> of the ABS-Fleet repository on GitHub.</p>' +
    '<label class="field"><span>Client ID</span><input type="text" id="clientIdInput" class="mono" value="' + esc(cid) + '" placeholder="1234-abc.apps.googleusercontent.com" spellcheck="false"></label>' +
    '<div class="field"><span>Authorized JavaScript origin</span><div class="copy-row"><code>' + esc(location.origin) + '</code><button type="button" class="icon-btn tiny" data-act="copy" data-text="' + esc(location.origin) + '">' + icon('copy') + '</button></div></div>' +
    '<div class="field"><span>Authorized redirect URI</span><div class="copy-row"><code>' + esc(drive.redirectUri()) + '</code><button type="button" class="icon-btn tiny" data-act="copy" data-text="' + esc(drive.redirectUri()) + '">' + icon('copy') + '</button></div></div>' +
    '<button type="button" class="btn" data-act="save-client">Save Client ID</button></details></section>' +

    folderCardHtml() +

    '<section class="card"><h3>' + icon('move') + 'Locations</h3><p class="small muted">The lots on the board. Rename one here; a location with vehicles in it can\'t be removed.</p>' +
    '<ul class="loc-list">' + locs.map((l) => '<li><input type="text" value="' + esc(l.name) + '" data-loc-name="' + esc(l.id) + '" aria-label="Location name"><span class="muted">' + counts(l.id) + '</span>' +
      '<button type="button" class="icon-btn tiny" data-act="remove-loc" data-loc="' + esc(l.id) + '"' + (counts(l.id) || locs.length < 2 ? ' disabled' : '') + ' aria-label="Remove">' + icon('trash') + '</button></li>').join('') + '</ul>' +
    '<div class="row-wrap"><input type="text" id="newLoc" placeholder="New location name"><button type="button" class="btn" data-act="add-loc">' + icon('plus') + 'Add</button></div></section>' +

    '<section class="card"><h3>' + icon('download') + 'Data</h3>' +
    '<p class="small">Bring in the vehicle list: pick the <b>ABS Vehicle list</b> Excel file (one sheet per location) or a workbook exported from this app. Vehicles are matched by VIN, then New ID; a blank cell never erases what is already here.</p>' +
    '<div class="row-wrap"><button type="button" class="btn" data-act="import">' + icon('upload') + 'Import from Excel</button>' +
    '<button type="button" class="btn" data-act="photos-zip">' + icon('image') + 'Import photos (ZIP)</button>' +
    '<button type="button" class="btn ghost" data-act="photos-folder">' + icon('image') + 'Import photos (folder)</button>' +
    '<button type="button" class="btn" data-act="export">' + icon('download') + 'Export to Excel</button>' +
    '<button type="button" class="btn ghost" data-act="backup">Download backup (.json)</button></div>' +
    '<div class="row-wrap"><button type="button" class="btn" data-act="samsara">' + icon('upload') + 'Import Samsara mileage</button>' +
    '<button type="button" class="btn" data-act="labels">' + icon('qr') + 'Print QR stickers</button>' +
    '<button type="button" class="btn ghost" data-act="trash">' + icon('restore') + 'Recently deleted (' + recentlyDeleted(store.data).length + ')</button></div></section>' +

    '<section class="card"><h3>' + icon('install') + 'Install the app</h3>' +
    (standalone ? '<p>Installed. It opens from your home screen / Start menu like any other app.</p>'
      : deferredInstall ? '<p>Install ABS Fleet so it opens in its own window and works offline.</p><button type="button" class="btn primary" data-act="install">' + icon('install') + 'Install ABS Fleet</button>'
        : ios ? '<p>On iPhone: tap the <b>Share</b> button in Safari, then <b>Add to Home Screen</b>.</p>'
          : '<p>In Chrome or Edge: open the browser menu and choose <b>Install ABS Fleet</b> (or <b>Apps → Install this site as an app</b>). On Android: menu → <b>Add to Home screen</b>.</p>') +
    '</section>' +
    '<p class="muted small center">Vehicles: ' + store.live('vehicles').length + ' · Service records: ' + store.live('services').length + ' · Pictures: ' + store.live('photos').length + '</p>' +
    '</div></div>';
}

// ------------------------------------------------------------ vehicle folders
// Files dropped into a vehicle's folder in Google Drive (js/inbox.js).

function folderCardHtml() {
  const w = inbox.get();
  const connected = drive.isConnected();
  let body = '<p class="small">Drop PDFs and pictures into a vehicle\'s folder in Google Drive (for example <b>Fleet / Hot Springs / T091234</b>) and the app adds them to that vehicle on the next sync: pictures to Photos; estimates, invoices, registrations and other papers to Documents, with the type, date, total and odometer read from the file. A higher odometer reading updates the mileage, and a paid invoice also adds a service record. Your files in Drive are never changed.</p>';
  if (!w.on) {
    body += '<div class="row-wrap"><button type="button" class="btn primary" data-act="folders-on"' + (connected ? '' : ' disabled') + '>' + icon('drive') + 'Turn on</button></div>' +
      (connected ? '' : '<p class="muted small">Connect Google Drive first.</p>');
  } else if (!drive.canReadFolders()) {
    body += '<p class="warn-box small">Google needs to allow the app to <b>read</b> your Drive folders. Tap below and sign in; if Google says the app is unverified, choose <b>Advanced</b> → <b>Go to ABS Fleet</b>.</p>' +
      '<div class="row-wrap"><button type="button" class="btn primary" data-act="folders-allow">' + icon('drive') + 'Allow access</button><button type="button" class="btn ghost" data-act="folders-off">Turn off</button></div>';
  } else {
    if (w.folderId) body += '<p>Watching <a href="' + drive.folderLink(w.folderId) + '" target="_blank" rel="noopener">' + icon('drive') + esc(w.folderName || 'folder') + '</a>' + (w.lastScan ? ' · checked ' + esc(relTime(w.lastScan)) : '') + '.</p>';
    else if (w.needsFolder) body += '<p class="warn-box small">No single folder named <b>Fleet</b> was found. Paste the link of the folder that holds the vehicle folders.</p>';
    else body += '<p class="muted small">Looking for the Fleet folder on the next sync…</p>';
    if (w.preview) {
      const p = w.preview;
      body += '<div class="warn-box"><p>Found <b>' + (p.docs + p.photos) + '</b> file' + (p.docs + p.photos === 1 ? '' : 's') + ' in ' + p.vehicles + ' vehicle folder' + (p.vehicles === 1 ? '' : 's') + ' that ' + (p.docs + p.photos === 1 ? 'is' : 'are') + ' not in the app yet: ' + p.docs + ' document' + (p.docs === 1 ? '' : 's') + ' and ' + p.photos + ' picture' + (p.photos === 1 ? '' : 's') + '.</p>' +
        '<div class="row-wrap"><button type="button" class="btn primary" data-act="folders-all">Add them</button><button type="button" class="btn ghost" data-act="folders-new">Skip them; only new files from now on</button></div></div>';
    }
    if (w.error) body += '<p class="error-text small">' + esc(w.error) + '</p>';
    body += '<div class="row-wrap"><button type="button" class="btn" data-act="folders-check"' + (w.folderId ? '' : ' disabled') + '>' + icon('sync') + 'Check now</button><button type="button" class="btn ghost" data-act="folders-off">Turn off</button></div>' +
      '<details' + (w.needsFolder ? ' open' : '') + '><summary>' + (w.folderId ? 'Use a different folder' : 'Choose the folder') + '</summary>' +
      '<label class="field"><span>Google Drive folder link</span><input type="text" id="folderLinkInput" placeholder="https://drive.google.com/drive/folders/…" spellcheck="false"></label>' +
      '<button type="button" class="btn" data-act="folders-set">Use this folder</button></details>';
    const log = (w.log || []).slice(0, 12);
    if (log.length) {
      body += '<h4 class="small-head">Recently added</h4><ul class="pickup-log">' + log.map((e) => '<li><button type="button" class="pickup-row' + (e.kind === 'error' ? ' bad' : '') + '" data-act="open-vehicle" data-id="' + esc(e.vehicleId) + '">' +
        '<b>' + esc(e.unit || '') + '</b><span>' + esc(e.text || '') + (e.changes && e.changes.length ? ' · ' + esc(e.changes.join(', ')) : '') + '</span><small>' + esc(relTime(e.at)) + ' · ' + esc(e.path || '') + '</small></button></li>').join('') + '</ul>';
    }
  }
  return '<section class="card" id="folderCard"><h3>' + icon('file') + 'Vehicle folders in Drive</h3>' + body + '</section>';
}

function refreshFolderCard() {
  const c = sheet && sheet.kind === 'settings' && $('#folderCard');
  const input = $('#folderLinkInput');
  if (c && !(input && (input.value || document.activeElement === input))) c.outerHTML = folderCardHtml();
}

function onPickup(result) {
  refreshFolderCard();
  if (!result || !result.added || !result.added.length) return;
  const ok = result.added.filter((e) => e.kind !== 'error');
  renderBoard();
  if (sheet && sheet.kind === 'vehicle' && sheet.mode === 'view' && !sheet.svc && !sheet.doc && ok.some((e) => e.vehicleId === sheet.id)) { sheet.keepScroll = true; renderSheet(); }
  if (!ok.length) return;
  const docs = ok.filter((e) => e.kind === 'doc').length, pics = ok.length - docs;
  const miles = ok.filter((e) => (e.changes || []).some((c) => /^mileage/.test(c))).length;
  const one = ok.length === 1 ? ok[0] : null;
  const text = one ? one.unit + ': ' + one.text + (one.changes.length ? ' · ' + one.changes.join(', ') : '')
    : 'Added from Drive: ' + [docs ? docs + ' document' + (docs === 1 ? '' : 's') : '', pics ? pics + ' picture' + (pics === 1 ? '' : 's') : ''].filter(Boolean).join(', ') + (miles ? ' · mileage updated on ' + miles : '');
  toast(text, { timeout: 9000, action: one ? 'Open' : '', onAction: one ? () => openVehicle(one.vehicleId, one.kind === 'doc' ? 'docs' : 'photos') : null });
}

async function folderAction(act) {
  if (act === 'folders-on') {
    inbox.turnOn();
    if (!drive.canReadFolders()) { toast('Google will ask to allow reading your Drive folders.'); setTimeout(() => startSignIn(), 900); return; }
  } else if (act === 'folders-allow') { startSignIn(); return; }
  else if (act === 'folders-off') { inbox.turnOff(); return; }
  else if (act === 'folders-all' || act === 'folders-new') inbox.acceptPreview(act === 'folders-all' ? 'all' : 'new');
  else if (act === 'folders-check') inbox.requestFull();
  else if (act === 'folders-set') {
    const id = drive.folderIdFromLink(($('#folderLinkInput') || {}).value);
    if (!id) { toast('Paste the link of a Google Drive folder.', { error: true }); return; }
    try {
      const m = await drive.getMeta(id);
      if (m.mimeType !== 'application/vnd.google-apps.folder') throw new Error('That link is a file, not a folder.');
      inbox.setFolder(m.id, m.name);
    } catch (e) { if (e instanceof drive.AuthError) return startSignIn(); toast(e.message || String(e), { error: true }); return; }
  }
  if (!drive.tokenValid()) return startSignIn();
  try { await sync.syncNow({ force: true }); } catch (e) { if (!(e instanceof drive.AuthError)) toast(e.message, { error: true }); }
}

// ------------------------------------------------------------ export

function exportHtml() {
  const connected = drive.isConnected() && drive.tokenValid();
  return '<div class="sheet-inner">' + head({ title: 'Export to Excel', sub: sync.exportFileName() }) + '<div class="sheet-body">' +
    '<p>One workbook with every record:</p><ul class="bullets">' +
    '<li><b>Summary</b>: vehicles per location and type, in shop, reminders</li>' +
    '<li><b>All Vehicles</b> plus one sheet per location (' + store.locations().map((l) => esc(l.name)).join(', ') + ')</li>' +
    '<li><b>Service Records</b> with costs and links to the receipt pictures</li>' +
    '<li><b>Moves</b> between locations and <b>Photos</b> with Google Drive links</li></ul>' +
    '<div class="row-wrap"><button type="button" class="btn primary" data-act="export-download">' + icon('download') + 'Download Excel file</button>' +
    (connected ? '<button type="button" class="btn" data-act="export-drive">' + icon('drive') + 'Save to Google Drive</button>' : '') +
    (navigator.canShare ? '<button type="button" class="btn ghost" data-act="export-share">Share…</button>' : '') + '</div>' +
    (connected ? '' : '<p class="muted small">Connect Google Drive in Settings to also save exports to the ABS Fleet / Exports folder.</p>') +
    '<div id="exportResult"></div></div></div>';
}

async function runExport(how) {
  const out = $('#exportResult');
  out.innerHTML = '<p class="muted">Building the workbook…</p>';
  try {
    const blob = await excel.buildWorkbook();
    const name = sync.exportFileName();
    if (how === 'download') { downloadFile(blob, name); out.innerHTML = '<p>Downloaded <b>' + esc(name) + '</b>.</p>'; }
    else if (how === 'share') {
      const file = new File([blob], name, { type: blob.type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: name });
      else downloadFile(blob, name);
      out.innerHTML = '';
    } else {
      const f = await sync.saveExportToDrive(blob, name);
      out.innerHTML = '<p>Saved to Google Drive: <a href="' + esc(f.webViewLink || drive.fileLink(f.id)) + '" target="_blank" rel="noopener">' + esc(name) + '</a></p>';
    }
  } catch (e) {
    if (e && e.name === 'AbortError') { out.innerHTML = ''; return; }
    out.innerHTML = '<p class="error-text">' + esc(e.message || String(e)) + '</p>';
  }
}

// ------------------------------------------------------------ import

async function startImport() {
  const files = await pickFiles($('#fileExcel'));
  if (!files.length) return;
  openSheet({ kind: 'import', busy: true, fileName: files[0].name });
  try {
    const rows = await excel.readWorkbook(files[0]);
    const plan = planImport({ vehicles: store.data.vehicles, locations: store.locations() }, rows);
    sheet = { kind: 'import', rows, plan, fileName: files[0].name };
  } catch (e) {
    sheet = { kind: 'import', error: e.message || String(e), fileName: files[0].name };
  }
  renderSheet();
}

function importHtml() {
  const s = sheet;
  let body;
  if (s.busy) body = '<p class="muted">Reading ' + esc(s.fileName) + '…</p>';
  else if (s.error) body = '<p class="error-text">' + esc(s.error) + '</p>';
  else {
    const { summary, addedLocations, vehicles, moves } = s.plan;
    const n = s.rows.length;
    body = n ? '<p>Found <b>' + n + '</b> vehicle' + (n === 1 ? '' : 's') + ' in <b>' + esc(s.fileName) + '</b>.</p>' +
      '<ul class="bullets"><li><b>' + summary.added + '</b> new</li><li><b>' + summary.updated + '</b> updated' + (moves.length ? ' (' + moves.length + ' moved to another location)' : '') + '</li><li><b>' + summary.unchanged + '</b> already up to date</li>' +
      (addedLocations.length ? '<li>New location' + (addedLocations.length > 1 ? 's' : '') + ': <b>' + addedLocations.map(esc).join(', ') + '</b></li>' : '') +
      (summary.noLocation ? '<li>' + summary.noLocation + ' without a location go to <b>' + esc((s.plan.locations[0] || {}).name || '') + '</b></li>' : '') + '</ul>' +
      (vehicles.length ? '<div class="preview"><table><thead><tr><th>New ID</th><th>Type</th><th>Year / Make & Model</th><th>Location</th></tr></thead><tbody>' +
        vehicles.slice(0, 200).map((v) => '<tr><td>' + esc(v.unitId) + '</td><td>' + esc(typeById(v.type).label) + '</td><td>' + esc([v.year, v.makeModel].filter(Boolean).join(' ')) + '</td><td>' + esc((s.plan.locations.find((l) => l.id === v.location) || {}).name || '') + '</td></tr>').join('') +
        '</tbody></table></div>' : '') +
      '<div class="row-end sticky-actions"><button type="button" class="btn ghost" data-act="close">Cancel</button><button type="button" class="btn primary" data-act="do-import"' + (vehicles.length ? '' : ' disabled') + '>Import ' + vehicles.length + ' vehicle' + (vehicles.length === 1 ? '' : 's') + '</button></div>'
      : '<p>No vehicles found in <b>' + esc(s.fileName) + '</b>. The sheet needs a heading row with SERIAL / VIN (or New ID, Year and Make & Model).</p>';
  }
  return '<div class="sheet-inner">' + head({ title: 'Import from Excel' }) + '<div class="sheet-body">' + body + '</div></div>';
}

async function doImport() {
  const { plan } = sheet;
  if (plan.addedLocations.length) await store.saveMeta({ ...store.data.meta, locations: plan.locations });
  await store.saveMany('vehicles', plan.vehicles);
  await store.saveMany('moves', plan.moves);
  closeSheet();
  renderBoard();
  toast('Imported: ' + plan.summary.added + ' new, ' + plan.summary.updated + ' updated');
}

// ------------------------------------------------------------ archive
// Sold / retired vehicles: off the board, listed here, newest sale first.

function archiveHtml() {
  const list = store.live('vehicles').filter(isArchived)
    .sort((a, b) => String(b.soldDate || '').localeCompare(String(a.soldDate || '')) || cmp(a, b));
  const body = list.length
    ? '<ul class="arch-list">' + list.map((v) => '<li><button type="button" class="arch-row" data-act="open-vehicle" data-id="' + v.id + '">' +
        '<span class="arch-art">' + artHtml(v) + '</span>' +
        '<span class="arch-main"><b>' + esc(displayName(v)) + '</b><span>' + esc([v.year, v.makeModel].filter(Boolean).join(' ')) + '</span>' +
        (v.notes ? '<small>' + esc(v.notes.split('\n')[0]) + '</small>' : '') + '</span>' +
        '<span class="arch-side">' + esc(v.soldDate ? fmtDate(v.soldDate) : 'No date') + '<small>' + esc(store.locationName(v.location)) + '</small></span>' +
        '</button></li>').join('') + '</ul>'
    : '<div class="empty-note">' + icon('history', 'i big') + '<p>No sold or retired vehicles yet.</p><p class="muted">Set a vehicle\'s Status to <b>' + ARCHIVED + '</b> and it moves here. Importing the master list also brings in its Sold-Decommissioned sheet.</p></div>';
  return '<div class="sheet-inner">' + head({ title: 'Archive', sub: list.length + ' sold / retired vehicle' + (list.length === 1 ? '' : 's') }) +
    '<div class="sheet-body">' + body + '</div></div>';
}

// ------------------------------------------------------------ quick mileage
// One screen per location: type the new readings, save once.

function mileageHtml() {
  const locs = store.locations();
  const loc = sheet.loc || (locs[0] || {}).id;
  const order = (v) => TYPES.findIndex((t) => t.id === v.type);
  const list = store.live('vehicles').filter((v) => v.location === loc && !isArchived(v) && v.type !== 'trailer')
    .sort((a, b) => order(a) - order(b) || cmp(a, b));
  return '<div class="sheet-inner">' + head({ title: 'Update mileage', sub: store.locationName(loc) + ' · ' + list.length + ' vehicles (trailers left out)' }) +
    '<div class="sheet-body">' +
    '<div class="seg">' + locs.map((l) => '<button type="button" class="seg-btn' + (l.id === loc ? ' on' : '') + '" data-act="mileage-loc" data-loc="' + esc(l.id) + '">' + esc(l.name) + '</button>').join('') + '</div>' +
    '<div class="row-between"><p class="muted small">Type the new odometer reading for each vehicle you checked; leave the rest blank. Saving sets “Mileage Updated” to today.</p>' +
    '<button type="button" class="btn small" data-act="samsara">' + icon('upload') + 'Import from Samsara</button></div>' +
    (list.length ? '<form id="mileageForm" class="mileage-form" autocomplete="off"><table class="mileage-table"><thead><tr><th>Vehicle</th><th>Last reading</th><th>New mileage</th></tr></thead><tbody>' +
      list.map((v) => '<tr><td><b>' + esc(displayName(v)) + '</b><small>' + esc([v.year, v.makeModel].filter(Boolean).join(' ')) + '</small></td>' +
        '<td>' + (v.mileage ? esc(fmtMiles(v.mileage)) + '<small>' + esc(fmtDate(v.mileageUpdated) || 'no date') + '</small>' : '<span class="muted">—</span>') + '</td>' +
        '<td><input type="text" inputmode="numeric" name="m-' + v.id + '" aria-label="New mileage for ' + esc(displayName(v)) + '"></td></tr>').join('') +
      '</tbody></table><div class="row-end sticky-actions"><button type="button" class="btn ghost" data-act="close">Cancel</button><button type="submit" class="btn primary">Save mileage</button></div></form>'
      : '<p class="muted">No vehicles with an odometer at this location.</p>') +
    '</div></div>';
}

async function saveMileage(form) {
  const today = isoDate();
  const updates = [], lower = [];
  for (const el of form.querySelectorAll('input[name^="m-"]')) {
    const n = parseNumberLoose(el.value);
    if (n === null || n <= 0) continue;
    const v = store.byId('vehicles', el.name.slice(2));
    if (!v) continue;
    if (v.mileage && n < Number(v.mileage)) lower.push(displayName(v) + ': ' + fmtMiles(v.mileage) + ' → ' + fmtMiles(n));
    updates.push({ ...v, mileage: n, mileageUpdated: today });
  }
  if (!updates.length) { toast('Type at least one new reading.', { error: true }); return; }
  if (lower.length && !(await confirmBox({ title: 'Lower than before', text: lower.join('\n') + '\nSave anyway?', ok: 'Save' }))) return;
  await store.saveMany('vehicles', updates);
  closeSheet(); renderBoard();
  toast('Mileage updated for ' + updates.length + ' vehicle' + (updates.length === 1 ? '' : 's'));
}

// ------------------------------------------------------------ photo import
// A ZIP (or a folder on this computer) with a folder per vehicle New ID, e.g.
// "Hot Springs/V174669/IMG_7719.jpeg". Each picture is matched to its vehicle,
// shrunk to 1600 px and added to the vehicle's pictures; the next sync copies
// them to Drive. Pictures already imported from the same path are skipped.

const IMG_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', heic: 'image/heic', heif: 'image/heif' };
const mimeOf = (name) => IMG_TYPES[(String(name).split('.').pop() || '').toLowerCase()] || '';

async function startPhotoImport(how) {
  const files = await pickFiles(how === 'zip' ? $('#fileZip') : $('#fileFolder'));
  if (!files.length) return;
  openSheet({ kind: 'photos', stage: 'reading', fileName: files.length === 1 ? files[0].name : files.length + ' files' });
  try {
    let items = [];
    if (how === 'zip') {
      for (const f of files) {
        const entries = await readZip(f);
        items = items.concat(entries.filter((e) => isImageName(e.name)).map((e) => ({ path: e.name, size: e.size, date: e.date, blob: () => e.blob(mimeOf(e.name)) })));
      }
    } else {
      items = files.filter((f) => isImageName(f.webkitRelativePath || f.name))
        .map((f) => ({ path: f.webkitRelativePath || f.name, size: f.size, date: new Date(f.lastModified), blob: async () => f }));
    }
    const vehicles = store.live('vehicles');
    const have = new Set(store.live('photos').filter((p) => p.source).map((p) => p.vehicleId + '|' + p.source));
    const groups = new Map(), unmatched = [];
    let dupes = 0;
    for (const it of items) {
      const v = matchPhotoToVehicle(it.path, vehicles);
      if (!v) { unmatched.push(it.path); continue; }
      if (have.has(v.id + '|' + it.path)) { dupes++; continue; }
      if (!groups.has(v.id)) groups.set(v.id, { v, items: [] });
      groups.get(v.id).items.push(it);
    }
    sheet = { kind: 'photos', stage: 'preview', fileName: sheet.fileName, total: items.length, groups: [...groups.values()].sort((a, b) => cmp(a.v, b.v)), unmatched, dupes };
  } catch (e) {
    sheet = { kind: 'photos', stage: 'error', error: e.message || String(e) };
  }
  renderSheet();
}

function photoImportHtml() {
  const s = sheet;
  let body;
  if (s.stage === 'reading') body = '<p class="muted">Reading ' + esc(s.fileName) + '…</p>';
  else if (s.stage === 'error') body = '<p class="error-text">' + esc(s.error) + '</p>';
  else if (s.stage === 'working') body = '<p>Shrinking and saving pictures… <b id="phCount">0</b> of ' + s.todo + '</p><progress id="phProgress" max="' + s.todo + '" value="0"></progress><p class="muted small">Keep this screen open. Large phone photos take a moment each.</p>';
  else if (s.stage === 'done') body = '<p><b>' + s.done + '</b> picture' + (s.done === 1 ? '' : 's') + ' added to ' + s.vehicles + ' vehicle' + (s.vehicles === 1 ? '' : 's') + '.' +
    (s.failed.length ? ' ' + s.failed.length + ' could not be read:</p><ul class="bullets small">' + s.failed.slice(0, 20).map((f) => '<li>' + esc(f) + '</li>').join('') + '</ul>' : '</p>') +
    '<p class="muted small">' + (drive.isConnected() ? 'They are being copied to Google Drive (ABS Fleet / Photos) now; other devices get them on their next sync.' : 'Connect Google Drive in Settings to copy them to Drive and your other devices.') + '</p>' +
    '<div class="row-end"><button type="button" class="btn primary" data-act="close">Done</button></div>';
  else {
    const n = s.groups.reduce((t, g) => t + g.items.length, 0);
    const folders = [...new Set(s.unmatched.map((p) => p.split('/').slice(0, -1).join('/') || p))];
    body = '<p>Found <b>' + s.total + '</b> picture' + (s.total === 1 ? '' : 's') + ' in ' + esc(s.fileName) + '.</p><ul class="bullets">' +
      '<li><b>' + n + '</b> match <b>' + s.groups.length + '</b> vehicle' + (s.groups.length === 1 ? '' : 's') + '</li>' +
      (s.dupes ? '<li>' + s.dupes + ' already imported (skipped)</li>' : '') +
      (s.unmatched.length ? '<li>' + s.unmatched.length + ' in folders that match no vehicle (skipped)</li>' : '') + '</ul>' +
      (s.groups.length ? '<div class="preview"><table><thead><tr><th>Vehicle</th><th>Make & Model</th><th>Pictures</th></tr></thead><tbody>' +
        s.groups.map((g) => '<tr><td>' + esc(displayName(g.v)) + (isArchived(g.v) ? ' <small class="muted">(Archive)</small>' : '') + '</td><td>' + esc([g.v.year, g.v.makeModel].filter(Boolean).join(' ')) + '</td><td>' + g.items.length + '</td></tr>').join('') +
        '</tbody></table></div>' : '') +
      '<label class="check"><input type="checkbox" id="phCover"> Use each vehicle\'s first picture as its board picture (only vehicles without one)</label>' +
      (folders.length ? '<details><summary>Folders with no matching vehicle (' + folders.length + ')</summary><ul class="bullets small">' + folders.slice(0, 40).map((f) => '<li>' + esc(f) + '</li>').join('') + '</ul></details>' : '') +
      '<div class="row-end sticky-actions"><button type="button" class="btn ghost" data-act="close">Cancel</button><button type="button" class="btn primary" data-act="do-photos"' + (n ? '' : ' disabled') + '>Import ' + n + ' picture' + (n === 1 ? '' : 's') + '</button></div>';
  }
  return '<div class="sheet-inner">' + head({ title: 'Import photos' }) + '<div class="sheet-body">' + body + '</div></div>';
}

async function doPhotoImport(useAsCover = false) {
  const groups = sheet.groups;
  const todo = groups.reduce((t, g) => t + g.items.length, 0);
  sheet = { kind: 'photos', stage: 'working', todo };
  renderSheet();
  let done = 0, i = 0, batch = [];
  const failed = [], touched = new Set(), firstOf = new Map();
  for (const g of groups) {
    for (const it of g.items) {
      i++;
      try {
        const b = await processImport(await it.blob());
        const p = { id: uid(), vehicleId: g.v.id, kind: 'vehicle', caption: '', takenAt: (it.date && !isNaN(it.date) ? it.date : new Date()).toISOString(), source: it.path };
        await store.putBlob(p.id, b);
        batch.push(p); done++; touched.add(g.v.id);
        if (!firstOf.has(g.v.id)) firstOf.set(g.v.id, p.id);
        if (batch.length >= 10) { await store.saveMany('photos', batch, { quiet: true }); batch = []; }
      } catch (e) {
        failed.push(it.path + (/heic|heif/i.test(it.path) ? ' (HEIC: this browser cannot read it)' : ''));
      }
      const c = $('#phCount'), pr = $('#phProgress');
      if (c) c.textContent = String(i);
      if (pr) pr.value = i;
    }
  }
  if (batch.length) await store.saveMany('photos', batch, { quiet: true });
  if (useAsCover) {
    const covers = [...firstOf.keys()].map((vid) => store.byId('vehicles', vid)).filter((v) => v && !v.coverPhotoId)
      .map((v) => ({ ...v, coverPhotoId: firstOf.get(v.id) }));
    if (covers.length) await store.saveMany('vehicles', covers, { quiet: true });
  }
  sync.schedule(500);
  sheet = { kind: 'photos', stage: 'done', done, failed, vehicles: touched.size };
  renderSheet();
  renderBoard();
}

// ------------------------------------------------------------ data check
// Likely typos and missing basics (model.dataIssues). "OK as is" stores the
// check in the vehicle's dqIgnore so it stops showing for that vehicle.

function dqInlineHtml(v) {
  if (isArchived(v)) return '';
  const issues = dataIssues(store.live('vehicles')).filter((i) => i.vehicleId === v.id);
  const ign = v.dqIgnore || [];
  if (!issues.length && !ign.length) return '';
  return '<section class="dq-inline"><h3>' + icon('check') + 'Data check</h3>' +
    (issues.length ? '<ul>' + issues.map((i) => '<li class="' + i.level + '"><span>' + esc(i.text) + '</span><button type="button" class="btn small ghost" data-act="dq-ignore" data-id="' + v.id + '" data-code="' + i.code + '">OK as is</button></li>').join('') + '</ul>' : '') +
    (ign.length ? '<p class="muted small">Marked OK as is: ' + ign.map((c) => esc(DQ_CHECKS[c] || c)).join(', ') + ' · <button type="button" class="link-btn" data-act="dq-reset" data-id="' + v.id + '">Check again</button></p>' : '') +
    '</section>';
}

function dqHtml() {
  const issues = dataIssues(store.live('vehicles'));
  const nV = new Set(issues.map((i) => i.vehicleId)).size;
  const groups = Object.keys(DQ_CHECKS).map((code) => ({ code, items: issues.filter((i) => i.code === code) })).filter((g) => g.items.length);
  const body = groups.length
    ? '<p class="small">Likely typos and missing basics. Tap a vehicle to fix it, or <b>OK as is</b> when the record is right. VINs are checked with their built-in check digit, which catches most typos.</p>' +
      groups.map((g) => '<section class="dl-group"><h3>' + esc(DQ_CHECKS[g.code]) + ' <span class="muted">' + g.items.length + '</span></h3><ul class="dq-list">' +
        g.items.map((i) => {
          const v = store.byId('vehicles', i.vehicleId);
          return '<li><button type="button" class="dq-row" data-act="open-vehicle" data-id="' + v.id + '"><b>' + esc(displayName(v)) + '</b><span>' + esc([v.year, v.makeModel].filter(Boolean).join(' ') + (v.vin && /vin/.test(g.code) ? ' · ' + v.vin : '')) + '</span><small class="' + i.level + '">' + esc(i.text) + '</small></button>' +
            '<button type="button" class="btn small ghost" data-act="dq-ignore" data-id="' + v.id + '" data-code="' + i.code + '">OK as is</button></li>';
        }).join('') + '</ul></section>').join('')
    : '<div class="empty-note">' + icon('check', 'i big') + '<p><b>All clear.</b></p><p class="muted">Every vehicle on the board has a valid VIN, a tag, a registration date and recent mileage.</p></div>';
  return '<div class="sheet-inner">' + head({ title: 'Data check', sub: issues.length ? issues.length + ' item' + (issues.length === 1 ? '' : 's') + ' on ' + nV + ' vehicle' + (nV === 1 ? '' : 's') : 'Nothing to fix' }) +
    '<div class="sheet-body">' + body + '</div></div>';
}

// ------------------------------------------------------------ recently deleted

function trashHtml() {
  const items = recentlyDeleted(store.data);
  const nameOf = (id) => { const v = store.byId('vehicles', id); return v ? displayName(v) : 'Vehicle'; };
  const rows = items.map(({ collection: c, record: r, at }) => {
    const v = c === 'vehicles' ? null : store.byId('vehicles', r.vehicleId);
    let title, sub, art;
    if (c === 'vehicles') {
      const kids = ['services', 'photos', 'documents'].map((cc) => store.data[cc].filter((x) => x.deleted && x.deletedWith === r.id).length);
      title = displayName(r);
      sub = [[r.year, r.makeModel].filter(Boolean).join(' '), kids[0] ? kids[0] + ' service records' : '', kids[1] ? kids[1] + ' pictures' : '', kids[2] ? kids[2] + ' documents' : ''].filter(Boolean).join(' · ');
      art = vehicleSvg(r.type);
    } else if (c === 'services') {
      title = nameOf(r.vehicleId) + ' · ' + (r.category || 'Service record');
      sub = [fmtDate(r.date), r.vendor, fmtMoney(r.cost)].filter(Boolean).join(' · ');
      art = icon('wrench', 'i big');
    } else if (c === 'photos') {
      title = nameOf(r.vehicleId) + ' · ' + (r.kind === 'receipt' ? 'Receipt' : 'Picture');
      sub = r.caption || fmtDate(isoDate(new Date(r.takenAt)));
      art = '<span class="thumb mini"><img data-photo="' + r.id + '" alt=""></span>';
    } else {
      title = nameOf(r.vehicleId) + ' · ' + (r.docType || 'Document');
      sub = r.title || r.fileName || '';
      art = icon('file', 'i big');
    }
    const parentGone = v && v.deleted;
    return '<li class="trash-row"><span class="trash-art">' + art + '</span><span class="trash-main"><b>' + esc(title) + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : '') +
      '<small>Deleted ' + esc(relTime(at)) + (r.deletedBy ? ' by ' + esc(r.deletedBy) : '') + '</small></span>' +
      (parentGone ? '<small class="muted">Restore ' + esc(displayName(v)) + ' first</small>' : '<button type="button" class="btn small" data-act="restore" data-c="' + c + '" data-id="' + r.id + '">' + icon('restore') + 'Restore</button>') + '</li>';
  });
  const body = rows.length
    ? '<p class="small">Deleted vehicles, service records, pictures and documents can be restored for 30 days. Restoring a vehicle brings back everything deleted with it.</p><ul class="trash-list">' + rows.join('') + '</ul>'
    : '<div class="empty-note">' + icon('restore', 'i big') + '<p>Nothing deleted in the last 30 days.</p></div>';
  return '<div class="sheet-inner">' + head({ title: 'Recently deleted', sub: 'Kept for 30 days' }) + '<div class="sheet-body">' + body + '</div></div>';
}

// ------------------------------------------------------------ documents
// Recall letters, registration cards, titles, insurance cards, warranties.
// A picture is shrunk to 2200 px (still readable); a PDF is kept as is.

const docUrlCache = new Map();
const isImageDoc = (d) => /^image\//.test((d && d.mimeType) || '');

async function docBlob(d) {
  let b = await store.getBlob(d.id);
  if ((!b || !b.full) && d.driveId && drive.tokenValid()) {
    const full = await drive.downloadBlob(d.driveId);
    b = { full, thumb: null };
    if (isImageDoc(d)) { try { b.thumb = await resize(await loadBitmap(full), 360, 0.72); } catch (e) { /* not a picture after all */ } }
    await store.putBlob(d.id, b);
  }
  return b || null;
}

function hydrateDocs(root) {
  for (const img of $$('img[data-doc]', root)) {
    const d = store.byId('documents', img.dataset.doc);
    if (!d) continue;
    const size = img.dataset.size === 'full' ? 'full' : 'thumb';
    const key = d.id + ':' + size;
    const miss = () => img.closest('.doc-thumb, .doc-view')?.classList.add('missing');
    if (docUrlCache.has(key)) { img.src = docUrlCache.get(key); continue; }
    docBlob(d).then((b) => {
      const x = b && (size === 'full' ? b.full : b.thumb || b.full);
      if (!x) return miss();
      const u = URL.createObjectURL(x);
      docUrlCache.set(key, u);
      img.src = u;
    }).catch(miss);
  }
}

function docState(d) {
  if (d.docType === 'Recall') return d.status === 'Closed' ? { cls: 'ok', text: 'Recall closed' } : { cls: 'shop', text: 'Open recall' };
  if (!d.expires) return null;
  const t = isoDate(), soon = isoDate(new Date(Date.now() + 30 * 86400000));
  if (d.expires < t) return { cls: 'oos', text: 'Expired ' + fmtDate(d.expires) };
  if (d.expires <= soon) return { cls: 'shop', text: 'Expires ' + fmtDate(d.expires) };
  return { cls: '', text: 'Expires ' + fmtDate(d.expires) };
}
const docRank = (d) => (d.docType === 'Recall' && d.status !== 'Closed' ? 0 : (docState(d) || {}).cls ? 1 : 2);
const docArt = (d, size) => (isImageDoc(d) ? '<img data-doc="' + d.id + '"' + (size ? ' data-size="' + size + '"' : '') + ' alt="">' : '<span class="doc-pdf">PDF</span>');
const fmtSize = (n) => (n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');

function docsTabHtml(v) {
  if (sheet.doc) return docFormHtml(v, sheet.doc);
  if (sheet.docView) {
    const d = store.byId('documents', sheet.docView);
    if (d && !d.deleted) return docViewHtml(d);
    sheet.docView = null;
  }
  const list = store.docsFor(v.id).sort((a, b) => docRank(a) - docRank(b));
  return '<div class="row-wrap"><button type="button" class="btn primary" data-act="doc-camera">' + icon('camera') + 'Scan with camera</button>' +
    '<button type="button" class="btn ghost" data-act="doc-file">' + icon('file') + 'Choose file (PDF or picture)</button></div>' +
    (list.length ? '<ul class="doc-list">' + list.map((d) => {
      const st = docState(d);
      return '<li><button type="button" class="doc-row" data-act="doc-open" data-id="' + d.id + '"><span class="doc-thumb">' + docArt(d) + '</span>' +
        '<span class="doc-main"><span class="doc-type">' + esc(d.docType || 'Document') + '</span><b>' + esc(d.title || d.docType || 'Document') + '</b>' +
        '<small>' + esc([d.issued ? 'Issued ' + fmtDate(d.issued) : '', d.driveId ? '' : 'Not in Drive yet'].filter(Boolean).join(' · ')) + '</small></span>' +
        (st ? '<span class="badge ' + st.cls + '">' + esc(st.text) + '</span>' : '') + '</button></li>';
    }).join('') + '</ul>'
      : '<div class="empty-note">' + icon('file', 'i big') + '<p>No documents yet.</p><p class="muted">Add recall letters, the registration card, title, insurance card and warranty papers. Open recalls and expiration dates show up as reminders.</p></div>');
}

function docViewHtml(d) {
  const st = docState(d);
  return '<button type="button" class="btn small ghost back-btn" data-act="doc-back">‹ All documents</button>' +
    '<button type="button" class="doc-view' + (isImageDoc(d) ? '' : ' pdf') + '" data-act="doc-view-file" data-id="' + d.id + '" title="Open">' + (isImageDoc(d) ? '<img data-doc="' + d.id + '" data-size="full" alt="' + esc(d.title || '') + '">' : '<span class="doc-pdf big">PDF</span><span>' + esc(d.fileName || 'Document') + (d.size ? ' · ' + fmtSize(d.size) : '') + '</span>') + '</button>' +
    '<section class="dl-group"><dl class="dl">' +
    '<div><dt>Type</dt><dd>' + esc(d.docType || '—') + (st ? ' <span class="badge ' + st.cls + '">' + esc(st.text) + '</span>' : '') + '</dd></div>' +
    '<div class="wide-sm"><dt>Title</dt><dd>' + esc(d.title || '—') + '</dd></div>' +
    '<div><dt>Issued</dt><dd>' + esc(fmtDate(d.issued) || '—') + '</dd></div>' +
    '<div><dt>Expires</dt><dd>' + esc(fmtDate(d.expires) || '—') + '</dd></div>' +
    '</dl></section>' +
    (d.notes ? '<section class="dl-group"><h3>Notes</h3><p class="notes">' + esc(d.notes) + '</p></section>' : '') +
    '<div class="row-wrap">' +
    '<button type="button" class="btn" data-act="doc-view-file" data-id="' + d.id + '">' + icon('file') + (isImageDoc(d) ? 'Open full size' : 'Open PDF') + '</button>' +
    '<button type="button" class="btn ghost" data-act="doc-download" data-id="' + d.id + '">' + icon('download') + 'Download</button>' +
    (d.driveId ? '<a class="btn ghost" target="_blank" rel="noopener" href="' + drive.fileLink(d.driveId) + '">' + icon('drive') + 'Drive</a>' : '') +
    (d.docType === 'Recall' ? '<button type="button" class="btn ghost" data-act="doc-toggle" data-id="' + d.id + '">' + (d.status === 'Closed' ? 'Reopen recall' : '✓ Mark recall closed') + '</button>' : '') +
    '</div>' +
    '<div class="row-between sticky-actions"><button type="button" class="btn ghost danger-text" data-act="doc-delete" data-id="' + d.id + '">' + icon('trash') + 'Delete</button>' +
    '<button type="button" class="btn primary" data-act="doc-edit" data-id="' + d.id + '">' + icon('edit') + 'Edit</button></div>';
}

function docFormHtml(v, s) {
  const pf = s.pending;
  const preview = pf ? '<div class="doc-preview">' + (pf.url ? '<img src="' + pf.url + '" alt="">' : '<span class="doc-pdf">PDF</span>') + '<span>' + esc(pf.fileName || '') + ' · ' + fmtSize(pf.full.size) + '</span></div>' : '';
  return '<form id="docForm" class="form" autocomplete="off"><fieldset><legend>' + (s.id ? 'Edit document' : 'New document') + '</legend>' + preview +
    '<div class="grid">' +
    '<label class="field"><span>Type</span><select name="docType">' + DOC_TYPES.map((t) => '<option' + (s.docType === t ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
    '<label class="field" id="docStatusField"' + (s.docType === 'Recall' ? '' : ' hidden') + '><span>Recall status</span><select name="status"><option' + (s.status !== 'Closed' ? ' selected' : '') + '>Open</option><option' + (s.status === 'Closed' ? ' selected' : '') + '>Closed</option></select></label>' +
    '<label class="field wide"><span>Title</span><input type="text" name="title" value="' + esc(s.title || '') + '" placeholder="e.g. Brake hose recall letter"></label>' +
    '<label class="field"><span>Issued / dated</span><input type="date" name="issued" value="' + esc(s.issued || '') + '"></label>' +
    '<label class="field"><span>Expires</span><input type="date" name="expires" value="' + esc(s.expires || '') + '"></label>' +
    '<label class="field wide"><span>Notes</span><textarea name="notes" rows="3">' + esc(s.notes || '') + '</textarea></label>' +
    '</div>' + (s.fromPhoto ? '<p class="hint">The picture moves from Photos to Documents.</p>' : '') + '</fieldset>' +
    '<div class="row-between sticky-actions">' + (s.id ? '<button type="button" class="btn ghost danger-text" data-act="doc-delete">' + icon('trash') + 'Delete</button>' : '<span></span>') +
    '<div class="row-end"><button type="button" class="btn ghost" data-act="doc-cancel">Cancel</button><button type="submit" class="btn primary">Save document</button></div></div></form>';
}

async function processDocFile(f) {
  const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  if (isPdf) {
    if (f.size > 20e6) throw new Error('That PDF is over 20 MB. Save a smaller copy and try again.');
    return { full: f, thumb: null, fileName: f.name, mimeType: 'application/pdf', url: '' };
  }
  const bmp = await loadBitmap(f);
  const full = await resize(bmp, 2200, 0.85), thumb = await resize(bmp, 360, 0.72);
  return { full, thumb, fileName: (f.name || 'scan').replace(/\.[^.]+$/, '') + '.jpg', mimeType: 'image/jpeg', url: URL.createObjectURL(thumb) };
}

async function addDoc(camera) {
  const files = await pickFiles(camera ? $('#fileCamera') : $('#fileDoc'));
  if (!files.length) return;
  const f = files[0];
  try {
    const pending = await processDocFile(f);
    const base = camera ? '' : f.name.replace(/\.[^.]+$/, '');
    sheet.doc = { docType: /recall|campaign|\bcil\b|notice/i.test(base) ? 'Recall' : 'Other', title: base, issued: isoDate(), status: 'Open', pending };
    sheet.docView = null;
    renderSheet();
  } catch (e) { toast(e.message || 'Could not read that file', { error: true }); }
}

// A document full screen inside the app: the pages of a PDF (pdf.js) or the
// picture. Opening it in a new browser tab doesn't work on every device.
async function openDocViewer(d, blob) {
  const box = $('#lightbox');
  const v = store.byId('vehicles', d.vehicleId) || {};
  const isPdf = !isImageDoc(d);
  const url = isPdf ? '' : URL.createObjectURL(blob);
  box.innerHTML = '<div class="lb-inner"><div class="lb-top"><div><b>' + esc(displayName(v)) + '</b> · ' + esc(d.docType || 'Document') + '<small>' + esc(d.title || d.fileName || '') + '</small></div>' +
    '<button type="button" class="icon-btn light" data-lb="close" aria-label="Close">' + icon('close') + '</button></div>' +
    (isPdf ? '<div class="pdf-pages" id="pdfPages"><p class="pdf-note">Opening…</p></div>' : '<div class="lb-img"><img src="' + url + '" alt="' + esc(d.title || '') + '"></div>') +
    '<div class="lb-bar"><span class="pdf-note" id="pdfInfo"></span>' +
    (d.driveId ? '<a class="btn ghost light" target="_blank" rel="noopener" href="' + drive.fileLink(d.driveId) + '">' + icon('drive') + 'Drive</a>' : '') +
    '<button type="button" class="btn ghost light" data-lb="save">' + icon('download') + 'Download</button></div></div>';
  box.onclick = (e) => {
    const b = e.target.closest('[data-lb]');
    if (b && b.dataset.lb === 'close') box.close();
    else if (b && b.dataset.lb === 'save') downloadFile(blob, sync.docFileName(d));
  };
  box.onclose = () => { if (url) URL.revokeObjectURL(url); box.onclose = null; };
  box.showModal();
  if (!isPdf) return;
  const host = $('#pdfPages');
  try {
    const r = await renderPdf(blob, host);
    const info = $('#pdfInfo');
    if (info) info.textContent = r.pages + ' page' + (r.pages === 1 ? '' : 's') + (r.shown < r.pages ? ' (first ' + r.shown + ' shown; Download for all)' : '');
  } catch (e) {
    if (host && host.isConnected) host.innerHTML = '<p class="pdf-note">This PDF can\'t be shown here. Use <b>Download</b>' + (d.driveId ? ' or <b>Drive</b>' : '') + ' to open it.</p>';
  }
}

async function saveDoc() {
  const f = $('#docForm');
  const fd = new FormData(f);
  const s = sheet.doc;
  const fields = {
    docType: fd.get('docType') || 'Other', title: String(fd.get('title') || '').trim(), issued: fd.get('issued') || '', expires: fd.get('expires') || '',
    notes: String(fd.get('notes') || '').trim()
  };
  fields.status = fields.docType === 'Recall' ? (fd.get('status') || 'Open') : '';
  let id = s.id;
  if (id) {
    await store.save('documents', { ...store.byId('documents', id), ...fields });
  } else {
    id = uid();
    const pf = s.pending;
    await store.putBlob(id, { full: pf.full, thumb: pf.thumb || null });
    const rec = { id, vehicleId: sheet.id, ...fields, fileName: pf.fileName, mimeType: pf.mimeType, size: pf.full.size, createdAt: nowIso() };
    const ph = s.fromPhoto ? store.byId('photos', s.fromPhoto) : null;
    if (ph && ph.driveId) rec.driveId = ph.driveId;   // the same file in Drive: no second upload
    await store.save('documents', rec);
    if (ph) {
      // The picture leaves Photos (its Drive file now belongs to the document).
      await store.remove('photos', ph.id, { movedTo: id, driveTrashed: true });
      const owner = store.byId('vehicles', ph.vehicleId);
      if (owner && owner.coverPhotoId === ph.id) await store.save('vehicles', { ...owner, coverPhotoId: '' });
      for (const x of store.live('services').filter((y) => (y.photoIds || []).includes(ph.id))) await store.save('services', { ...x, photoIds: x.photoIds.filter((y) => y !== ph.id) });
    }
  }
  docUrlCache.forEach((u, k) => { if (k.startsWith(id + ':')) docUrlCache.delete(k); });
  sheet.doc = null; sheet.docView = id;
  renderBoard(); renderSheet();
  toast('Document saved');
}

// ------------------------------------------------------------ Samsara mileage
// The Samsara odometer report (CSV or Excel): every truck's mileage at once.

async function startSamsara() {
  const files = await pickFiles($('#fileSamsara'));
  if (!files.length) return;
  const f = files[0];
  openSheet({ kind: 'samsara', busy: true, fileName: f.name });
  try {
    const rows = /\.csv$/i.test(f.name) || /csv|text\/plain/.test(f.type) ? parseCsv(await f.text()) : await excel.readTable(f);
    sheet = { kind: 'samsara', fileName: f.name, plan: planMileageImport(store.data.vehicles, rows) };
  } catch (e) {
    sheet = { kind: 'samsara', fileName: f.name, plan: { error: e.message || String(e) } };
  }
  renderSheet();
}

function samsaraHtml() {
  const s = sheet;
  let body;
  if (s.busy) body = '<p class="muted">Reading ' + esc(s.fileName) + '…</p>';
  else if (s.plan.error) body = '<p class="error-text">' + esc(s.plan.error) + '</p><p class="small">In Samsara, open the vehicle odometer report (or the Vehicles list), export it as CSV or Excel, and pick that file here. Vehicles are matched by VIN, then by the New ID or ID # in the Samsara name, then by tag.</p>';
  else {
    const it = s.plan.items;
    const up = it.filter((x) => x.change === 'up'), lower = it.filter((x) => x.change === 'lower'), same = it.filter((x) => x.change === 'same');
    const rows = up.concat(lower);
    const diff = (x) => (x.to > x.from ? '+' : '−') + fmtMiles(Math.abs(x.to - x.from)) + ' mi';
    body = '<p>Found readings for <b>' + it.length + '</b> vehicle' + (it.length === 1 ? '' : 's') + ' in <b>' + esc(s.fileName) + '</b>.</p><ul class="bullets">' +
      '<li><b>' + up.length + '</b> with a newer, higher reading (checked)</li>' +
      (lower.length ? '<li><b>' + lower.length + '</b> lower than the app (not checked: usually a typo or a replaced gauge)</li>' : '') +
      (same.length ? '<li><b>' + same.length + '</b> already up to date</li>' : '') +
      (s.plan.unmatched.length ? '<li><b>' + s.plan.unmatched.length + '</b> row' + (s.plan.unmatched.length === 1 ? '' : 's') + ' match no vehicle (skipped)</li>' : '') + '</ul>' +
      (s.plan.km ? '<p class="muted small">The file is in kilometers; readings were converted to miles.</p>' : '') +
      (rows.length ? '<form id="samsaraForm" autocomplete="off"><div class="preview"><table><thead><tr><th></th><th>Vehicle</th><th>In the app</th><th>Samsara</th><th>Change</th></tr></thead><tbody>' +
        rows.map((x) => '<tr class="' + x.change + '"><td><input type="checkbox" name="s-' + x.vehicleId + '"' + (x.change === 'up' ? ' checked' : '') + ' aria-label="Update ' + esc(x.name) + '"></td><td><b>' + esc(x.name) + '</b></td><td>' + esc(fmtMiles(x.from) || '—') + '</td><td>' + esc(fmtMiles(x.to)) + '<small> ' + esc(fmtDate(x.date)) + '</small></td><td>' + esc(diff(x)) + '</td></tr>').join('') +
        '</tbody></table></div>' +
        (s.plan.unmatched.length ? '<details><summary>Rows with no matching vehicle (' + s.plan.unmatched.length + ')</summary><ul class="bullets small">' + s.plan.unmatched.slice(0, 60).map((n) => '<li>' + esc(n) + '</li>').join('') + '</ul></details>' : '') +
        '<div class="row-end sticky-actions"><button type="button" class="btn ghost" data-act="close">Cancel</button><button type="submit" class="btn primary">Update mileage</button></div></form>'
        : '<p class="muted">Nothing to update.</p>');
  }
  return '<div class="sheet-inner">' + head({ title: 'Import Samsara mileage', sub: s.fileName || '' }) + '<div class="sheet-body">' + body + '</div></div>';
}

async function applySamsara(form) {
  const updates = [];
  for (const x of sheet.plan.items) {
    const cb = form.elements['s-' + x.vehicleId];
    const v = store.byId('vehicles', x.vehicleId);
    if (cb && cb.checked && v) updates.push({ ...v, mileage: x.to, mileageUpdated: x.date });
  }
  if (!updates.length) { toast('No vehicles checked.', { error: true }); return; }
  await store.saveMany('vehicles', updates);
  closeSheet(); renderBoard();
  toast('Mileage updated for ' + updates.length + ' vehicle' + (updates.length === 1 ? '' : 's') + ' from Samsara');
}

// ------------------------------------------------------------ QR stickers
// Avery 5163 / 8163 (2" x 4", 10 per sheet) or the weatherproof 5523. Each
// sticker's QR code opens the vehicle in this app.

function labelCandidates() {
  const all = store.live('vehicles').filter((x) => !isArchived(x));
  const order = (x) => TYPES.findIndex((t) => t.id === x.type);
  return (sheet.loc === 'all' ? all : all.filter((x) => x.location === sheet.loc)).sort((a, b) => order(a) - order(b) || cmp(a, b));
}
function readLabelsForm() {
  const f = $('#labelsForm');
  if (f) sheet.sel = $$('input[name="lab"]', f).filter((x) => x.checked).map((x) => x.value);
}

function labelsHtml() {
  const list = labelCandidates();
  if (!sheet.sel) sheet.sel = list.map((x) => x.id);
  const n = list.filter((x) => sheet.sel.includes(x.id)).length;
  const sheets = Math.ceil((n + sheet.skip) / 10);
  return '<div class="sheet-inner">' + head({ title: 'Print QR stickers', sub: n + ' sticker' + (n === 1 ? '' : 's') + (n ? ' · ' + sheets + ' sheet' + (sheets === 1 ? '' : 's') : '') }) + '<div class="sheet-body">' +
    (sheet.back ? '<button type="button" class="btn small ghost back-btn" data-act="labels-back">‹ ' + esc(displayName(store.byId('vehicles', sheet.back) || {})) + '</button>' : '') +
    '<p class="small">Prints on <b>Avery 5163</b> or <b>8163</b> label sheets (2″ × 4″, 10 per page). For stickers on the trucks, use the weatherproof <b>Avery 5523</b> (same size). Put one on the driver\'s door jamb or the visor: scanning it with the <b>Scan</b> button (or the phone camera) opens that vehicle.</p>' +
    '<div class="seg">' + [{ id: 'all', name: 'All' }].concat(store.locations()).map((l) => '<button type="button" class="seg-btn' + (sheet.loc === l.id ? ' on' : '') + '" data-act="labels-loc" data-loc="' + esc(l.id) + '">' + esc(l.name) + '</button>').join('') + '</div>' +
    '<form id="labelsForm" onsubmit="return false"><div class="row-between"><div class="row-wrap"><button type="button" class="btn small ghost" data-act="labels-all">Select all</button><button type="button" class="btn small ghost" data-act="labels-none">Select none</button></div>' +
    '<label class="field inline"><span>Start at sticker</span><select name="labelSkip">' + Array.from({ length: 10 }, (_, i) => '<option value="' + i + '"' + (sheet.skip === i ? ' selected' : '') + '>' + (i + 1) + (i ? '' : ' (new sheet)') + '</option>').join('') + '</select></label></div>' +
    '<ul class="label-pick">' + list.map((x) => '<li><label><input type="checkbox" name="lab" value="' + x.id + '"' + (sheet.sel.includes(x.id) ? ' checked' : '') + '><b>' + esc(displayName(x)) + '</b><span>' + esc([x.year, x.makeModel].filter(Boolean).join(' ')) + '</span></label></li>').join('') + '</ul></form>' +
    '<p class="muted small">“Start at sticker” skips the stickers already used on a partly used sheet (1 = top left, 2 = top right, then down the page).</p>' +
    '<div class="row-end sticky-actions"><button type="button" class="btn ghost" data-act="close">Cancel</button><button type="button" class="btn primary" data-act="labels-print">' + icon('print') + 'Print stickers</button></div>' +
    '</div></div>';
}

// ------------------------------------------------------------ scanner
// The Scan button: a QR sticker opens its vehicle; a VIN barcode (door jamb)
// or a typed New ID works too.

function vehicleFromCode(text) {
  const raw = String(text || '').trim();
  const live = store.live('vehicles');
  try {
    const u = new URL(raw);
    const id = u.searchParams.get('v');
    if (id) return live.find((x) => x.id === id) || null;
  } catch (e) { /* not a link */ }
  let vin = normVin(raw);
  if (vin.length === 18 && vin[0] === 'I') vin = vin.slice(1);   // "I" import mark on door-jamb barcodes
  return live.find((x) => vin && normVin(x.vin) === vin) || matchPhotoToVehicle(raw, live) || null;
}

let stopScan = null;
async function openScanner() {
  const d = $('#scanDlg');
  d.innerHTML = '<div class="scan-inner"><div class="scan-top"><b>Scan a vehicle</b><button type="button" class="icon-btn light" data-scan="close" aria-label="Close">' + icon('close') + '</button></div>' +
    '<div class="scan-view"><video id="scanVideo" playsinline muted></video><div class="scan-frame"></div></div>' +
    '<p class="scan-hint" id="scanHint">Point the camera at the QR sticker or the VIN barcode on the door jamb.</p></div>';
  d.showModal();
  const close = () => { if (stopScan) stopScan(); stopScan = null; if (d.open) d.close(); };
  d.onclick = (e) => { if (e.target.closest('[data-scan="close"]')) close(); };
  d.onclose = () => { if (stopScan) stopScan(); stopScan = null; };
  try {
    stopScan = await startScanner($('#scanVideo'), (text) => {
      stopScan = null;
      close();
      const v = vehicleFromCode(text);
      if (v) { if (navigator.vibrate) navigator.vibrate(20); openVehicle(v.id); }
      else toast('No vehicle matches that code: ' + String(text).slice(0, 60), { error: true, timeout: 7000 });
    });
  } catch (e) {
    const h = $('#scanHint');
    if (h) h.textContent = (e && e.name === 'NotAllowedError') ? 'Camera access was blocked. Allow the camera for this site in the browser settings, then try again.' : (e.message || 'The camera could not start.');
  }
}

// Opened from a sticker (…/?v=<id>): show that vehicle, after the first sync
// if this device doesn't have it yet.
let pendingLink = null;
function openLinked(id) {
  const v = store.byId('vehicles', id);
  if (v && !v.deleted) { pendingLink = null; openVehicle(id); return true; }
  return false;
}

// ------------------------------------------------------------ dialog clicks

async function onSheetClick(e) {
  const b = e.target.closest('[data-act], [data-tab]');
  if (e.target === $('#sheet')) { closeSheet(); return; }   // backdrop
  if (!b) return;
  if (b.dataset.tab) { sheet.tab = b.dataset.tab; sheet.svc = null; sheet.doc = null; sheet.docView = null; renderSheet(); $('.sheet-body')?.scrollTo(0, 0); return; }
  const act = b.dataset.act;
  const v = sheet && sheet.id ? store.byId('vehicles', sheet.id) : null;
  switch (act) {
    case 'close': closeSheet(); break;
    case 'copy':
      try { await navigator.clipboard.writeText(b.dataset.text); toast('Copied'); } catch (err) { toast(b.dataset.text); }
      break;
    case 'move-to': if (v) await moveVehicle(v.id, b.dataset.loc, 'Moved from the vehicle page'); break;
    case 'edit-vehicle': sheet.mode = 'edit'; sheet.draft = { ...v }; renderSheet(); $('.sheet-body')?.scrollTo(0, 0); break;
    case 'cancel-edit':
      if (sheet.mode === 'new') closeSheet(); else { sheet.mode = 'view'; sheet.draft = null; renderSheet(); }
      break;
    case 'delete-vehicle':
      if (!(await confirmBox({ title: 'Delete ' + displayName(v) + '?', text: 'Its service records, pictures and documents go with it, on every synced device. You can restore it from Settings → Recently deleted for 30 days.', ok: 'Delete', danger: true }))) return;
      for (const s of store.servicesFor(v.id)) await store.remove('services', s.id, { deletedWith: v.id });
      for (const p of store.photosFor(v.id)) await store.remove('photos', p.id, { deletedWith: v.id });
      for (const d of store.docsFor(v.id)) await store.remove('documents', d.id, { deletedWith: v.id });
      await store.remove('vehicles', v.id);
      closeSheet(); renderBoard();
      toast(displayName(v) + ' deleted', { action: 'Undo', timeout: 8000, onAction: async () => { await store.restore('vehicles', v.id); renderBoard(); toast(displayName(v) + ' restored'); } });
      break;
    case 'new-service': sheet.svc = { date: isoDate(), category: SERVICE_CATEGORIES[0], photoIds: [] }; renderSheet(); break;
    case 'edit-service': sheet.svc = JSON.parse(JSON.stringify(store.byId('services', b.dataset.id))); renderSheet(); break;
    case 'cancel-service': sheet.svc = null; renderSheet(); break;
    case 'delete-service': {
      if (!(await confirmBox({ title: 'Delete this service record?', text: 'Its receipt pictures go with it. You can restore it from Settings → Recently deleted for 30 days.', ok: 'Delete', danger: true }))) return;
      const sid = sheet.svc.id;
      for (const pid of sheet.svc.photoIds || []) await store.remove('photos', pid, { deletedWith: sid });
      await store.remove('services', sid);
      sheet.svc = null; renderSheet(); renderBoard();
      toast('Service record deleted', { action: 'Undo', timeout: 8000, onAction: async () => { await store.restore('services', sid); renderBoard(); renderSheet(); } });
      break;
    }
    case 'receipt-camera': addReceipt(true); break;
    case 'receipt-library': addReceipt(false); break;
    case 'unreceipt': e.stopPropagation(); readServiceForm(); sheet.svc.removed = (sheet.svc.removed || []).concat(b.dataset.id); sheet.keepScroll = true; renderSheet(); break;
    case 'unpending': readServiceForm(); sheet.svc.pending = sheet.svc.pending.filter((p) => p.id !== b.dataset.id); sheet.keepScroll = true; renderSheet(); break;
    case 'photo': if (!e.target.closest('[data-act="unreceipt"]')) openLightbox(b.dataset.id); break;
    case 'photo-camera':
    case 'photo-library': {
      const files = await pickFiles(act === 'photo-camera' ? $('#fileCamera') : $('#fileLibrary'));
      if (!files.length) return;
      const added = await addPhotos(files, { vehicleId: v.id });
      renderSheet();
      if (added.length) toast(added.length === 1 ? 'Picture saved' : added.length + ' pictures saved');
      break;
    }
    case 'sign-in': startSignIn(); break;
    case 'sync-now': onSyncPill(); break;
    case 'folders-on': case 'folders-allow': case 'folders-off': case 'folders-all': case 'folders-new': case 'folders-check': case 'folders-set': folderAction(act); break;
    case 'disconnect':
      if (!(await confirmBox({ title: 'Disconnect Google Drive?', text: 'Data stays on this device and in Drive; this device just stops syncing.', ok: 'Disconnect' }))) return;
      await drive.disconnect(); renderSyncPill(); renderSheet();
      break;
    case 'save-client': {
      const val = $('#clientIdInput').value.trim();
      LS.set('clientId', val);
      toast(val ? 'Client ID saved' : 'Client ID cleared');
      renderSheet();
      break;
    }
    case 'add-loc': {
      const name = $('#newLoc').value.trim();
      if (!name) return;
      const locs = store.locations();
      if (locs.some((l) => l.name.toLowerCase() === name.toLowerCase())) { toast('That location already exists', { error: true }); return; }
      let id = slug(name); while (locs.some((l) => l.id === id)) id += '-2';
      await store.saveMeta({ ...store.data.meta, locations: locs.concat({ id, name }) });
      renderBoard(); renderSheet();
      break;
    }
    case 'remove-loc':
      await store.saveMeta({ ...store.data.meta, locations: store.locations().filter((l) => l.id !== b.dataset.loc) });
      renderBoard(); renderSheet();
      break;
    case 'import': startImport(); break;
    case 'photos-zip': startPhotoImport('zip'); break;
    case 'photos-folder': startPhotoImport('folder'); break;
    case 'do-photos': doPhotoImport(!!($('#phCover') || {}).checked); break;
    case 'open-vehicle': openVehicle(b.dataset.id, 'details', sheet.kind); break;
    case 'back': openSheet({ kind: sheet.back }); break;
    case 'labels-back': openVehicle(sheet.back); break;
    case 'dq-ignore': case 'dq-reset': {
      const x = store.byId('vehicles', b.dataset.id);
      if (!x) return;
      const dqIgnore = act === 'dq-reset' ? [] : [...new Set((x.dqIgnore || []).concat(b.dataset.code))];
      await store.save('vehicles', { ...x, dqIgnore });
      renderBoard(); sheet.keepScroll = true; renderSheet();
      toast(act === 'dq-reset' ? 'Checking ' + displayName(x) + ' again' : 'Marked OK as is');
      break;
    }
    case 'trash': openSheet({ kind: 'trash' }); break;
    case 'restore': {
      const n = await store.restore(b.dataset.c, b.dataset.id);
      renderBoard(); sheet.keepScroll = true; renderSheet();
      toast('Restored' + (n > 1 ? ' with ' + (n - 1) + ' related item' + (n === 2 ? '' : 's') : ''));
      break;
    }
    case 'samsara': startSamsara(); break;
    case 'labels': openSheet({ kind: 'labels', loc: 'all', sel: null, skip: 0 }); break;
    case 'label-one': openSheet({ kind: 'labels', loc: 'all', sel: [v.id], skip: 0, back: v.id }); break;
    case 'labels-loc': readLabelsForm(); sheet.loc = b.dataset.loc; sheet.sel = null; renderSheet(); break;
    case 'labels-all': case 'labels-none': readLabelsForm(); sheet.sel = act === 'labels-all' ? labelCandidates().map((x) => x.id) : []; sheet.keepScroll = true; renderSheet(); break;
    case 'labels-print': {
      readLabelsForm();
      const list = labelCandidates().filter((x) => sheet.sel.includes(x.id));
      if (!list.length) { toast('Pick at least one vehicle.', { error: true }); return; }
      b.disabled = true;
      try { await printLabels(list, { skip: sheet.skip }); } catch (err) { toast(err.message || String(err), { error: true }); }
      b.disabled = false;
      break;
    }
    case 'print-vehicle': {
      const cover = coverPhoto(v);
      const coverUrl = cover ? await photoUrl(cover, 'full').catch(() => null) : null;
      try { await printVehicle(v, { coverUrl, artUrl: VEHICLE_PICTURES[v.type] || '' }); } catch (err) { toast(err.message || String(err), { error: true }); }
      break;
    }
    case 'doc-camera': addDoc(true); break;
    case 'doc-file': addDoc(false); break;
    case 'doc-open': sheet.docView = b.dataset.id; renderSheet(); $('.sheet-body')?.scrollTo(0, 0); break;
    case 'doc-back': sheet.docView = null; sheet.doc = null; renderSheet(); break;
    case 'doc-edit': { const x = store.byId('documents', b.dataset.id); sheet.doc = { ...x }; renderSheet(); break; }
    case 'doc-cancel': sheet.doc = null; renderSheet(); break;
    case 'doc-toggle': {
      const x = store.byId('documents', b.dataset.id);
      await store.save('documents', { ...x, status: x.status === 'Closed' ? 'Open' : 'Closed' });
      renderBoard(); renderSheet(); toast(x.status === 'Closed' ? 'Recall reopened' : 'Recall marked closed');
      break;
    }
    case 'doc-view-file': case 'doc-download': {
      const x = store.byId('documents', b.dataset.id);
      const bl = await docBlob(x).catch(() => null);
      if (!bl || !bl.full) { toast('This document isn\'t on this device yet. Sign in to sync first.', { error: true }); return; }
      if (act === 'doc-download') downloadFile(bl.full, sync.docFileName(x));
      else openDocViewer(x, bl.full);
      break;
    }
    case 'doc-delete': {
      const id = b.dataset.id || (sheet.doc && sheet.doc.id);
      if (!(await confirmBox({ title: 'Delete this document?', text: 'You can restore it from Settings → Recently deleted for 30 days.', ok: 'Delete', danger: true }))) return;
      await store.remove('documents', id);
      sheet.doc = null; sheet.docView = null; renderBoard(); renderSheet();
      toast('Document deleted', { action: 'Undo', timeout: 8000, onAction: async () => { await store.restore('documents', id); renderBoard(); renderSheet(); } });
      break;
    }
    case 'mileage-loc': sheet.loc = b.dataset.loc; renderSheet(); break;
    case 'unarchive':
      await store.save('vehicles', { ...v, status: 'Active', soldDate: '' });
      renderBoard(); renderSheet(); toast(displayName(v) + ' is back on the board at ' + store.locationName(v.location));
      break;
    case 'do-import': doImport(); break;
    case 'export': openSheet({ kind: 'export' }); break;
    case 'export-download': runExport('download'); break;
    case 'export-drive': runExport('drive'); break;
    case 'export-share': runExport('share'); break;
    case 'backup': downloadFile(new Blob([JSON.stringify(store.snapshot(), null, 1)], { type: 'application/json' }), 'ABS Fleet backup ' + isoDate() + '.json'); break;
    case 'install':
      if (deferredInstall) { deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; renderSheet(); }
      break;
  }
}

function onSheetChange(e) {
  if (e.target.id === 'autoSignIn') LS.set('autoSignIn', e.target.checked);
  if (e.target.dataset.locName) {
    const name = e.target.value.trim();
    if (!name) { renderSheet(); return; }
    store.saveMeta({ ...store.data.meta, locations: store.locations().map((l) => (l.id === e.target.dataset.locName ? { ...l, name } : l)) }).then(renderBoard);
  }
  if (e.target.name === 'category') { const h = $('#dotHint'); if (h) h.hidden = e.target.value !== 'DOT Inspection'; }
  if (e.target.name === 'labelSkip') sheet.skip = Number(e.target.value) || 0;
  if (e.target.name === 'docType') { const f = $('#docStatusField'); if (f) f.hidden = e.target.value !== 'Recall'; }
}

// ------------------------------------------------------------ start-up

async function main() {
  const back = drive.handleRedirect();
  await store.load();
  await sync.init();
  store.setActor(() => drive.getAuth().email || '');
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  $('#q').addEventListener('input', (e) => { filter.q = e.target.value; renderBoard(); });
  $('#typeChips').addEventListener('click', (e) => { const c = e.target.closest('[data-type]'); if (c) { filter.type = c.dataset.type; renderBoard(); } });
  $('#toggleChips').addEventListener('click', (e) => {
    const o = e.target.closest('[data-open]');
    if (o) { openSheet({ kind: o.dataset.open }); return; }
    const c = e.target.closest('[data-toggle]'); if (c) { filter[c.dataset.toggle] = !filter[c.dataset.toggle]; renderBoard(); }
  });
  $('#addBtn').addEventListener('click', () => newVehicle());
  $('#emptyAdd').addEventListener('click', () => newVehicle());
  $('#emptyImport').addEventListener('click', () => startImport());
  $('#exportBtn').addEventListener('click', () => openSheet({ kind: 'export' }));
  $('#settingsBtn').addEventListener('click', () => openSheet({ kind: 'settings' }));
  $('#syncPill').addEventListener('click', onSyncPill);
  $('#scanBtn').addEventListener('click', openScanner);
  $('#dash').addEventListener('click', (e) => { const t = e.target.closest('[data-dash]'); if (t) { filter[t.dataset.dash] = !filter[t.dataset.dash]; renderBoard(); } });
  $('#viewToggle').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) { LS.set('view', b.dataset.view); renderBoard(); } });
  const dlg = $('#sheet');
  dlg.addEventListener('click', onSheetClick);
  dlg.addEventListener('change', onSheetChange);
  dlg.addEventListener('submit', (e) => {
    if (e.target.id === 'svcForm') { e.preventDefault(); saveService(); }
    if (e.target.id === 'mileageForm') { e.preventDefault(); saveMileage(e.target); }
    if (e.target.id === 'docForm') { e.preventDefault(); saveDoc(); }
    if (e.target.id === 'samsaraForm') { e.preventDefault(); applySamsara(e.target); }
  });
  dlg.addEventListener('close', () => { sheet = null; });
  setupDrag();

  inbox.onChange((w, result) => onPickup(result));
  sync.onStatus(() => {
    renderSyncPill();
    if (sync.status.state === 'done' && pendingLink) { renderBoard(); if (openLinked(pendingLink)) return; }
    if (sync.status.state === 'done') { renderBoard(); if (sheet && sheet.kind === 'vehicle' && sheet.mode === 'view' && !sheet.svc) { sheet.keepScroll = true; renderSheet(); } }
  });
  window.addEventListener('online', () => { renderSyncPill(); sync.schedule(500); });
  window.addEventListener('offline', renderSyncPill);
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; if (sheet && sheet.kind === 'settings') renderSheet(); });
  setInterval(renderSyncPill, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && drive.tokenValid()) sync.schedule(300); });

  renderBoard();
  renderSyncPill();
  const splash = $('#splash');
  if (splash) { splash.classList.add('gone'); setTimeout(() => splash.remove(), 450); }

  const linked = new URLSearchParams(location.search).get('v');
  if (linked) {
    history.replaceState(null, '', location.pathname + location.hash);
    if (!openLinked(linked)) {
      pendingLink = linked;
      toast(drive.isConnected() ? 'Getting that vehicle from Google Drive…' : 'That vehicle isn\'t on this device. Connect Google Drive in Settings to sync.', { timeout: 6000 });
    }
  }

  if (back && back.ok) {
    toast('Connected to Google Drive');
    sync.syncNow({ force: true }).catch(() => {});
    if (inbox.isOn()) openSheet({ kind: 'settings' });
  } else if (back && back.error && !back.silent) {
    toast('Google sign-in: ' + back.error, { error: true, timeout: 8000 });
  } else if (drive.isConnected()) {
    if (drive.tokenValid()) sync.syncNow().catch(() => {});
    else if (!back && LS.get('autoSignIn', true) && navigator.onLine && clientId() && !sessionStorage.getItem('absFleet.silentTried')) {
      sessionStorage.setItem('absFleet.silentTried', '1');
      setTimeout(() => startSignIn(true), 400);
    }
  }

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // When a new version takes over, reload once so its screens show right away.
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading || (sheet && (sheet.stage === 'working' || sheet.mode === 'edit' || sheet.mode === 'new' || sheet.svc || sheet.doc))) return;
      reloading = true;
      location.reload();
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then((reg) => { document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); }); })
      .catch(() => {});
  }
}

main().catch((e) => {
  console.error(e);
  document.getElementById('splash')?.remove();
  document.body.insertAdjacentHTML('afterbegin', '<div class="fatal">ABS Fleet could not start: ' + esc(e.message || e) + '</div>');
});
