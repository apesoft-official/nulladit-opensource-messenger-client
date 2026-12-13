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

import {directorySnapshot} from '../src/active-nodes.js';

const running = {node_enabled:true, network_mode:'public'};
const gateway = {...running, node:'12'.repeat(32), region:'sfo3'};
const directory = {...running, operator:'independent', permanent_network_name:'Silver Falcon', last_seen:now};
const detailed = {...payload, peers:[{...payload.peers[0], directory}]};
const signed = {payload:detailed, signature:b64(ed25519.sign(canonicalCatalogPayload(detailed), privateKey))};
const peers = verifyCatalog(signed, b64(publicKey), now, {directory:true});
const snapshot = directorySnapshot(gateway, [...peers,...peers], now);
assert.deepEqual(snapshot.nodes.map(n=>n.name), ['Apesoft SFO3 · San Francisco', 'Silver Falcon']);
assert.equal(directorySnapshot({...gateway, decentralized_network_live:false}, [], now).nodes.length, 0);
assert.equal(directorySnapshot({status:'experimental-local-preview'}, [], now).nodes.length, 0);
assert.equal(directorySnapshot(null, peers, now+90).nodes.length, 0);
assert.equal(directorySnapshot(null, peers, now-1).nodes.length, 0);
assert.equal(directorySnapshot(null, [{...peers[0],expiresAt:now}], now).nodes.length, 0);
for(const change of [{node_enabled:false},{network_mode:'local'},{permanent_network_name:'<img>'}]) {
  assert.equal(directorySnapshot(null,[{...peers[0],directory:{...directory,...change}}],now).nodes.length,0);
}
directory.permanent_network_name = 'Changed name';
assert.throws(()=>verifyCatalog(signed,b64(publicKey),now,{directory:true}),/signature/);
