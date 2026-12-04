// NULLADIT experimental browser identity storage.
// IndexedDB protects persistence, not against malicious origin scripts.

const DB_NAME = 'nulladit-preview-identity-v1';
const STORE = 'identities';

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function operation(mode, callback) {
  const db = await openDatabase();

  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = callback(tx.objectStore(STORE));
      let result;

      request.onsuccess = () => {
        result = request.result;
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(
        tx.error || new Error('Storage transaction aborted')
      );
    });
  } finally {
    db.close();
  }
}

export async function saveIdentity(identity, keys) {
  if (!/^[A-Za-z0-9_-]{3,32}$/.test(identity)) {
    throw new Error('Invalid identity');
  }

  if (!keys?.signing?.privateKey ||
      !keys?.encryption?.privateKey) {
    throw new Error('Missing cryptographic keys');
  }

  return operation('readwrite', store =>
    store.add({ identity, keys }, identity)
  );
}

// Generate outside IndexedDB. A serialized read/write transaction then
// chooses the stored identity or creates it, without replacing existing keys.
export async function getOrCreateIdentity(identity, generate, wallet = null, signal) {
  if (!/^[A-Za-z0-9_-]{3,32}$/.test(identity)) throw new Error('Invalid identity');
  if (wallet !== null && !/^0x[0-9a-f]{40}$/i.test(wallet)) throw new Error('Invalid wallet');
  const owner = wallet?.toLowerCase() ?? null;
  const checked = record => {
    if (record?.identity !== identity ||
        !record.keys?.signing?.privateKey || !record.keys?.encryption?.privateKey ||
        (record.wallet && record.wallet !== owner)) {
      throw new Error('Stored device identity does not match this setup. Preserve this browser and recover the existing account.');
    }
    return record;
  };

  signal?.throwIfAborted();
  const existing = await loadIdentity(identity);
  if (existing) return checked(existing);
  const fresh = checked({ identity, keys: await generate(), ...(owner ? { wallet: owner } : {}) });
  signal?.throwIfAborted();
  const db = await openDatabase();
  try {
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
      const store = tx.objectStore(STORE);
      const request = store.get(identity);
      let selected;
      request.onsuccess = () => {
        if (signal?.aborted) {
          tx.abort();
          return;
        }
        selected = request.result;
        if (selected === undefined) {
          selected = fresh;
          store.add(fresh, identity);
        }
      };
      tx.oncomplete = () => resolve(selected);
      tx.onabort = () => reject(signal?.reason ?? tx.error ?? new Error('Storage transaction aborted'));
    });
    return checked(record);
  } finally {
    db.close();
  }
}

export async function loadIdentity(identity) {
  return (await operation('readonly', store =>
    store.get(identity)
  )) || null;
}

export async function listIdentities() {
  return operation('readonly', store => store.getAllKeys());
}

export async function deleteIdentity(identity) {
  return operation('readwrite', store => store.delete(identity));
}
