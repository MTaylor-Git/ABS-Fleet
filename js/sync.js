// Two-way sync with Google Drive (My Drive / ABS Fleet):
//   fleet-data.json   every vehicle, service record, move and photo record
//   Photos/           one JPEG per photo (vehicle pictures and receipts)
//   Exports/          Excel workbooks saved from the Export button
// Each sync: download fleet-data.json, merge it with this device's copy (newest
// change of each record wins), save the result here and upload it if anything
// changed; then upload new photos and trash deleted ones.
import * as drive from './drive.js';
import * as store from './store.js';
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

export function syncNow() {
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

    // 2. New photos up, in batches, saving the records after each batch.
    const pending = store.data.photos.filter((p) => !p.deleted && !p.driveId).map((p) => p.id);
    let sent = 0, failed = 0, lastError = '';
    for (let i = 0; i < pending.length; i++) {
      const p = store.byId('photos', pending[i]);
      if (p && !p.deleted && !p.driveId) {
        const b = await store.getBlob(p.id);
        if (b && b.full) {
          try {
            const f = await drive.uploadFile({ name: photoFileName(p), mimeType: 'image/jpeg', blob: b.full, parentId: folders.photos, role: 'photo', props: { photoId: p.id } });
            await store.save('photos', { ...store.byId('photos', p.id), driveId: f.id }, { quiet: true });
            sent++;
          } catch (e) {
            if (e instanceof drive.AuthError) { if (sent) await pushData(folders).catch(() => {}); throw e; }
            failed++; lastError = e.message || String(e);
          }
        }
      }
      status.progress = 'Uploading photos ' + (i + 1) + ' of ' + pending.length;
      set('syncing');
      if (sent && ((i + 1) % BATCH === 0 || i === pending.length - 1)) {
        if (!drive.tokenValid()) throw new drive.AuthError();
        await pushData(folders);
      }
    }

    // 3. Deleted photos to Drive's trash.
    let trashed = 0;
    for (const p of store.data.photos.slice()) {
      if (!p.deleted || !p.driveId || p.driveTrashed) continue;
      try { await drive.trashFile(p.driveId); } catch (e) { if (e instanceof drive.AuthError) throw e; if (e.status !== 404) continue; }
      await store.save('photos', { ...p, driveTrashed: true }, { quiet: true });
      trashed++;
    }
    if (trashed) await pushData(folders);

    status.progress = '';
    status.lastSync = new Date().toISOString();
    await store.setSetting('lastSync', status.lastSync);
    if (failed) set('error', failed + ' photo' + (failed === 1 ? '' : 's') + ' could not be uploaded (' + lastError + '). They will be tried again on the next sync.');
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
