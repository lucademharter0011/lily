// Speicher für Aufnahmen: { mime, secs, data } mit data als Base64.
// localStorage ist dafür zu klein, deshalb IndexedDB. Alles bleibt auf diesem Gerät.

const STORE = 'clips';
let opening = null;

function open() {
  opening ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('lily', 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch((err) => {
    opening = null;
    throw err;
  });
  return opening;
}

async function run(mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = action(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const clips = {
  get: (key) => run('readonly', (s) => s.get(key)),
  put: (key, clip) => run('readwrite', (s) => s.put(clip, key)),
  del: (key) => run('readwrite', (s) => s.delete(key)),
  clear: () => run('readwrite', (s) => s.clear()),
  /** Räumt Aufnahmen weg, die zu keinem Prompt und keiner Nachricht mehr gehören. */
  async prune(used) {
    const keep = new Set(used);
    for (const key of await run('readonly', (s) => s.getAllKeys())) if (!keep.has(key)) await this.del(key);
  },
};

export const chatClip = (chat, message) => `chat:${chat}/${message}`;
export const promptClip = (id) => `prompt:${id}`;
