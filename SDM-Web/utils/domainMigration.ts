// One-time move of local data from the old address (web.kuka-soft.com) to the new
// one (sdmweb.kuka-soft.com). Browsers keep localStorage and IndexedDB per origin,
// so a plain redirect would leave a user without an account looking at an empty app.
//
// On the first start at the new address, before any provider reads storage, a
// hidden iframe loads web.kuka-soft.com/bridge.html (see legacy/bridge.html). Both
// addresses are on kuka-soft.com, so the iframe sees the old storage (same site, not
// partitioned). The bridge posts every localStorage key and every attachment blob;
// they are written here, and the app starts with the user's data.
//
// Runs only when this origin has no data yet; a flag stops it from running twice.

const OLD_ORIGIN = 'https://web.kuka-soft.com';
const NEW_HOST = 'sdmweb.kuka-soft.com';
const DONE_KEY = 'sdm_domain_migration_done';
const TIMEOUT_MS = 10000;

type BridgePayload = {
  type: 'sdm-bridge-data';
  local: Record<string, string>;
  blobs: { id: string; blob: Blob }[];
};

const writeBlobs = (blobs: BridgePayload['blobs']): Promise<void> =>
  new Promise((resolve, reject) => {
    if (!blobs.length) return resolve();
    // Same DB name, version and store as utils/attachmentStore.ts
    const req = indexedDB.open('sdm-web', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('attachments')) db.createObjectStore('attachments');
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const t = db.transaction('attachments', 'readwrite');
      const store = t.objectStore('attachments');
      blobs.forEach(({ id, blob }) => store.put(blob, id));
      t.oncomplete = () => { db.close(); resolve(); };
      t.onerror = () => { db.close(); reject(t.error); };
    };
  });

const fetchOldData = (): Promise<BridgePayload | null> =>
  new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.style.display = 'none';
    frame.src = `${OLD_ORIGIN}/bridge.html`;
    let finished = false;
    const finish = (data: BridgePayload | null) => {
      if (finished) return;
      finished = true;
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      frame.remove();
      resolve(data);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== OLD_ORIGIN || e.data?.type !== 'sdm-bridge-data') return;
      finish(e.data as BridgePayload);
    };
    const timer = setTimeout(() => finish(null), TIMEOUT_MS);
    window.addEventListener('message', onMessage);
    document.body.appendChild(frame);
  });

/** Resolves when the app may start. Never rejects: on any trouble the app just starts. */
export const migrateFromOldDomain = async (): Promise<void> => {
  try {
    if (typeof window === 'undefined' || window.location.hostname !== NEW_HOST) return;
    if (localStorage.getItem(DONE_KEY)) return;
    if (localStorage.getItem('seafarer_data')) {
      // Already used at the new address: never overwrite.
      localStorage.setItem(DONE_KEY, 'skipped');
      return;
    }
    const data = await fetchOldData();
    if (!data) return; // old address unreachable: try again next start
    if (data.local.seafarer_data) {
      await writeBlobs(data.blobs || []);
      Object.entries(data.local).forEach(([k, v]) => {
        if (k !== DONE_KEY) localStorage.setItem(k, v);
      });
      localStorage.setItem(DONE_KEY, `moved ${new Date().toISOString()}`);
    } else {
      localStorage.setItem(DONE_KEY, 'nothing-to-move');
    }
  } catch (e) {
    console.warn('domain migration failed', e);
  }
};
