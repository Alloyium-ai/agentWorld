import { Identity } from '../net/protocol.ts';

// Pick a single non-exportable signing key per origin, world and local slot.
// Concurrent tabs serialize the lookup and insert in one read/write transaction.
export async function browserProfile(manifest: string, slot: string) {
  const candidate = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']) as CryptoKeyPair;
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('agentWorld-profiles', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('keys');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(Error('Cannot open profile storage'));
    request.onblocked = () => reject(Error('Profile storage blocked'));
  });
  try {
    const pair = await new Promise<CryptoKeyPair>((resolve, reject) => {
      const tx = db.transaction('keys', 'readwrite', { durability: 'strict' });
      const profiles = tx.objectStore('keys');
      const key = [manifest, slot];
      const get = profiles.get(key);
      get.onsuccess = () => {
        try {
          if (get.result === undefined) profiles.add(candidate, key);
        } catch { tx.abort(); }
      };
      tx.oncomplete = () => resolve(get.result ?? candidate);
      tx.onabort = () => reject(Error('Cannot save player profile'));
    });
    return await Identity.fromPair(pair);
  } finally {
    db.close();
  }
}
