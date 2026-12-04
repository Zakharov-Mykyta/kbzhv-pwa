(() => {
// IndexedDB-backed persistent storage with transparent migration from legacy localStorage.

const DB_NAME = 'krykhta_db_v1';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const STATE_STORAGE_KEY = 'foodnoms_ua_v5';
const ASSISTANT_STORAGE_KEY = 'foodnoms_assistant_chat_v1';

let dbPromise = null;

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
  return dbPromise;
}

async function idbGet(key) {
  const db = await openDb();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch (_) {
      resolve(undefined);
    }
  });
}

async function idbSet(key, value) {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (_) {
      resolve(false);
    }
  });
}

async function loadPersistedRecords() {
  let state = await idbGet(STATE_STORAGE_KEY);
  let assistant = await idbGet(ASSISTANT_STORAGE_KEY);

  if (state === undefined) {
    try {
      const raw = localStorage.getItem(STATE_STORAGE_KEY);
      if (raw) {
        state = JSON.parse(raw);
        await idbSet(STATE_STORAGE_KEY, state);
      }
    } catch (_) { /* ignore */ }
  }

  if (assistant === undefined) {
    try {
      const raw = localStorage.getItem(ASSISTANT_STORAGE_KEY);
      if (raw) {
        assistant = JSON.parse(raw);
        await idbSet(ASSISTANT_STORAGE_KEY, assistant);
      }
    } catch (_) { /* ignore */ }
  }

  return { state: state || null, assistant: Array.isArray(assistant) ? assistant : null };
}

function saveAppStateRecord(state) {
  idbSet(STATE_STORAGE_KEY, state).then(ok => {
    if (!ok) {
      try { localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
    }
  });
}

function saveAssistantRecord(messages) {
  idbSet(ASSISTANT_STORAGE_KEY, messages).then(ok => {
    if (!ok) {
      try { localStorage.setItem(ASSISTANT_STORAGE_KEY, JSON.stringify(messages)); } catch (_) {}
    }
  });
}

globalThis.KrykhtaStorage = {
  STATE_STORAGE_KEY, ASSISTANT_STORAGE_KEY,
  loadPersistedRecords, saveAppStateRecord, saveAssistantRecord,
  getStorageItem: idbGet, setStorageItem: idbSet
};
})();
