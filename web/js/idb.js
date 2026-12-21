// Tiny IndexedDB key-value wrapper. Every call may reject when storage is unavailable.
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('tilawat-editor', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('media'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx(store, mode, fn) {
  return db().then(d => new Promise((res, rej) => {
    const t = d.transaction(store, mode), s = t.objectStore(store); const r = fn(s);
    t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  }));
}
export const get = (store, k) => tx(store, 'readonly', s => s.get(k));
export const put = (store, k, v) => tx(store, 'readwrite', s => s.put(v, k));
export const del = (store, k) => tx(store, 'readwrite', s => s.delete(k));
export const clear = store => tx(store, 'readwrite', s => s.clear());
