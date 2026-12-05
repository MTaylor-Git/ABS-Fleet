// IndexedDB: the copy of the fleet data kept on this device (works offline).
// Stores: vehicles, services, moves, photos, documents (records, keyed by id),
// blobs (files: { full, thumb? } keyed by photo or document id) and kv (settings).
const DB_NAME = 'abs-fleet';
const DB_VERSION = 2;   // 2: documents
const RECORD_STORES = ['vehicles', 'services', 'moves', 'photos', 'documents'];

let opening = null;
function open() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of RECORD_STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
        for (const s of ['blobs', 'kv']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { opening = null; reject(req.error); };
    });
  }
  return opening;
}

function run(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req && 'result' in req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('IndexedDB transaction aborted'));
  }));
}

export const getAll = (store) => run(store, 'readonly', (s) => s.getAll());
export const get = (store, key) => run(store, 'readonly', (s) => s.get(key));
export const put = (store, value, key) => run(store, 'readwrite', (s) => (key === undefined ? s.put(value) : s.put(value, key)));
export const del = (store, key) => run(store, 'readwrite', (s) => s.delete(key));
export const putMany = (store, values) => run(store, 'readwrite', (s) => { for (const v of values) s.put(v); });

export async function clearEverything() {
  for (const s of RECORD_STORES.concat(['blobs', 'kv'])) await run(s, 'readwrite', (st) => st.clear());
}
