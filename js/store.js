// Small settings live in localStorage; big things (shop stock, playlist tracks) in IndexedDB.

const PREFIX = "cf:";

export const prefs = {
  get(key, fallback = null) {
    try {
      const v = localStorage.getItem(PREFIX + key);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  },
  del(key) {
    localStorage.removeItem(PREFIX + key);
  },
};

let dbPromise = null;
const memory = new Map(); // used if IndexedDB is unavailable (some private modes)

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open("crate-finder", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("kv");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

function run(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("kv", mode);
    const req = fn(tx.objectStore("kv"));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const idb = {
  async get(key) {
    const db = await openDb();
    return db ? run(db, "readonly", (s) => s.get(key)) : memory.get(key);
  },
  /** Several keys in one go (one transaction, so thousands are quick): their values, in the same order. */
  async getMany(keys) {
    const db = await openDb();
    if (!db) return keys.map((k) => memory.get(k));
    return new Promise((resolve, reject) => {
      const tx = db.transaction("kv", "readonly");
      const store = tx.objectStore("kv");
      const out = new Array(keys.length);
      keys.forEach((k, i) => {
        const req = store.get(k);
        req.onsuccess = () => { out[i] = req.result; };
      });
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  },
  async set(key, value) {
    const db = await openDb();
    if (db) await run(db, "readwrite", (s) => s.put(value, key));
    else memory.set(key, value);
  },
  async del(key) {
    const db = await openDb();
    if (db) await run(db, "readwrite", (s) => s.delete(key));
    else memory.delete(key);
  },
  async clear() {
    memory.clear();
    const db = await openDb();
    if (db) await run(db, "readwrite", (s) => s.clear());
  },
};
