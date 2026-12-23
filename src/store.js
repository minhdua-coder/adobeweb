// Keeps the open PDF and its edits in this browser, so a reload or a new visit
// brings them back. PDF bytes go to IndexedDB (too big for localStorage);
// the edits go to localStorage, which writes at once, so nothing is lost on reload.

const DB_NAME = 'pdf-studio';
const STORE = 'files';
const PDF_KEY = 'current';
const ANNOTS_KEY = 'pdf-studio:annots';

let dbPromise = null;
function openDb() {
  if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB not available'));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('IndexedDB blocked'));
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        t.oncomplete = () => resolve(req?.result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error || new Error('Transaction aborted'));
      }),
  );
}

export function savePdf(record) {
  // record: { docId, name, bytes: Uint8Array }
  return tx('readwrite', (s) => s.put({ ...record, savedAt: Date.now() }, PDF_KEY));
}

export async function loadPdf() {
  try {
    const rec = await tx('readonly', (s) => s.get(PDF_KEY));
    if (!rec || !rec.bytes || !rec.docId) return null;
    const bytes = rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes);
    return { ...rec, bytes };
  } catch (err) {
    console.warn('Could not read the saved PDF', err);
    return null;
  }
}

export function saveAnnots(docId, data) {
  localStorage.setItem(ANNOTS_KEY, JSON.stringify({ v: 1, docId, ...data }));
}

export function loadAnnots(docId) {
  try {
    const raw = localStorage.getItem(ANNOTS_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return data && data.docId === docId ? data : null;
  } catch {
    return null;
  }
}

export async function clearSaved() {
  try {
    localStorage.removeItem(ANNOTS_KEY);
  } catch {}
  try {
    await tx('readwrite', (s) => s.delete(PDF_KEY));
  } catch {}
}
