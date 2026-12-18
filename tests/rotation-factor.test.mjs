import {test} from 'node:test';
import assert from 'node:assert/strict';
import {signLocalRotationFactor} from '../src/rotation-factor.js';

for (const authority of ['device','recovery']) {
  test('signs opaque rotation bytes with the selected non-exportable local '+authority+' factor', async () => {
    const pair = await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
    const record = {keys:{signing:{privateKey:pair.privateKey},recovery:{privateKey:pair.privateKey}}};
    const bytes = new TextEncoder().encode('provider-owned rotation request');
    const signature = await signLocalRotationFactor({identity:'alice',authority,payload:{account:'alice'},bytes,
      isActive:async()=>true,signal:new AbortController().signal},async identity => {
        assert.equal(identity,'alice');
        return record;
      });
    assert.equal(Buffer.from(signature,'base64').length,64);
    assert.equal(await crypto.subtle.verify('Ed25519',pair.publicKey,Buffer.from(signature,'base64'),bytes),true);
  });
}

test('refuses another account, missing factor, extractable key and session change', async () => {
  const safe = await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
  const extractable = await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  const base = {identity:'alice',authority:'device',payload:{account:'alice'},bytes:new Uint8Array([1]),
    isActive:async()=>true,signal:new AbortController().signal};
  await assert.rejects(signLocalRotationFactor({...base,payload:{account:'bob'}},async()=>({})));
  await assert.rejects(signLocalRotationFactor(base,async()=>({keys:{}})));
  await assert.rejects(signLocalRotationFactor(base,async()=>({keys:{signing:{privateKey:extractable.privateKey}}})));
  let checks=0;
  await assert.rejects(signLocalRotationFactor({...base,isActive:async()=>++checks===1},
    async()=>({keys:{signing:{privateKey:safe.privateKey}}})));
});
