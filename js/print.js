// Printing: QR code stickers (Avery 5163 / 8163 / weatherproof 5523 sheets,
// 2" x 4", 10 per US Letter page) and a one-page vehicle record for the shop
// or the insurance company. Both fill #printArea and open the print dialog;
// the screen is hidden while printing (css/app.css @media print).
import * as store from './store.js';
import { FIELDS, typeById, displayName, fmtDate, fmtMonth, fmtMiles, fmtMoney, vehicleAlerts, isoDate } from './model.js';
import { qrSvg, vehicleLink } from './qr.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FIELD = Object.fromEntries(FIELDS.map((f) => [f.key, f]));

function fmt(key, v) {
  const f = FIELD[key], x = v[key];
  if (x === undefined || x === null || x === '') return '';
  switch (f.kind) {
    case 'type': return typeById(x).label;
    case 'location': return store.locationName(x);
    case 'date': return fmtDate(x);
    case 'month': return fmtMonth(x);
    case 'miles': return fmtMiles(x);
    default: return String(x);
  }
}

async function printNow(html, pageCss, kind) {
  const area = document.getElementById('printArea');
  area.innerHTML = html;
  area.dataset.kind = kind;
  let style = document.getElementById('printPageStyle');
  if (!style) { style = document.createElement('style'); style.id = 'printPageStyle'; document.head.appendChild(style); }
  style.textContent = '@media print { @page { ' + pageCss + ' } }';
  // Pictures must finish loading before the print dialog takes its snapshot.
  await Promise.all([...area.querySelectorAll('img')].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))));
  const clear = () => { window.removeEventListener('afterprint', clear); setTimeout(() => { area.innerHTML = ''; }, 300); };
  window.addEventListener('afterprint', clear);
  window.print();
}

// ---------------------------------------------------------------- stickers

export async function printLabels(vehicles, { skip = 0 } = {}) {
  const cells = [];
  for (let i = 0; i < skip; i++) cells.push('<div class="label empty"></div>');
  for (const v of vehicles) {
    const vin = String(v.vin || '');
    cells.push('<div class="label"><div class="label-qr">' + (await qrSvg(vehicleLink(v), { label: 'Open ' + displayName(v) })) + '</div>' +
      '<div class="label-text"><div class="label-brand">ABS FLEET</div>' +
      '<div class="label-id">' + esc(displayName(v)) + '</div>' +
      '<div class="label-sub">' + esc([v.year, v.makeModel].filter(Boolean).join(' ')) + '</div>' +
      '<div class="label-meta">' + esc([vin ? 'VIN …' + vin.slice(-6) : '', v.tag ? 'Tag ' + v.tag : ''].filter(Boolean).join(' · ')) + '</div>' +
      '<div class="label-foot">Scan for records · Arkansas Beverage Sales</div></div></div>');
  }
  const pages = [];
  for (let i = 0; i < cells.length; i += 10) pages.push('<div class="labels-page">' + cells.slice(i, i + 10).join('') + '</div>');
  await printNow(pages.join(''), 'size: letter portrait; margin: 0;', 'labels');
}

// ---------------------------------------------------------- vehicle record

export async function printVehicle(v, { coverUrl = '', artUrl = '' } = {}) {
  const t = typeById(v.type);
  const docs = store.docsFor(v.id);
  const alerts = vehicleAlerts(v, new Date(), docs);
  const svcs = store.servicesFor(v.id);
  const total = svcs.reduce((s, x) => s + (Number(x.cost) || 0), 0);
  const row = (k) => { const val = fmt(k, v); return '<tr><th>' + esc(FIELD[k].label) + '</th><td' + (k === 'vin' ? ' class="mono"' : '') + '>' + (val ? esc(val) : '<span class="pr-muted">—</span>') + '</td></tr>'; };
  const groups = [
    ['Vehicle', ['type', 'unitId', 'oldId', 'year', 'makeModel', 'vin', 'tag', 'regExp']],
    ['Assignment', ['location', 'status', 'driver', 'decal', 'decalCompleted', 'samsara']],
    ['Mileage & service', ['mileage', 'mileageUpdated', 'inspectionDue', 'nextServiceDate', 'nextServiceMiles']]
  ];
  const html = '<div class="pr-sheet">' +
    '<header class="pr-head"><img src="icons/icon.svg" alt=""><div><b>ABS Fleet</b> · Arkansas Beverage Sales<small>Vehicle record</small></div><span>Printed ' + esc(fmtDate(isoDate())) + '</span></header>' +
    '<section class="pr-title"><div class="pr-pic">' + (coverUrl ? '<img src="' + coverUrl + '" alt="">' : artUrl ? '<img class="art" src="' + artUrl + '" alt="">' : '') + '</div>' +
    '<div class="pr-name"><h1>' + esc(displayName(v)) + '</h1><p>' + esc([v.year, v.makeModel].filter(Boolean).join(' ') || t.label) + '</p>' +
    '<p class="pr-tags">' + esc([store.locationName(v.location), v.status || 'Active', v.driver].filter(Boolean).join(' · ')) + '</p></div>' +
    '<div class="pr-qr">' + (await qrSvg(vehicleLink(v))) + '<small>Scan to open in ABS Fleet</small></div></section>' +
    (alerts.length ? '<section class="pr-alerts"><b>Reminders:</b> ' + alerts.map((a) => esc(a.text)).join(' · ') + '</section>' : '') +
    '<section class="pr-cols">' + groups.map(([title, keys]) => '<div><h2>' + esc(title) + '</h2><table class="pr-dl">' + keys.map(row).join('') + '</table></div>').join('') + '</section>' +
    (v.notes ? '<section><h2>Notes</h2><p class="pr-notes">' + esc(v.notes) + '</p></section>' : '') +
    (docs.length ? '<section><h2>Documents (' + docs.length + ')</h2><table class="pr-table"><thead><tr><th>Type</th><th>Title</th><th>Status</th><th>Issued</th><th>Expires</th></tr></thead><tbody>' +
      docs.slice(0, 8).map((d) => '<tr><td>' + esc(d.docType) + '</td><td>' + esc(d.title) + '</td><td>' + esc(d.docType === 'Recall' ? d.status || 'Open' : '') + '</td><td>' + esc(fmtDate(d.issued)) + '</td><td>' + esc(fmtDate(d.expires)) + '</td></tr>').join('') +
      '</tbody></table>' + (docs.length > 8 ? '<p class="pr-muted">+ ' + (docs.length - 8) + ' more in the app</p>' : '') + '</section>' : '') +
    '<section><h2>Service history' + (svcs.length ? ' · ' + svcs.length + ' record' + (svcs.length === 1 ? '' : 's') + (total ? ' · ' + esc(fmtMoney(total)) + ' total' : '') : '') + '</h2>' +
    (svcs.length ? '<table class="pr-table"><thead><tr><th>Date</th><th>Category</th><th>Vendor</th><th>Mileage</th><th>What was done</th><th class="num">Cost</th></tr></thead><tbody>' +
      svcs.slice(0, 12).map((s) => '<tr><td>' + esc(fmtDate(s.date)) + '</td><td>' + esc(s.category) + '</td><td>' + esc(s.vendor) + '</td><td>' + esc(fmtMiles(s.mileage)) + '</td><td>' + esc((s.description || '').slice(0, 80)) + '</td><td class="num">' + esc(fmtMoney(s.cost)) + '</td></tr>').join('') +
      '</tbody></table>' + (svcs.length > 12 ? '<p class="pr-muted">Latest 12 shown; ' + (svcs.length - 12) + ' older records are in the app.</p>' : '')
      : '<p class="pr-muted">No service records yet.</p>') + '</section>' +
    '</div>';
  await printNow(html, 'size: letter portrait; margin: 0.45in;', 'sheet');
}
