// Vehicle folders in Google Drive: files people drop into a vehicle's folder
// (e.g. Fleet / Hot Springs / T091234) are added to that vehicle on the next
// sync. Pictures go to Photos. PDFs, and pictures named like paperwork
// ("invoice", "registration"...), go to Documents: Google Drive reads their
// text, and the type, title, date, totals and odometer are filled in from it.
// A higher odometer reading updates the vehicle's mileage, and a paid invoice
// also adds a service record. The original files in Drive are never changed.
//
// The setting lives on each device (localStorage): the folder, what was
// already looked at, and a short log of what was added.
import * as drive from './drive.js';
import * as store from './store.js';
import { processImport, processDocPicture } from './images.js';
import {
  uid, nowIso, isoDate, fmtMiles, fmtMoney, displayName, vehicleForFolderPath, docLikeName, readDocInfo, mileageFromDoc, serviceFromDoc
} from './model.js';

const KEY = 'absFleet.watch';
const FOLDER = 'application/vnd.google-apps.folder';
const PER_RUN = 15;                 // files added per sync; the rest on the next one
const EVERY = 3 * 60000;            // look for new files at most every 3 minutes
const FULL_EVERY = 24 * 3600000;    // and walk every folder once a day (moved files)
const LOG_MAX = 40;

const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const notify = (result) => { for (const fn of listeners) fn(get(), result); };

export function get() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
}
function put(w) {
  try { localStorage.setItem(KEY, JSON.stringify(w)); } catch (e) { /* storage full or blocked */ }
}
const update = (fn) => { const w = get(); fn(w); put(w); notify(); return w; };

export const isOn = () => !!get().on;
export const turnOn = () => update((w) => { w.on = true; w.error = ''; });
export const turnOff = () => update((w) => { w.on = false; });
export const requestFull = () => update((w) => { w.pendingFull = true; });
export function setFolder(id, name) {
  update((w) => { w.folderId = id; w.folderName = name; w.needsFolder = false; w.stage = ''; w.preview = null; w.folders = {}; w.lastFull = ''; w.lastScan = ''; w.skip = {}; w.error = ''; });
}
// The first look at a folder only counts what is there. "all" adds those
// files; "new" leaves them and only picks up files added from now on.
export function acceptPreview(how) {
  update((w) => {
    if (how === 'new') { w.skip = w.skip || {}; for (const id of (w.preview && w.preview.ids) || []) w.skip[id] = 1; }
    else w.pendingFull = true;
    w.stage = 'ready'; w.preview = null;
  });
}

const baseName = (p) => String(p || '').split('/').pop().toLowerCase();
const wanted = (f) => f.mimeType !== FOLDER && !/^\./.test(f.name) && (f.mimeType === 'application/pdf' || /^image\//.test(f.mimeType || ''));
const isDocFile = (f) => f.mimeType === 'application/pdf' || docLikeName(f.name);

function takenAt(f) {
  const t = f.imageMediaMetadata && f.imageMediaMetadata.time;
  const m = t && /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2})/.exec(t);
  if (m) { const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]); if (!isNaN(d)) return d.toISOString(); }
  return f.modifiedTime || f.createdTime || nowIso();
}

// Every file under the watched folder, with its path below it.
async function walk(w) {
  const folders = { [w.folderId]: { n: w.folderName || '', p: '' } };
  const out = [];
  const queue = [{ id: w.folderId, path: '' }];
  let n = 0;
  while (queue.length && n++ < 500) {
    const { id, path } = queue.shift();
    for (const f of await drive.listChildren(id)) {
      if (f.mimeType === FOLDER) { folders[f.id] = { n: f.name, p: id }; queue.push({ id: f.id, path: path + f.name + '/' }); }
      else out.push({ ...f, path: path + f.name });
    }
  }
  w.folders = folders;
  return out;
}

// The path of a folder below the watched folder, or null when it is outside.
async function pathOf(w, folderId) {
  const parts = [], seen = [];
  let id = folderId;
  for (let depth = 0; id && depth < 15; depth++) {
    if (id === w.folderId) return parts.reverse().map((x) => x + '/').join('');
    let e = w.folders[id];
    if (!e) {
      const m = await drive.getMeta(id);
      e = { n: m.name, p: (m.parents || [])[0] || '' };
      w.folders[id] = e;
    }
    if (e.out) break;
    seen.push(id);
    parts.push(e.n);
    id = e.p;
  }
  for (const s of seen) w.folders[s] = { ...w.folders[s], out: true };
  return null;
}

// PDFs and pictures created since the last look, kept if under the folder.
async function recent(w) {
  const since = new Date(Date.parse(w.lastScan) - 10 * 60000).toISOString();
  const out = [];
  for (const f of await drive.listCreatedSince(since)) {
    let path = null;
    try { path = await pathOf(w, (f.parents || [])[0]); } catch (e) {
      if (e instanceof drive.AuthError) throw e;   // a folder we may not see: not ours
    }
    if (path !== null) out.push({ ...f, path: path + f.name });
  }
  return out;
}

// Files already in the app (also deleted ones, so a deleted picture does not
// come back), by Drive file and by vehicle + file name (pictures imported
// earlier from a ZIP of the same folders).
function known() {
  const ids = new Set(), names = new Set();
  for (const c of ['photos', 'documents']) {
    for (const r of store.data[c]) {
      if (r.sourceDriveId) ids.add(r.sourceDriveId);
      if (r.source) names.add(r.vehicleId + '|' + baseName(r.source));
    }
  }
  return { ids, names };
}

async function addFile(f, v, rootFolderId) {
  const blob = await drive.downloadBlob(f.id);
  if (!isDocFile(f)) {
    const b = await processImport(blob);
    const id = uid();
    await store.putBlob(id, b);
    await store.save('photos', { id, vehicleId: v.id, kind: 'vehicle', caption: '', takenAt: takenAt(f), source: f.path, sourceDriveId: f.id }, { quiet: true });
    return { kind: 'photo', text: 'Picture ' + f.name, changes: [] };
  }
  const isPdf = f.mimeType === 'application/pdf';
  if (isPdf && blob.size > 20e6) throw new Error('PDF over 20 MB');
  let text = '';
  try { text = (await drive.extractText(f.id, rootFolderId)) || ''; } catch (e) { if (e instanceof drive.AuthError) throw e; }
  const info = readDocInfo(text, f.name);
  const id = uid();
  let full = blob, thumb = null, mimeType = 'application/pdf', fileName = f.name;
  if (isPdf) { if (!/\.pdf$/i.test(fileName)) fileName += '.pdf'; }
  else { const b = await processDocPicture(blob); full = b.full; thumb = b.thumb; mimeType = 'image/jpeg'; fileName = f.name.replace(/\.[^.]+$/, '') + '.jpg'; }
  await store.putBlob(id, { full, thumb });
  await store.save('documents', {
    id, vehicleId: v.id, docType: info.docType, title: info.title, status: info.docType === 'Recall' ? 'Open' : '',
    issued: info.date || isoDate(new Date(f.createdTime || Date.now())), expires: '',
    notes: [info.notes, 'Added from Google Drive: ' + f.path].filter(Boolean).join('\n'),
    fileName, mimeType, size: full.size, createdAt: nowIso(), source: f.path, sourceDriveId: f.id
  }, { quiet: true });
  const changes = [];
  const cur = store.byId('vehicles', v.id);
  const mi = mileageFromDoc(cur, info);
  if (mi) {
    changes.push('mileage ' + (cur.mileage ? fmtMiles(cur.mileage) + ' → ' : '') + fmtMiles(mi.mileage));
    await store.save('vehicles', { ...cur, ...mi }, { quiet: true });
  }
  const svc = serviceFromDoc(cur, info, id);
  if (svc) { await store.save('services', { id: uid(), ...svc }, { quiet: true }); changes.push('service record added'); }
  return { kind: 'doc', text: info.docType + ': ' + info.title + (info.total !== null ? ' (' + fmtMoney(info.total) + ')' : ''), changes };
}

// One look at the folder. Returns null (nothing to do), { preview } on the
// first look, or { added: [log entries], more }.
export async function scan({ force = false, full = false } = {}) {
  let w = get();
  if (!w.on || !drive.canReadFolders() || !navigator.onLine) return null;
  if (!force && !w.more && w.lastScan && Date.now() - Date.parse(w.lastScan) < EVERY) return null;
  w.folders = w.folders || {}; w.failed = w.failed || {}; w.skip = w.skip || {}; w.log = w.log || [];
  try {
    if (!w.folderId) {
      const found = (await drive.foldersNamed('Fleet')).filter((f) => !f.trashed);
      if (found.length !== 1) { w.needsFolder = true; put(w); notify(); return null; }
      w.folderId = found[0].id; w.folderName = found[0].name; w.needsFolder = false;
    }
    const started = nowIso();
    const doFull = full || w.pendingFull || w.stage !== 'ready' || !w.lastFull || Date.now() - Date.parse(w.lastFull) > FULL_EVERY;
    const files = doFull ? await walk(w) : await recent(w);
    const vehicles = store.live('vehicles');
    const k = known();
    const todo = [];
    for (const f of files) {
      if (!wanted(f) || k.ids.has(f.id) || w.failed[f.id] || w.skip[f.id]) continue;
      const v = vehicleForFolderPath(f.path, vehicles);
      if (!v || k.names.has(v.id + '|' + baseName(f.path))) continue;
      todo.push({ f, v });
    }
    w.lastScan = started; w.error = '';
    if (w.stage !== 'ready') {
      w.preview = {
        at: started, docs: todo.filter((x) => isDocFile(x.f)).length, photos: todo.filter((x) => !isDocFile(x.f)).length,
        vehicles: new Set(todo.map((x) => x.v.id)).size, ids: todo.map((x) => x.f.id)
      };
      w.lastFull = started;
      if (!todo.length) { w.stage = 'ready'; w.preview = null; }
      put(w); notify();
      return w.preview ? { preview: w.preview } : null;
    }
    todo.sort((a, b) => String(a.f.createdTime).localeCompare(String(b.f.createdTime)));
    const added = [];
    for (const { f, v } of todo.slice(0, PER_RUN)) {
      const entry = { at: nowIso(), vehicleId: v.id, unit: displayName(v), path: f.path, driveId: f.id };
      try {
        Object.assign(entry, await addFile(f, v, (drive.cachedFolders() || {}).root));
      } catch (e) {
        if (e instanceof drive.AuthError) throw e;
        const msg = /heic|heif/i.test(f.name) || /picture/i.test(e.message || '') ? 'this device cannot read the picture (save it as JPEG)' : (e.message || String(e));
        w.failed[f.id] = msg;
        Object.assign(entry, { kind: 'error', text: f.name + ': ' + msg, changes: [] });
      }
      added.push(entry);
    }
    w.more = todo.length > PER_RUN;
    w.pendingFull = doFull && w.more;
    if (doFull && !w.more) w.lastFull = started;
    w.log = added.concat(w.log).slice(0, LOG_MAX);
    put(w);
    const result = { added, more: w.more };
    notify(result);
    return result;
  } catch (e) {
    if (e instanceof drive.AuthError) throw e;
    w = { ...get(), error: e.status === 403 ? 'Google did not allow reading the folder. Tap "Allow access" and sign in again.' : (e.message || String(e)) };
    put(w); notify();
    return null;
  }
}
