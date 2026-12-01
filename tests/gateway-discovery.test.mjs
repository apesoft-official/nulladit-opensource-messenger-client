import assert from 'node:assert/strict';
import { ed25519 } from '@noble/curves/ed25519';
import {
  canonicalCatalogPayload,
  verifyCatalog,
} from '../src/gateway-discovery.js';

const privateKey = ed25519.utils.randomPrivateKey();
const publicKey = ed25519.getPublicKey(privateKey);
const b64 = bytes => Buffer.from(bytes).toString('base64');
const now = 1_800_000_000;
const payload = {
  version: 1,
  sequence: 7,
  issued_at: now - 1,
  expires_at: now + 300,
  peers: [{
    identity: { payload: { node_id: 'nd-' + 'ab'.repeat(32) }, signature: 'fixture' },
    endpoint: 'https://quiet-loon.trycloudflare.com',
  }],
};
const document = {
  payload,
  signature: b64(ed25519.sign(canonicalCatalogPayload(payload), privateKey)),
};
assert.deepEqual(
  verifyCatalog(document, b64(publicKey), now),
  [{ endpoint: 'https://quiet-loon.trycloudflare.com', nodeId: 'nd-' + 'ab'.repeat(32) }],
);
assert.throws(() => verifyCatalog({
  ...document, payload: { ...payload, expires_at: now },
}, b64(publicKey), now), /Expired/);
assert.throws(() => verifyCatalog({
  ...document, signature: b64(new Uint8Array(64)),
}, b64(publicKey), now), /signature/);
console.log('signed gateway discovery checks passed');
