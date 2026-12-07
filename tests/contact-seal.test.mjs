import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { exportPublicKeys, generateIdentity } from '../src/crypto.js';
import { ContactSealPairing, ContactSealRelay, createContactSealCode } from '../src/contact-seal.js';

const now = 1_800_000_000_000;

test('preview builds reject public messaging gateways independently of routing configuration', () => {
  const script = fileURLToPath(new URL('../scripts/build-static.mjs', import.meta.url));
  for (const origin of ['https://node.nulladit.org', 'https://sfo3.nulladit.org']) {
    const result = spawnSync(process.execPath, [script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        NULLADIT_NODE_URL: 'https://gateway.example.invalid',
        NULLADIT_BOOTSTRAP_ORIGINS: 'https://gateway.example.invalid',
        NULLADIT_ALTERNATE_GATEWAYS: '',
        NULLADIT_CONTACT_SEAL_PREVIEW_ORIGIN: origin,
      },
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Contact Seal preview requires a distinct HTTPS origin/);
  }
});

async function fixture({ differentFactor = false, senderBinding, recipientBinding } = {}) {
  const sender = await generateIdentity();
  const recipient = await generateIdentity();
  const senderKeys = await exportPublicKeys(sender);
  const recipientKeys = await exportPublicKeys(recipient);
  const entries = new Map();
  const writes = [];
  const retainedFailure = new Set();
  const relay = {
    async put(route, slot, envelope) {
      const key = route + slot;
      const old = entries.get(key);
      if (old) assert.deepEqual(old, envelope);
      entries.set(key, envelope);
      writes.push({ route, slot, envelope });
      if (retainedFailure.delete(slot)) throw Error('response lost after commit');
    },
    async get(route, slot) { return entries.get(route + slot) ?? null; },
  };
  const code = createContactSealCode(now);
  const fields = code.split('.');
  if (differentFactor) fields[2] = '00'.repeat(32);
  let clock = now;
  function participant(role, keys, exported, invite, completionBinding) {
    return new ContactSealPairing({
      code: invite, role, keys, relay, now: () => clock,
      peer: { signing: exported.device_public, encryption: exported.encryption_public },
      completionBinding,
    });
  }
  return {
    a: participant('sender', sender, recipientKeys, code, senderBinding),
    b: participant('recipient', recipient, senderKeys, fields.join('.'), recipientBinding),
    code, writes, retainedFailure, entries, relay, setClock(value) { clock = value; },
  };
}

async function verifyBoth(a, b) {
  await a.verifyPeer();
  assert.equal(await a.checkPeer(), false);
  await b.verifyPeer();
  assert.equal(await b.checkPeer(), true);
  assert.equal(await a.checkPeer(), true);
}

test('both verify, then sealed QR is delivered, then contact key is confirmed', async () => {
  const { a, b, code, writes } = await fixture();
  await assert.rejects(a.exchangeQr(), /Both people/);
  await a.verifyPeer();
  assert.equal(await a.checkPeer(), false);
  await assert.rejects(a.exchangeQr(), /Both people/);
  await b.verifyPeer();
  assert.equal(await a.checkPeer(), true);
  assert.equal(await b.checkPeer(), true);
  assert.equal(a.root, null);
  assert.equal(b.root, null);
  const issued = await a.exchangeQr();
  assert.match(issued, /^data:image\/gif;base64,/);
  assert.equal(await a.finishSender(), false);
  assert.equal(a.root, null);
  assert.equal(b.root, null);
  assert.equal(await b.exchangeQr(), issued);
  assert.equal(await b.finishRecipient(), false);
  assert.equal(b.root, null);
  assert.equal(await a.finishSender(), true);
  assert.equal(await b.finishRecipient(), true);
  assert.equal(a.root.extractable, false);
  assert.equal(a.confirmedPairingId, null);
  assert.equal(b.confirmedPairingId, null);
  const data = new TextEncoder().encode('test-key-confirmation');
  const hmac = await crypto.subtle.sign('HMAC', a.root, data);
  assert.equal(await crypto.subtle.verify('HMAC', b.root, hmac, data), true);
  assert.deepEqual(writes.map(item => item.slot),
    ['sender-verified', 'recipient-verified', 'sender-qr', 'recipient-receipt', 'sender-confirmed']);
  assert.equal(JSON.stringify(writes).includes(code.split('.')[2]), false);
  await assert.rejects(b.exchangeQr());
});

test('matching completion binding exposes one independent pairing ID only after confirmation', async () => {
  const binding = '12'.repeat(32);
  const { a, b, code, writes, retainedFailure, setClock } = await fixture({
    senderBinding: binding, recipientBinding: binding,
  });
  await verifyBoth(a, b);
  assert.equal(a.confirmedPairingId, null);
  await a.exchangeQr();
  await b.exchangeQr();
  assert.equal(b.confirmedPairingId, null);
  retainedFailure.add('sender-confirmed');
  await assert.rejects(a.finishSender(), /response lost/);
  assert.equal(a.confirmedPairingId, null);
  assert.equal(await a.finishSender(), true);
  assert.equal(b.confirmedPairingId, null);
  assert.equal(await b.finishRecipient(), true);
  const id = a.confirmedPairingId;
  assert.match(id, /^[a-f0-9]{64}$/);
  assert.equal(b.confirmedPairingId, id);
  assert.ok(!code.split('.').includes(id));
  const sent = writes.filter(item => item.slot === 'sender-confirmed');
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0], sent[1]);
  assert.equal(JSON.stringify(writes).includes(id), false);
  setClock(Number(code.split('.')[3]));
  assert.equal(a.confirmedPairingId, null);
  assert.equal(b.confirmedPairingId, null);
});

test('mismatched completion bindings keep both peers out of QR exchange', async () => {
  const { a, b } = await fixture({
    senderBinding: '12'.repeat(32), recipientBinding: '34'.repeat(32),
  });
  await a.verifyPeer();
  await b.verifyPeer();
  assert.equal(await a.checkPeer(), false);
  assert.equal(await b.checkPeer(), false);
  await assert.rejects(a.exchangeQr(), /Both people/);
  assert.equal(a.confirmedPairingId, null);
  assert.equal(b.confirmedPairingId, null);
});

test('mismatched out-of-band factor fails sender key confirmation', async () => {
  const { a, b } = await fixture({ differentFactor: true });
  await verifyBoth(a, b);
  await a.exchangeQr();
  await b.exchangeQr();
  await assert.rejects(a.finishSender(), /Invalid QR key confirmation/);
  assert.equal(await b.finishRecipient(), false);
  assert.equal(a.root, null);
  assert.equal(b.root, null);
});

test('a response lost after storage retries the exact encrypted QR', async () => {
  const { a, b, retainedFailure, writes } = await fixture();
  await verifyBoth(a, b);
  retainedFailure.add('sender-qr');
  await assert.rejects(a.exchangeQr(), /response lost/);
  assert.equal(a.phase, 'ready-for-qr');
  const qr = await a.exchangeQr();
  const sent = writes.filter(item => item.slot === 'sender-qr');
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0], sent[1]);
  assert.equal(await b.exchangeQr(), qr);
  assert.equal(await a.finishSender(), true);
  assert.equal(await b.finishRecipient(), true);
});

test('a QR read completing at expiry cannot issue a recipient receipt', async () => {
  const { a, b, relay, code, setClock, writes } = await fixture();
  await verifyBoth(a, b);
  await a.exchangeQr();
  const get = relay.get.bind(relay);
  relay.get = async (...args) => {
    const envelope = await get(...args);
    setClock(Number(code.split('.')[3]));
    return envelope;
  };
  await assert.rejects(b.exchangeQr(), /expired/);
  assert.equal(writes.some(item => item.slot === 'recipient-receipt'), false);
  assert.equal(b.root, null);
});

test('a delayed QR write response cannot display a QR after expiry', async () => {
  const { a, b, relay, code, setClock } = await fixture();
  await verifyBoth(a, b);
  const put = relay.put.bind(relay);
  relay.put = async (...args) => {
    await put(...args);
    setClock(Number(code.split('.')[3]));
  };
  await assert.rejects(a.exchangeQr(), /expired/);
  assert.equal(a.root, null);
  assert.equal(a.confirmedPairingId, null);
});

test('a lost recipient receipt response retries identical bytes and confirms the same pairing ID', async () => {
  const binding = '45'.repeat(32);
  const { a, b, retainedFailure, writes } = await fixture({
    senderBinding: binding, recipientBinding: binding,
  });
  await verifyBoth(a, b);
  await a.exchangeQr();
  retainedFailure.add('recipient-receipt');
  await assert.rejects(b.exchangeQr(), /response lost/);
  assert.equal(b.root, null);
  await b.exchangeQr();
  const receipts = writes.filter(item => item.slot === 'recipient-receipt');
  assert.equal(receipts.length, 2);
  assert.deepEqual(receipts[0], receipts[1]);
  assert.equal(await a.finishSender(), true);
  assert.equal(await b.finishRecipient(), true);
  assert.match(a.confirmedPairingId, /^[a-f0-9]{64}$/);
  assert.equal(a.confirmedPairingId, b.confirmedPairingId);
});

test('expired or mismatched relay approval yields no QR or key', async () => {
  const { a, b, entries, code, setClock } = await fixture();
  await verifyBoth(a, b);
  await a.exchangeQr();
  const route = code.split('.')[1];
  const stored = entries.get(route + 'sender-qr');
  entries.set(route + 'sender-qr', { ...stored, sender: 'wrong-pair' });
  await assert.rejects(b.exchangeQr(), /context mismatch/);
  assert.equal(b.root, null);
  setClock(Number(code.split('.')[3]));
  await assert.rejects(a.finishSender(), /expired/);
});

test('relay must be a distinct HTTPS origin, and calls omit cookies', async () => {
  let sent;
  const options = {
    siteOrigin: 'https://nulladit.example',
    messageOrigin: 'https://messages.example',
    request: async (url, init) => {
      sent = { url, init };
      return new Response('', { status: 200 });
    },
  };
  for (const same of [options.siteOrigin, options.messageOrigin, 'http://other.example']) {
    assert.throws(() => new ContactSealRelay(same, options), /distinct HTTPS/);
  }
  const relay = new ContactSealRelay('https://contacts.example', options);
  await relay.put('opaque-route', 'sender-qr', { ciphertext: 'sealed' });
  assert.equal(sent.url, 'https://contacts.example/v1/contact-seal/write');
  assert.equal(sent.init.credentials, 'omit');
  assert.equal(sent.init.referrerPolicy, 'no-referrer');
});
