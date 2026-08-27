/* IndexedDB layer.
 *
 * The previous build's core bug was calling set() and trusting it. Everything
 * here is built around not doing that: every write is read back in a SECOND
 * transaction and compared before anything reports success. Reading inside the
 * writing transaction would prove nothing — it would see the pending write
 * whether or not it ever commits — so the read-back deliberately opens fresh.
 */

const DB_NAME = 'forever-workout';
const DB_VERSION = 1;

export const STORES = {
  sessions:     { keyPath: 'id',   indexes: [['by-date', 'date']] },
  dailyLogs:    { keyPath: 'date' },
  exercises:    { keyPath: 'id' },
  templateSets: { keyPath: 'id' },
  blocks:       { keyPath: 'id' },
  equipment:    { keyPath: 'date' },
  settings:     { keyPath: 'key' },
  meta:         { keyPath: 'key' }
};

export const STORE_NAMES = Object.keys(STORES);

export class WriteVerifyError extends Error {
  constructor(store, key, detail) {
    super('Write to "' + store + '" could not be verified' + (detail ? ': ' + detail : ''));
    this.name = 'WriteVerifyError';
    this.store = store;
    this.key = key;
  }
}

/* ---------------------------------------------------------------- save status */

const listeners = new Set();
let status = { state: 'idle', at: null, message: '', error: null };
let pending = 0;

export function onSaveStatus(fn) {
  listeners.add(fn);
  fn(status);
  return () => listeners.delete(fn);
}

export function getSaveStatus() {
  return status;
}

/* Called the moment an edit happens, before the debounced write fires, so the
 * indicator can never sit on "saved" while unsaved keystrokes are outstanding. */
export function markPending() {
  emit({ state: 'saving', message: 'Saving…' });
}

function emit(next) {
  status = Object.assign({}, status, next);
  listeners.forEach((fn) => {
    try { fn(status); } catch (_) { /* a broken listener must not break a save */ }
  });
}

/* Wraps any write so the indicator can never say "saved" unless it really is. */
async function tracked(store, fn) {
  pending += 1;
  emit({ state: 'saving', message: 'Saving…' });
  try {
    const out = await fn();
    pending -= 1;
    if (pending === 0) emit({ state: 'saved', at: Date.now(), message: '', error: null });
    return out;
  } catch (err) {
    pending = Math.max(0, pending - 1);
    emit({
      state: 'error',
      message: err && err.message ? err.message : String(err),
      error: err,
      store: store
    });
    throw err;
  }
}

/* ---------------------------------------------------------------- connection */

let dbPromise = null;

export function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('IndexedDB is unavailable in this browser'));
      return;
    }
    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [name, def] of Object.entries(STORES)) {
        let store;
        if (db.objectStoreNames.contains(name)) {
          store = req.transaction.objectStore(name);
        } else {
          store = db.createObjectStore(name, { keyPath: def.keyPath });
        }
        for (const [idxName, path] of def.indexes || []) {
          if (!store.indexNames.contains(idxName)) store.createIndex(idxName, path);
        }
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      /* If another tab upgrades the schema, let go rather than wedging. */
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error('Could not open the database'));
    req.onblocked = () => reject(new Error('Database upgrade blocked by another open tab'));
  });
  dbPromise = dbPromise.catch((err) => { dbPromise = null; throw err; });
  return dbPromise;
}

function run(storeName, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(storeName, mode);
    } catch (err) { reject(err); return; }
    let result;
    let failed = null;
    try {
      result = fn(tx.objectStore(storeName), tx);
    } catch (err) { failed = err; try { tx.abort(); } catch (_) {} }
    /* Resolve on `complete`, not on the request's success: only `complete`
     * means the transaction actually committed. */
    tx.oncomplete = () => (failed ? reject(failed) : resolve(result && result.value));
    tx.onerror = () => reject(failed || tx.error || new Error('Transaction failed'));
    tx.onabort = () => reject(failed || tx.error || new Error('Transaction aborted'));
  }));
}

/* ---------------------------------------------------------------- comparison */

/* Key-order-independent structural compare. Both sides go through the same
 * normaliser, so quirks (undefined dropped, Date -> ISO) cancel out. */
function stable(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}';
}

export function sameJSON(a, b) {
  return stable(a) === stable(b);
}

/* ---------------------------------------------------------------- reads */

export function get(storeName, key) {
  return run(storeName, 'readonly', (store) => {
    const req = store.get(key);
    const box = {};
    req.onsuccess = () => { box.value = req.result; };
    return box;
  });
}

export function getAll(storeName) {
  return run(storeName, 'readonly', (store) => {
    const req = store.getAll();
    const box = {};
    req.onsuccess = () => { box.value = req.result || []; };
    return box;
  }).then((v) => v || []);
}

export function count(storeName) {
  return run(storeName, 'readonly', (store) => {
    const req = store.count();
    const box = {};
    req.onsuccess = () => { box.value = req.result; };
    return box;
  }).then((v) => v || 0);
}

/* ---------------------------------------------------------------- writes */

function rawPut(storeName, value) {
  return run(storeName, 'readwrite', (store) => {
    const req = store.put(value);
    const box = {};
    req.onsuccess = () => { box.value = req.result; };
    return box;
  });
}

/* Write, commit, then read back in a NEW transaction and compare. */
export function put(storeName, value) {
  return tracked(storeName, async () => {
    const key = await rawPut(storeName, value);
    const back = await get(storeName, key);
    if (back === undefined) throw new WriteVerifyError(storeName, key, 'nothing was there on read-back');
    if (!sameJSON(back, value)) throw new WriteVerifyError(storeName, key, 'read-back did not match what was written');
    return back;
  });
}

export function putMany(storeName, values) {
  if (!values.length) return Promise.resolve([]);
  return tracked(storeName, async () => {
    const keys = await run(storeName, 'readwrite', (store) => {
      const box = { value: [] };
      values.forEach((v) => {
        const req = store.put(v);
        req.onsuccess = () => box.value.push(req.result);
      });
      return box;
    });
    const back = await getAll(storeName);
    const byKey = new Map(back.map((r) => [String(r[STORES[storeName].keyPath]), r]));
    for (const v of values) {
      const k = String(v[STORES[storeName].keyPath]);
      const got = byKey.get(k);
      if (!got) throw new WriteVerifyError(storeName, k, 'missing on read-back');
      if (!sameJSON(got, v)) throw new WriteVerifyError(storeName, k, 'read-back did not match');
    }
    return keys;
  });
}

export function del(storeName, key) {
  return tracked(storeName, async () => {
    await run(storeName, 'readwrite', (store) => { store.delete(key); return {}; });
    const back = await get(storeName, key);
    if (back !== undefined) throw new WriteVerifyError(storeName, key, 'still present after delete');
    return true;
  });
}

export function clear(storeName) {
  return tracked(storeName, async () => {
    await run(storeName, 'readwrite', (store) => { store.clear(); return {}; });
    const n = await count(storeName);
    if (n !== 0) throw new WriteVerifyError(storeName, null, 'store still holds ' + n + ' records after clear');
    return true;
  });
}

export async function clearAll() {
  for (const name of STORE_NAMES) await clear(name);
}

/* ---------------------------------------------------------------- diagnostics */

/* Writes a canary, reads it back in a fresh transaction, removes it.
 * Surfaced as a button in Settings so persistence can be re-proven any time,
 * not just the day it was installed. */
export async function storageCheck() {
  const started = Date.now();
  const canary = { key: '__canary__', stamp: 'c' + started + '-' + Math.random().toString(36).slice(2), at: started };
  try {
    await rawPut('meta', canary);
    const back = await get('meta', '__canary__');
    if (!back) return { ok: false, ms: Date.now() - started, detail: 'Nothing was there when read back — writes are not committing.' };
    if (back.stamp !== canary.stamp) return { ok: false, ms: Date.now() - started, detail: 'Read back a different value than was written.' };
    await run('meta', 'readwrite', (store) => { store.delete('__canary__'); return {}; });
    return { ok: true, ms: Date.now() - started, detail: 'Wrote a test record, read it back, and removed it.' };
  } catch (err) {
    return { ok: false, ms: Date.now() - started, detail: err && err.message ? err.message : String(err) };
  }
}

/* Best-effort. iOS generally declines this, which is fine — an installed
 * home-screen app is already exempt from the 7-day eviction. */
export async function requestPersistence() {
  try {
    if (!navigator.storage || !navigator.storage.persist) return { supported: false, persisted: false };
    const already = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    const persisted = already || await navigator.storage.persist();
    return { supported: true, persisted: persisted };
  } catch (_) {
    return { supported: false, persisted: false };
  }
}

export async function estimate() {
  try {
    if (!navigator.storage || !navigator.storage.estimate) return null;
    return await navigator.storage.estimate();
  } catch (_) { return null; }
}

export function uid(prefix) {
  const rand = (globalThis.crypto && globalThis.crypto.randomUUID)
    ? globalThis.crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  return (prefix ? prefix + '_' : '') + rand;
}
