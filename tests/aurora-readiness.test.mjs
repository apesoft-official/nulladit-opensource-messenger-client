import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkRatchet, describeRatchet, preflightURL} from '../src/aurora-readiness.js';
import {chatHistoryTransfer, showHistoryTransferAvailability} from '../src/chat-history.js';
import {generateIdentity, exportPublicKeys} from '../src/crypto.js';
import {NulladitClient} from '../src/api.js';

const config = {
  service: 'NULLADIT', suite: 'nulladit-ratchet-multidevice-v3',
  production: false, release: 'e379cd034104f9d9f40fbf09290d02e2cf4ca866',
  receipt_public: '74kGOH6IG8/bMVtyU6bt6jE5Rhvwidf16e5QPSkK4CU=',
  crypto_profile: {
    id: 'nulladit-signal-hybrid-v3-kyber1024-spqr-mlkem768',
    handshake_classical: 'X25519', handshake_post_quantum: 'Kyber1024-round3-pre-FIPS-203',
    continuous_classical: 'X25519-Double-Ratchet', continuous_post_quantum: 'SPQR-v1-ML-KEM-768',
    production_approved: false,
  },
};

test('preflight binds staging profile, revision and public key without enabling transfer', async () => {
  assert.equal(new URL(preflightURL).searchParams.get('release'), config.release);
  assert.ok(chatHistoryTransfer.includes(preflightURL.replace('&','&amp;')));
  assert.match(chatHistoryTransfer, /noopener noreferrer/);
  assert.match(chatHistoryTransfer, /disabled[^>]*>Merge chat/);
  assert.match(await describeRatchet(config), /match\. Testing only/);
  for (const change of [{receipt_public:btoa('x'.repeat(32))}, {release:'0'.repeat(40)},
    {production:true}, {crypto_profile:{...config.crypto_profile, continuous_post_quantum:'none'}}]) {
    assert.doesNotMatch(await describeRatchet({...config,...change}), /match\. Testing only/);
  }
});

test('manual refresh stays on the selected origin, without wallet data or automatic staging requests', async t => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    urls.push(url.href);
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.body,undefined);
    return url.pathname === '/health' ? Response.json({service:'NULLADIT'}) : new Response(null,{status:404});
  });
  const button = {}, ratchet = {};
  const status = {isConnected:true, parentElement:{querySelector:id=>id==='#check-aurora'?button:ratchet}};
  const base = new URL('https://gateway.test');
  await showHistoryTransferAvailability(status,base);
  assert.deepEqual(urls,['https://gateway.test/health']);
  await button.onclick();
  assert.deepEqual(urls.slice(1),['https://gateway.test/health','https://gateway.test/ratchet/v3/config']);
  assert.match(ratchet.textContent,/does not offer/);
  assert.equal(button.disabled,false);
  assert.match(await checkRatchet('http://gateway.test'),/Could not verify/);
  assert.equal(urls.length,3);
});

test('ordinary two-way encrypted delivery remains separate from the readiness path', async () => {
  const alice = new NulladitClient('https://example.test','alice',await generateIdentity());
  const bob = new NulladitClient('https://example.test','bob',await generateIdentity());
  for (const [from,to] of [[alice,bob],[bob,alice]]) {
    const text = 'Synthetic message for ' + to.identity;
    const key = (await exportPublicKeys(to.keys)).encryption_public;
    let envelope;
    from.post = async (path, body) => {
      assert.equal(path,'/submit');
      assert.ok(!JSON.stringify(body).includes(text));
      envelope = body.signed.envelope;
    };
    await from.send(to.identity,key,text);
    to.post = async path => {
      assert.equal(path,'/inbox');
      return {messages:[envelope]};
    };
    const {messages} = await to.inbox();
    assert.equal(await to.decrypt(messages[0]),text);
  }
});

test('the production reference describes only the gateway and leaves transfer disabled', async () => {
  const live = {
    "service": "NULLADIT",
    "suite": "nulladit-ratchet-multidevice-v3",
    "crypto_profile": {
      "id": "nulladit-ordinary-mlkem768-x25519-signal-spqr-v1",
      "handshake_classical": "X25519",
      "handshake_post_quantum": "ML-KEM-768",
      "continuous_classical": "X25519-Double-Ratchet",
      "continuous_post_quantum": "SPQR-v1-ML-KEM-768",
      "production_approved": true
    },
    "receipt_public": "M8W6DIr7oE79i58jSlvl4QvVWE3Mv6XPVou9EAiopY0=",
    "release": "4b696f5e967b0f8307cfc74e0b375d43e8700153",
    "production": true
  };
  const text = await describeRatchet(live);
  assert.match(text,/gateway advertises X25519 \+ ML-KEM-768 and SPQR v1/);
  assert.doesNotMatch(text,/Testing only|active in this chat/);
  for (const change of [{release:'a'.repeat(40)}, {receipt_public:config.receipt_public},
    {production:false}, ...[{id:config.crypto_profile.id}, {production_approved:false},
      {handshake_post_quantum:'Kyber1024-round3-pre-FIPS-203'}, {continuous_post_quantum:'none'}]
      .map(field => ({crypto_profile:{...live.crypto_profile,...field}}))]) {
    const mismatch = await describeRatchet({...live,...change});
    assert.doesNotMatch(mismatch,/match the December|match\. Testing only/);
  }
  assert.match(chatHistoryTransfer,/disabled[^>]*>Merge chat/);
  assert.equal(chatHistoryTransfer.split('target="_blank" rel="noopener noreferrer" href="/').length, 3);
  assert.match(chatHistoryTransfer,/Gateway evidence/);
  assert.match(chatHistoryTransfer,/Vorticavium research/);
  assert.doesNotMatch(chatHistoryTransfer,/SPQR is inactive|History transfer uses/);
});
