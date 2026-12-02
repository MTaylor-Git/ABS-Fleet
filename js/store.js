// The fleet data in memory, saved to IndexedDB on every change. The screen
// reads from `data`; every change goes through save()/saveMany() so it gets a
// fresh updatedAt, is written to the device and (if Drive is connected)
// triggers a sync a few seconds later.
import * as db from './db.js';
import { COLLECTIONS, DEFAULT_LOCATIONS, nowIso, compareUnit } from './model.js';

export const data = { vehicles: [], services: [], moves: [], photos: [], meta: null };

const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
function emit(info) { for (const fn of listeners) fn(info); }

let syncHook = null;
export const setSyncHook = (fn) => { syncHook = fn; };

export async function load() {
  for (const c of COLLECTIONS) data[c] = await db.getAll(c);
  data.meta = (await db.get('kv', 'meta')) || { locations: DEFAULT_LOCATIONS.map((l) => ({ ...l })), updatedAt: '' };
}

export const live = (c) => data[c].filter((r) => !r.deleted);
export const byId = (c, id) => data[c].find((r) => r.id === id) || null;
export const locations = () => data.meta.locations;
export const locationName = (id) => (data.meta.locations.find((l) => l.id === id) || {}).name || id || '';

export const vehiclesAt = (locId) => live('vehicles').filter((v) => v.location === locId).sort(compareUnit);
export const servicesFor = (vehicleId) => live('services').filter((s) => s.vehicleId === vehicleId).sort((a, b) => String(b.date).localeCompare(String(a.date)));
export const photosFor = (vehicleId) => live('photos').filter((p) => p.vehicleId === vehicleId).sort((a, b) => String(b.takenAt).localeCompare(String(a.takenAt)));
export const movesFor = (vehicleId) => live('moves').filter((m) => m.vehicleId === vehicleId).sort((a, b) => String(b.at).localeCompare(String(a.at)));

function upsertMemory(c, rec) {
  const i = data[c].findIndex((r) => r.id === rec.id);
  if (i >= 0) data[c][i] = rec; else data[c].push(rec);
}

// opts.keepTime: keep the record's updatedAt (sync results). opts.quiet: no sync trigger.
export async function save(c, rec, opts = {}) {
  const r = opts.keepTime ? rec : { ...rec, updatedAt: nowIso() };
  upsertMemory(c, r);
  await db.put(c, r);
  emit({ collection: c, record: r });
  if (!opts.quiet && syncHook) syncHook();
  return r;
}

export async function saveMany(c, recs, opts = {}) {
  if (!recs.length) return [];
  const t = nowIso();
  const out = recs.map((r) => (opts.keepTime ? r : { ...r, updatedAt: t }));
  out.forEach((r) => upsertMemory(c, r));
  await db.putMany(c, out);
  emit({ collection: c });
  if (!opts.quiet && syncHook) syncHook();
  return out;
}

export async function remove(c, id) {
  const r = byId(c, id);
  if (r) await save(c, { ...r, deleted: true });
}

export async function saveMeta(meta, opts = {}) {
  data.meta = opts.keepTime ? meta : { ...meta, updatedAt: nowIso() };
  await db.put('kv', data.meta, 'meta');
  emit({ collection: 'meta' });
  if (!opts.quiet && syncHook) syncHook();
}

export function snapshot() {
  const out = { schema: 1, meta: data.meta };
  for (const c of COLLECTIONS) out[c] = data[c];
  return out;
}

// Write the merged result of a sync: only records newer than ours (an edit
// made while the sync was running is kept; the next sync sends it).
export async function applyMerged(merged) {
  let changed = 0;
  for (const c of COLLECTIONS) {
    const mine = new Map(data[c].map((r) => [r.id, r.updatedAt]));
    const diff = (merged[c] || []).filter((r) => String(r.updatedAt || '') > String(mine.get(r.id) || ''));
    if (diff.length) { changed += diff.length; await saveMany(c, diff, { keepTime: true, quiet: true }); }
  }
  if (merged.meta && (!data.meta || String(merged.meta.updatedAt || '') > String(data.meta.updatedAt || ''))) {
    changed++; await saveMeta(merged.meta, { keepTime: true, quiet: true });
  }
  return changed;
}

// Settings and sync bookkeeping that stay on this device.
export const getSetting = (k) => db.get('kv', 'setting:' + k);
export const setSetting = (k, v) => db.put('kv', v, 'setting:' + k);

export const getBlob = (photoId) => db.get('blobs', photoId);
export const putBlob = (photoId, value) => db.put('blobs', value, photoId);
