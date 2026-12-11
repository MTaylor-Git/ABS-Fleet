// Two-way sync with Google Drive (My Drive / ABS Fleet):
//   fleet-data.json   every vehicle, service record, move and photo record
//   Photos/           one JPEG per photo (vehicle pictures and receipts)
//   Documents/        recall letters, registrations, titles... (PDF or picture)
//   Exports/          Excel workbooks saved from the Export button
// Each sync: download fleet-data.json, merge it with this device's copy (newest
// change of each record wins), save the result here and upload it if anything
// changed; then pick up files dropped into the vehicle folders (js/inbox.js),
// upload new photos and documents and trash deleted ones.
import * as drive from './drive.js';
import * as store from './store.js';
import * as inbox from './inbox.js';
import { mergeData, signature, isoDate } from './model.js';

let running = null;
let timer = null;
const listeners = new Set();
export const status = { state: 'idle', error: '', lastSync: null, progress: '' };
export const onStatus = (fn) => listeners.add(fn);
function set(state, error = '') {
  status.state = state; status.error = error;
  for (const fn of listeners) fn(status);
}

export async function init() {
  status.lastSync = (await store.getSetting('lastSync')) || null;
  store.setSyncHook(() => schedule());
}

export function schedule(ms = 4000) {
  if (!drive.isConnected()) return;
  clearTimeout(timer);
  timer = setTimeout(() => { if (drive.tokenValid() && navigator.onLine) syncNow().catch(() => {}); else set('idle'); }, ms);
  if (!drive.tokenValid()) set('idle');
}

function safeName(s) {
  return String(s || '').replace(/[\\/:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}

export function photoFileName(p) {
  const v = store.byId('vehicles', p.vehicleId) || {};
  const svc = p.serviceId ? store.byId('services', p.serviceId) : null;
  const parts = [v.unitId || v.makeModel || 'Vehicle', p.kind === 'receipt' ? 'Receipt' : 'Photo', (p.takenAt || '').slice(0, 10)];
  if (svc && svc.category) parts.push(svc.category);
  if (p.caption) parts.push(p.caption);
  return safeName(parts.filter(Boolean).join(' - ')) + ' - ' + p.id.slice(0, 6) + '.jpg';
}

export function docFileName(d) {
  const v = store.byId('vehicles', d.vehicleId) || {};
  const ext = (/\.([a-z0-9]{2,5})$/i.exec(d.fileName || '') || [])[1] || (d.mimeType === 'application/pdf' ? 'pdf' : 'jpg');
  const parts = [v.unitId || v.makeModel || 'Vehicle', d.docType || 'Document', d.title, (d.issued || d.createdAt || '').slice(0, 10)];
  return safeName(parts.filter(Boolean).join(' - ')) + ' - ' + d.id.slice(0, 6) + '.' + ext.toLowerCase();
}

// Photos go up in small batches, and fleet-data.json is saved before the first
// batch and after each one, so other devices see the records (and every photo
// uploaded so far) even if a long upload is cut short. The next sync resumes.
const BATCH = 8;

async function pushData(folders) {
  const file = await drive.findByRole('data');
  let remote = null;
  if (file) {
    const txt = await drive.downloadText(file.id);
    try { remote = JSON.parse(txt); } catch (e) { throw new Error('fleet-data.json in Drive is not readable; it was not overwritten.'); }
  }
  const merged = mergeData(store.snapshot(), remote);
  await store.applyMerged(merged);
  if (!remote || signature(merged) !== signature(remote)) {
    const blob = new Blob([JSON.stringify(merged)], { type: 'application/json' });
    if (file) await drive.updateFileContent(file.id, blob, 'application/json');
    else await drive.uploadFile({ name: 'fleet-data.json', mimeType: 'application/json', blob, parentId: folders.root, role: 'data' });
  }
}

// force: also look in the vehicle folders now (not only every 3 minutes).
export function syncNow({ force = false } = {}) {
  if (running) return running;
  running = (async () => {
    if (!navigator.onLine) { set('offline'); return; }
    if (!drive.tokenValid()) throw new drive.AuthError();
    status.progress = '';
    set('syncing');
    const folders = await drive.ensureFolders();
    if (!drive.getAuth().email) await drive.aboutUser().catch(() => {});

    // 1. Records first.
    await pushData(folders);

    // 1b. Files dropped into the vehicle folders in Drive (when turned on).
    let more = false;
    if (inbox.isOn()) {
      status.progress = 'Checking vehicle folders';
      set('syncing');
      const r = await inbox.scan({ force });
      if (r && r.added && r.added.length) await pushData(folders);
      more = !!(r && r.more);
      status.progress = '';
    }

    // 2. Pictures and documents restored from "Recently deleted": out of
    // Drive's trash (or uploaded again if Drive already emptied it).
    let restored = 0;
    for (const c of ['photos', 'documents']) {
      for (const r of store.data[c].filter((x) => !x.deleted && x.driveRestore)) {
        const next = { ...r, driveRestore: false };
        if (r.driveId) {
          try { await drive.untrashFile(r.driveId); } catch (e) {
            if (e instanceof drive.AuthError) throw e;
            if (e.status === 404) next.driveId = '';
            else continue;
          }
        }
        await store.save(c, next, { quiet: true });
        restored++;
      }
    }
    if (restored) await pushData(folders);

    // 3. New pictures and documents up, in batches, saving the records after each batch.
    const pending = [];
    for (const c of ['photos', 'documents']) for (const r of store.data[c]) if (!r.deleted && !r.driveId) pending.push([c, r.id]);
    let sent = 0, failed = 0, lastError = '';
    for (let i = 0; i < pending.length; i++) {
      const [c, id] = pending[i];
      const r = store.byId(c, id);
      if (r && !r.deleted && !r.driveId) {
        const b = await store.getBlob(r.id);
        if (b && b.full) {
          try {
            const f = c === 'photos'
              ? await drive.uploadFile({ name: photoFileName(r), mimeType: 'image/jpeg', blob: b.full, parentId: folders.photos, role: 'photo', props: { photoId: r.id } })
              : await drive.uploadFile({ name: docFileName(r), mimeType: r.mimeType || b.full.type || 'application/octet-stream', blob: b.full, parentId: folders.documents, role: 'document', props: { documentId: r.id } });
            await store.save(c, { ...store.byId(c, r.id), driveId: f.id }, { quiet: true });
            sent++;
          } catch (e) {
            if (e instanceof drive.AuthError) { if (sent) await pushData(folders).catch(() => {}); throw e; }
            failed++; lastError = e.message || String(e);
          }
        }
      }
      status.progress = 'Uploading files ' + (i + 1) + ' of ' + pending.length;
      set('syncing');
      if (sent && ((i + 1) % BATCH === 0 || i === pending.length - 1)) {
        if (!drive.tokenValid()) throw new drive.AuthError();
        await pushData(folders);
      }
    }

    // 4. Deleted pictures and documents to Drive's trash.
    let trashed = 0;
    for (const c of ['photos', 'documents']) {
      for (const r of store.data[c].slice()) {
        if (!r.deleted || !r.driveId || r.driveTrashed) continue;
        try { await drive.trashFile(r.driveId); } catch (e) { if (e instanceof drive.AuthError) throw e; if (e.status !== 404) continue; }
        await store.save(c, { ...r, driveTrashed: true }, { quiet: true });
        trashed++;
      }
    }
    if (trashed) await pushData(folders);

    status.progress = '';
    status.lastSync = new Date().toISOString();
    await store.setSetting('lastSync', status.lastSync);
    if (more) schedule(1500);
    if (failed) set('error', failed + ' file' + (failed === 1 ? '' : 's') + ' could not be uploaded (' + lastError + '). They will be tried again on the next sync.');
    else set('done');
  })().catch((e) => {
    status.progress = '';
    if (e instanceof drive.AuthError) set('auth', e.message);
    else set('error', e.message || String(e));
    throw e;
  }).finally(() => { running = null; });
  return running;
}

export async function saveExportToDrive(blob, name) {
  const folders = await drive.ensureFolders();
  return drive.uploadFile({ name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', blob, parentId: folders.exports, role: 'export' });
}

export const exportFileName = () => 'ABS Fleet Records ' + isoDate().replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$2.$3.$1') + '.xlsx';
