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
    fixture.snapshot.sendAuthorization = 'wallet-envelope-v1';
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
  const fields = ['wallet-envelope-v1', token, proof.expires, key, proof.device_public, e.version,
    e.sender, e.recipient, e.ephemeral_public, e.nonce, e.ciphertext, signed.signature];
  const digest = createHash('sha256').update(JSON.stringify(fields)).digest('hex');
  assert.equal(code, digest.slice(0,12));
  assert.ok(prompts[1].endsWith('Envelope: ' + digest));
  assert.equal(verifyMessage(prompts[1], proof.signature), wallet.address);
  for (const privateValue of [token, key, text, e.sender, e.recipient]) assert.ok(!prompts[1].includes(privateValue));
  assert.ok(!JSON.stringify(messages).includes(text));
  const body = await page.evaluate(e => fixture.read(e), e);
  assert.equal(body.text, text);
  assert.equal(body.order.height, 0x345);
  assert.ok(await page.evaluate(text => !JSON.stringify([localStorage, sessionStorage]).includes(text), text));
  confirmed = false;
  await input.fill('Keep this draft');
  await button.click();
  await approve.click();
  await page.getByText(/Acceptance unknown/).waitFor();
  assert.equal(await input.inputValue(), 'Keep this draft');
  assert.equal(await page.locator('.message.mine').count(), 1);
  await page.evaluate(() => { window.changeAccount = true; });
  await button.click();
  await approve.click();
  await page.getByText(/cancelled or expired/).waitFor();
  assert.equal(messages.length, 2);
  assert.equal(await input.inputValue(), 'Keep this draft');
  console.log(engine, 'PASS: consent, contact key verification, recipient decryption, locked history, cancellation, ambiguous response and account change');
} finally {
  await browser.close();
}
