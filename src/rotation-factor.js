import {loadIdentity} from './key-storage.js';

// This bridge signs opaque provider bytes with an already established local
// factor. It does not construct rotation requests or move private keys.
export async function signLocalRotationFactor({identity,authority,payload,bytes,isActive,signal}, load = loadIdentity) {
  if (!['device','recovery'].includes(authority) || payload?.account !== identity ||
      !(bytes instanceof Uint8Array) || signal?.aborted || typeof isActive !== 'function' ||
      !await isActive()) throw Error('Rotation factor unavailable');
  const record = await load(identity);
  if (signal?.aborted || !await isActive()) throw Error('Session changed');
  const key = authority === 'device' ? record?.keys?.signing?.privateKey : record?.keys?.recovery?.privateKey;
  if (!(key instanceof CryptoKey) || key.type !== 'private' || key.extractable ||
      key.algorithm.name !== 'Ed25519' || !key.usages.includes('sign')) {
    throw Error('Selected rotation factor is not stored on this device');
  }
  const signature = new Uint8Array(await crypto.subtle.sign('Ed25519', key, bytes));
  if (signal?.aborted || !await isActive()) throw Error('Session changed');
  return btoa(String.fromCharCode(...signature));
}
