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
  if (url.origin === 'https://nulladit-opensource.pages.dev') {
    const path = resolve(root, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
    return path.startsWith(root + sep) ? route.fulfill({ path }) : route.abort();
  }
  if (url.pathname !== '/submit') return route.abort();
  const headers = { 'Access-Control-Allow-Origin': 'https://nulladit-opensource.pages.dev',
    'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Allow-Credentials': 'true' };
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  messages.push(request.postDataJSON());
  return route.fulfill({ headers, json: confirmed ? {accepted: true, index: 0} : {accepted: false} });
});

try {
  await page.goto('https://nulladit-opensource.pages.dev/?client=1');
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
          if (window.changeKey) peer.encryption_public = btoa('r'.repeat(32));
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
  const verify = page.locator('.wallet-peer-check');
  const remember = page.getByRole('button', {name: 'Keys match · remember here'});
  const once = page.getByRole('button', {name: 'Keys match · this session only'});
  const status = page.locator('#wallet-send-status');
  assert.equal(await button.count(), 0);
  await page.evaluate(() => {
    fixture.snapshot.sendAuthorization = 'wallet-chat-session-v1';
    fixture.peer.mutual = false;
    fixture.render();
  });
  assert.equal(await button.count(), 0);
  await page.evaluate(() => { fixture.peer.mutual = true; fixture.render(); });
  // No verified key on this browser. Neither pressing Enter nor a programmatic
  // form submit may authorize the gateway key without an independent check.
  await input.fill('Check before sending');
  await input.press('Enter');
  await input.evaluate(el => el.form.requestSubmit());
  assert.equal(await button.isDisabled(), true);
  assert.equal(prompts.length, 0);
  assert.equal(messages.length, 0);
  assert.equal(await page.locator('dialog.wallet-send-review, [aria-label="Contact public encryption key"]').count(), 0);
  await verify.locator('summary').click();
  const groups = (await verify.locator('code').textContent()).split(' ');
  assert.equal(groups.length, 11);
  assert.equal(groups.join(''), key);
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes(fixture.peer.encryption_public)), false);
  await remember.click();
  await page.getByText(/Sign once for all mutual contacts/).waitFor();
  assert.equal(await input.inputValue(), 'Check before sending');
  assert.equal(prompts.length, 0);
  assert.equal(messages.length, 0);
  await input.fill('z'.repeat(501));
  await button.click();
  assert.match(await status.innerText(), /500 characters/);
  const text = '<test>' + '🦆'.repeat(494);
  await input.clear();
  await input.fill(text);
  assert.equal(Array.from(await input.inputValue()).length,500);
  await button.click();
  await page.getByText(/cancelled or expired/).waitFor();
  assert.equal(await input.inputValue(), text);
  assert.equal(messages.length, 0);
  cancel = false;
  // Reopen the same peer. The draft and verification survive snapshot refresh.
  await page.evaluate(() => { fixture.state.accountSnapshot = {...fixture.snapshot}; fixture.render(); });
  assert.equal(await input.inputValue(), text);
  assert.equal(await verify.isVisible(), false);
  await input.fill('Ready');
  await input.fill(text);
  await page.getByText(/Sign once for all mutual contacts/).waitFor();
  const code = (await status.textContent()).match(/Check ([0-9a-f]{12})/)[1];
  await button.evaluate(button => { button.click(); button.form.requestSubmit(); });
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
  assert.equal(prompts[1].split('\n')[1], 'https://nulladit-opensource.pages.dev | ZKsync Era (324)');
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
  assert.equal(await button.isDisabled(), true);
  await verify.locator('summary').click();
  await once.click();
  assert.equal(messages.length, 2);
  await button.click();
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
    fixture.state.accountSnapshot.selected = fixture.peer.identity;
    window.changeAccount = true;
    fixture.render();
  });
  assert.equal(await input.inputValue(), '');
  await input.fill('Fresh session');
  await button.click();
  await page.getByText(/cancelled or expired/).waitFor();
  assert.equal(messages.length, 4);
  assert.equal(prompts.length, 3);
  assert.equal(await input.inputValue(), 'Fresh session');
  // Stored comparisons last across logins, session comparisons do not.
  await page.evaluate(wallet => {
    fixture.state.wallet = wallet;
    fixture.state.accountSnapshot.selected = 'second-friend';
    fixture.render();
  }, wallet.address);
  assert.equal(await button.isDisabled(), true);
  assert.equal(await verify.isVisible(), true);
  await page.evaluate(() => {
    fixture.state.accountSnapshot.selected = fixture.peer.identity;
    fixture.peer.encryption_public = btoa('z'.repeat(32));
    fixture.render();
  });
  await page.getByText(/Contact key changed/).waitFor();
  assert.equal(await verify.isVisible(), false);
  assert.equal(await button.isDisabled(), true);
  assert.equal(prompts.length, 3);
  assert.equal(messages.length, 4);
  // Reproduce the existing Whitelist path independently of wallet-only storage.
  await page.evaluate(async key => {
    const {state, peer} = fixture;
    const {messengerView} = await import('/src/messenger.js');
    const origin = new URL(window.NULLADIT_CONFIG.nodeUrl).origin;
    const scope = 'nulladit:verified-contacts:v1:' + origin + ':324:' + state.wallet.toLowerCase() + ':' + state.identity;
    localStorage.clear();
    localStorage.setItem(scope, JSON.stringify([[peer.identity, key]]));
    peer.encryption_public = key;
    state.session = 'c'.repeat(64);
    state.accountSnapshot.token = state.session;
    state.tab = 'contacts';
    document.querySelector('#app').innerHTML = messengerView(state, String);
    window.changeAccount = false;
  }, key);
  assert.equal((await page.locator('.saved-contact-key code').textContent()).replaceAll(' ', ''), key);
  await page.evaluate(() => { fixture.state.tab = 'messages'; fixture.render(); });
  await page.getByText(/Sign once for all mutual contacts/).waitFor();
  assert.equal(await verify.isVisible(), false);
  confirmed = true;
  await input.fill('Direct from Whitelist');
  await button.click();
  await page.getByText('Direct from Whitelist').waitFor();
  assert.equal(messages.length, 5);
  assert.equal(prompts.length, 4);
  assert.equal((await page.evaluate(e => fixture.read(e), messages.at(-1).signed.envelope)).text, 'Direct from Whitelist');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await page.evaluate(() => {
    fixture.state.session = 'd'.repeat(64);
    fixture.state.accountSnapshot.token = fixture.state.session;
    window.changeKey = true;
    fixture.render();
  });
  await input.fill('Keep if the contact changes during approval');
  await button.click();
  await page.getByText(/Contact key changed/).waitFor();
  assert.equal(messages.length, 5);
  assert.equal(await input.inputValue(), 'Keep if the contact changes during approval');
  assert.equal(await button.isDisabled(), true);
  console.log(engine, 'PASS: direct send, one signature, no paste, scoped verification, no double submit, draft recovery and changed keys');
} finally {
  await browser.close();
}
