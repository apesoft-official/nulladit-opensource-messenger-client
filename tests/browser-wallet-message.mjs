// Offline browser contract test. Use the Playwright and ethers versions from browser-checks.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve, sep } from 'node:path';
import { Wallet, verifyMessage } from 'ethers';
import { chromium, firefox, webkit } from 'playwright';

const engine = process.env.NULLADIT_TEST_BROWSER || 'chromium';
const browser = await {chromium, firefox, webkit}[engine].launch();
const page = await browser.newPage({ viewport: {width: 393, height: 658}, hasTouch: true,
  isMobile: engine !== 'firefox' });
page.setDefaultTimeout(8000);
const root = resolve('dist');
const wallet = Wallet.createRandom();
const messages = [];
const prompts = [];
let cancel = true, confirmed = true;
await page.exposeFunction('approveFixture', async text => {
  prompts.push(text);
  return cancel ? null : wallet.signMessage(text);
});
await page.route('**/*', route => {
  const request = route.request(), url = new URL(request.url());
  if (url.origin === 'https://layout.test') {
    const path = resolve(root, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
    return path.startsWith(root + sep) ? route.fulfill({ path }) : route.abort();
  }
  if (url.pathname !== '/submit') return route.abort();
  const headers = { 'Access-Control-Allow-Origin': 'https://layout.test',
    'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Allow-Credentials': 'true' };
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  messages.push(request.postDataJSON());
  return route.fulfill({ headers, json: confirmed ? {accepted: true, index: 0} : {accepted: false} });
});

try {
  await page.goto('https://layout.test/?client=1');
  await page.locator('.auth-page').waitFor();
  const key = await page.evaluate(async wallet => {
    const {accountSnapshotView, bindAccountSnapshot} = await import('/src/account-snapshot.js');
    const {generateIdentity, exportPublicKeys, decryptMessage} = await import('/src/crypto.js');
    const {decodeBody} = await import('/src/message-order.js');
    const keys = await generateIdentity();
    const peer = {identity: 'sample-loon', mutual: true,
      encryption_public: (await exportPublicKeys(keys)).encryption_public};
    const state = {tab: 'messages', wallet, sessionWallet: wallet, walletOnly: true,
      session: 'a'.repeat(64), identity: 'demo', sessionExpires: Math.floor(Date.now()/1000) + 500,
      walletProvider: { request: async ({method, params}) => {
        if (method === 'eth_accounts') return [wallet];
        if (method === 'eth_chainId') return '0x144';
        if (method === 'eth_blockNumber') return '0x345';
        if (method === 'personal_sign') {
          const signature = await window.approveFixture(params[0]);
          if (window.changeAccount) state.wallet = '';
          if (!signature) throw Error('Cancelled');
          return signature;
        }
        throw Error('Unexpected provider request');
      }}};
    const snapshot = state.accountSnapshot = {token: state.session, contacts: [peer],
      encryptedMessages: [{sender: peer.identity}]};
    window.fixture = { state, peer, snapshot, read: async envelope =>
      decodeBody(await decryptMessage(keys.encryption.privateKey, envelope)),
      render() {
        document.querySelector('#app').innerHTML = accountSnapshotView(state, String);
        bindAccountSnapshot(state, window.fixture.render, async token => token === state.session);
      }};
    window.fixture.render();
    return peer.encryption_public;
  }, wallet.address);
  const button = page.locator('#wallet-composer button'), input = page.locator('#wallet-composer input');
  const approve = page.getByText('Continue to wallet');
  const status = page.locator('#wallet-send-status');
  assert.equal(await button.count(), 0);
  await page.evaluate(() => {
    fixture.snapshot.sendAuthorization = 'wallet-chat-session-v1';
    fixture.peer.mutual = false;
    fixture.render();
  });
  assert.equal(await button.count(), 0);
  await page.evaluate(() => { fixture.peer.mutual = true; fixture.render(); });
  await input.fill('z'.repeat(501));
  await button.click();
  assert.match(await status.innerText(), /500 characters/);
  const text = '<test>' + '🦆'.repeat(494);
  await input.clear();
  await input.fill(text);
  assert.equal(Array.from(await input.inputValue()).length,500);
  await button.click();
  const field = page.getByLabel('Contact public encryption key');
  await field.fill('wrong');
  await approve.click();
  await page.getByText(/Key mismatch/).waitFor();
  assert.equal(prompts.length, 0);
  await field.fill(key);
  await approve.click();
  await page.getByText(/cancelled or expired/).waitFor();
  assert.equal(await input.inputValue(), text);
  assert.equal(messages.length, 0);
  cancel = false;
  await button.click();
  await field.fill(key);
  const code = await page.locator('dialog.wallet-send-review strong').textContent();
  await approve.click();
  await page.locator('.message.mine .bubble').waitFor();
  assert.equal(await page.locator('.message.mine .bubble').textContent(), text);
  assert.equal(await page.getByText('Encrypted message · device key required').count(), 1);
  assert.equal(await input.inputValue(), '');
  assert.equal(messages.length, 1);
  assert.equal(prompts.length, 2);
  const {signed, wallet_send: proof, session_token: token} = messages[0];
  const e = signed.envelope;
  const fields = ['wallet-chat-session-v1', token, e.sender, proof.expires, proof.device_public];
  const digest = createHash('sha256').update(JSON.stringify(fields)).digest('hex');
  assert.equal(code, digest.slice(0,12));
  assert.match(prompts[1], /Activate chat on this device/);
  assert.ok(prompts[1].endsWith('Session commitment: ' + digest));
  assert.equal(verifyMessage(prompts[1], proof.signature), wallet.address);
  for (const privateValue of [token, key, text, e.sender, e.recipient]) assert.ok(!prompts[1].includes(privateValue));
  assert.ok(!JSON.stringify(messages).includes(text));
  const body = await page.evaluate(e => fixture.read(e), e);
  assert.equal(body.text, text);
  assert.equal(body.order.height, 0x345);
  assert.ok(await page.evaluate(text => !JSON.stringify([localStorage, sessionStorage]).includes(text), text));
  // Inbox refresh can replace both snapshot and DOM without changing the login.
  await page.evaluate(() => {
    fixture.state.accountSnapshot = {...fixture.snapshot};
    fixture.render();
  });
  await input.fill('Second message');
  await button.click();
  await page.getByText('Second message').waitFor();
  assert.equal(prompts.length, 2); // One cancelled prompt and one actual signature.
  assert.equal(messages.length, 2);
  assert.deepEqual(messages[1].wallet_send, proof);
  assert.notEqual(messages[1].signed.signature, signed.signature);
  assert.equal((await page.evaluate(e => fixture.read(e), messages[1].signed.envelope)).text, 'Second message');
  await page.evaluate(() => {
    fixture.state.accountSnapshot.contacts.push({...fixture.peer, identity: 'second-friend'});
    fixture.render();
  });
  await page.locator('[data-snapshot-peer="second-friend"]').click();
  await input.fill('Different approved contact');
  await button.click();
  await field.fill(key);
  await page.getByText('Verify and send').click();
  await page.getByText('Different approved contact').waitFor();
  assert.equal(prompts.length, 2);
  assert.equal(messages.length, 3);
  assert.equal(messages[2].signed.envelope.recipient, 'second-friend');
  assert.deepEqual(messages[2].wallet_send, proof);
  confirmed = false;
  await input.fill('Keep this draft');
  await button.click();
  await page.getByText(/Acceptance unknown/).waitFor();
  assert.equal(await input.inputValue(), 'Keep this draft');
  assert.equal(await page.locator('.message.mine').count(), 1);
  assert.equal(prompts.length, 2);
  assert.equal(messages.length, 4);
  // Expiry rejects the old form. A new session cannot inherit activation.
  await page.evaluate(() => { fixture.state.sessionExpires = 1; });
  await button.click();
  await page.getByText(/Session changed/).waitFor();
  assert.equal(messages.length, 4);
  await page.evaluate(() => {
    const state = fixture.state;
    state.session = 'b'.repeat(64);
    state.sessionExpires = Math.floor(Date.now()/1000) + 600;
    state.accountSnapshot = {...fixture.snapshot, token: state.session};
    window.changeAccount = true;
    fixture.render();
  });
  assert.equal(await input.inputValue(), '');
  await input.fill('Fresh session');
  await button.click();
  await field.fill(key);
  await approve.click();
  await page.getByText(/cancelled or expired/).waitFor();
  assert.equal(messages.length, 4);
  assert.equal(prompts.length, 3);
  assert.equal(await input.inputValue(), 'Fresh session');
  console.log(engine, 'PASS: one activation, multiple contacts, key verification, locked history, expiry and wallet changes');
} finally {
  await browser.close();
}
