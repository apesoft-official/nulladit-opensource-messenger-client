// Serve the built site on 127.0.0.1:4193 (or NULLADIT_TEST_PORT).
// All gateway responses, provider calls and credentials are disposable fixtures.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chromium, firefox, webkit } from 'playwright';
import { Wallet, verifyMessage } from 'ethers';

const origin = 'http://127.0.0.1:' + Number(process.env.NULLADIT_TEST_PORT || 4193);
const registrar = '0x18918563bf8876db7951321ee5ef7318d8685706';
const candidate = 'Misty Harbour 3672';
const fresh = () => randomBytes(32).toString('hex');
const headers = {
  'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type',
};

function challenge(kind, wallet) {
  const nonce = fresh(), expires = Math.floor(Date.now() / 1000) + 120;
  const intent = kind === 'setup' ? [
    'Action: Start NULLADIT account setup',
    'Purpose: Open a short-lived setup session so you can choose a messaging account name.',
    'What this approves: Temporary authorization to continue account setup for this wallet.',
    'What this does not do: This request alone does not create an account, lock a name, send a blockchain transaction, transfer funds, or approve tokens.',
    'Review: Approve only if you opened https://nulladit.org and chose Create account.',
    'Origin: https://nulladit.org',
  ] : [
    'Action: Sign in to an existing NULLADIT messaging account',
    'Purpose: Unlock this browser session so you can use NULLADIT messaging with this existing account.',
    'What this approves: A temporary messaging login session for this account.',
    'What this does not do: It does not send a blockchain transaction, transfer funds, approve tokens, create an account, or decrypt messages by itself.',
    'Review: Approve only if you opened https://nulladit.org and started messaging sign-in.',
    'Origin: https://nulladit.org',
    'Account: Existing account linked to this wallet',
  ];
  return { nonce, expires, message: [
    'NULLADIT — Wallet Access Request', ...intent, 'Wallet: ' + wallet,
    'Network: ZKsync Era Mainnet (Chain ID: 324)', 'Nonce: ' + nonce,
    'Expires (UTC): ' + new Date(expires * 1000).toISOString(),
  ].join('\n') };
}

async function run(browser, disconnectChain) {
  const wallet = Wallet.createRandom(), address = wallet.address;
  const key = ['nulladit-registration', 324, registrar, address.toLowerCase()].join(':');
  const hash = '0x' + fresh(), setup = fresh(), offer = fresh();
  const actions = [], signatures = [], errors = [];
  const page = await browser.newPage({ serviceWorkers: 'block' });
  page.setDefaultTimeout(6000);
  page.on('pageerror', () => errors.push('page error'));
  const saved = () => page.evaluate(key => localStorage.getItem(key), key);
  let loginChallenge, setupChallenge;
  await page.exposeFunction('signFixture', async (message, signer) => {
    assert.equal(signer.toLowerCase(), address.toLowerCase());
    if (message.startsWith('NULLADIT — View saved registration\n')) signatures.push('receipt');
    else if (message === loginChallenge?.message) signatures.push('login');
    else if (message === setupChallenge?.message) signatures.push('setup');
    else throw Error('Unexpected signature');
    return wallet.signMessage(message);
  });
  await page.addInitScript(({ key, hash, address, registrar }) => {
    localStorage.setItem(key, hash);
    window.payments = 0;
    window.accountReads = 0;
    window.readFailures = 0;
    window.currentAccount = address;
    window.ethereum = {
      isMetaMask: true, on() {},
      async request({ method, params }) {
        switch (method) {
          case 'wallet_requestPermissions': return [{ parentCapability: 'eth_accounts' }];
          case 'eth_chainId':
            if (window.disconnectedChain) throw Object.assign(Error('Network disconnected'), { code: 4901 });
            return '0x144';
          case 'eth_requestAccounts': return [window.currentAccount];
          case 'eth_accounts':
            window.accountReads++;
            if (window.transientFailure) {
              window.readFailures++;
              throw Error('Provider temporarily unavailable');
            }
            return [window.currentAccount];
          case 'personal_sign': return window.signFixture(...params);
          case 'eth_getBalance': return '0x0';
          case 'eth_getTransactionReceipt':
            if (params[0] !== hash) throw Error('Unrecognized receipt');
            return { transactionHash: hash, from: address, to: registrar, status: '0x1', blockNumber: '0x123' };
          case 'eth_call':
            if (params[0].to.toLowerCase() === registrar &&
                params[0].data === '0x38463969' + address.slice(2).toLowerCase().padStart(64, '0')) {
              return '0x' + '1'.padStart(64, '0');
            }
            break;
          case 'eth_sendTransaction': window.payments++;
        }
        throw Error('Unexpected wallet method');
      },
    };
  }, { key, hash, address, registrar });

  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (url.origin === origin) return route.continue();
    if (url.origin !== 'https://node.nulladit.org') return route.abort();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const reply = (json, status = 200) => route.fulfill({ json, status, headers });
    const reject = () => reply({ error: 'Request rejected' }, 403);
    const body = req.method() === 'POST' ? req.postDataJSON() : {};
    const expires = Math.floor(Date.now() / 1000) + 120;
    if (/^\/(wallet|setup)\//.test(path)) actions.push(path);
    try {
      switch (path) {
        case '/health': return reply({ messaging_registration: 'era-permanent-v1' });
        case '/wallet/login/challenge':
          assert.deepEqual(body, { wallet: address });
          loginChallenge = challenge('login', address);
          return reply(loginChallenge);
        case '/setup/challenge':
          assert.deepEqual(body, { wallet: address, chain_id: 324 });
          setupChallenge = challenge('setup', address);
          return reply(setupChallenge);
        case '/setup/authenticate':
          assert.equal(body.nonce, setupChallenge.nonce);
          assert.equal(verifyMessage(setupChallenge.message, body.signature), address);
          return reply({ token: setup, wallet: address, expires, messaging_registrar: registrar });
        case '/setup/name':
          assert.deepEqual(body, { token: setup });
          return reply({ offer_token: offer, network_name: candidate, expires_at: expires, locked: false,
            messaging_registration: 'era-permanent-v1', registration_accepted: true });
        case '/setup/logout':
          assert.deepEqual(body, { token: setup });
          return reply({ revoked: true });
        case '/wallet/login':
          assert.equal(body.wallet, address);
          assert.equal(body.nonce, loginChallenge.nonce);
          assert.equal(verifyMessage(loginChallenge.message, body.signature), address);
          assert.equal(await saved(), hash);
          return reject(); // Paid, still waiting to reserve a name.
        default: return reply({}, 404);
      }
    } catch {
      errors.push('Invalid fixture request');
      return reject();
    }
  });

  try {
    await page.goto(origin + '/?client=1');
    await page.locator('#wallet-choice').selectOption('metamask');
    await page.locator('#age-confirmation').check();
    await page.locator('#connect-and-authenticate').click();
    const signIn = page.locator('#connect-node:enabled');
    const finish = page.locator('#create-messaging-account');
    await signIn.waitFor();
    assert.equal(await saved(), hash);
    assert.deepEqual(actions, []);
    assert.deepEqual(signatures, ['receipt']);
    await signIn.click();
    await finish.click();
    const choice = page.getByRole('heading', { name: candidate, exact: true });
    const use = page.locator('#lock-setup-name:enabled');
    await choice.waitFor();
    await use.waitFor();
    const expected = ['/wallet/login/challenge', '/wallet/login', '/setup/challenge', '/setup/authenticate', '/setup/name'];
    const unchanged = async step => {
      assert.equal(await choice.isVisible(), true, 'Name chooser lost after ' + step);
      assert.deepEqual(actions, expected);
      assert.deepEqual(signatures, ['receipt', 'login', 'setup']);
      assert.equal(await page.evaluate(() => window.payments), 0);
      assert.equal(await saved(), hash);
      assert.deepEqual(errors, []);
      console.log('PASS paid name retained after', step);
    };
    await unchanged('setup');
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await unchanged('window blur');
    await page.evaluate(() => document.documentElement.dispatchEvent(
      new PointerEvent('pointerleave', { pointerType: 'mouse', relatedTarget: null })));
    await unchanged('pointer exit');
    const visible = hidden => page.evaluate(hidden => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: hidden ? 'hidden' : 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    await visible(true);
    await unchanged('tab hidden');
    await visible(false);
    await page.evaluate(() => {
      window.transientFailure = true;
      window.dispatchEvent(new Event('focus'));
    });
    await page.waitForFunction(() => window.readFailures > 0);
    await unchanged('temporary provider error');
    const before = await page.evaluate(() => {
      window.transientFailure = false;
      const reads = window.accountReads;
      window.dispatchEvent(new Event('focus'));
      return reads;
    });
    // Wait through at least one scheduled account check after the focus check.
    await page.waitForFunction(n => window.accountReads >= n + 2, before);
    await use.waitFor();
    await unchanged('wallet recheck and polling');
    await Promise.all([
      page.waitForRequest(req => new URL(req.url()).pathname === '/setup/logout'),
      page.evaluate(disconnectChain => {
        if (disconnectChain) window.disconnectedChain = true;
        else window.currentAccount = '0x' + '2'.repeat(40);
        window.dispatchEvent(new Event('focus'));
      }, disconnectChain),
    ]);
    await page.locator('#connect-and-authenticate').waitFor();
    assert.equal(await choice.count(), 0);
    assert.deepEqual(actions, [...expected, '/setup/logout']);
    assert.deepEqual(signatures, ['receipt', 'login', 'setup']);
    assert.equal(await saved(), hash);
    assert.equal(await page.evaluate(() => window.payments), 0);
    assert.deepEqual(errors, []);
    console.log('PASS', disconnectChain ? 'chain disconnection' : 'changed wallet', 'invalidated setup on focus');
  } finally { await page.close(); }
}

const browser = await ({ chromium, firefox, webkit }[process.env.NULLADIT_TEST_BROWSER || 'chromium']).launch();
try { await run(browser, false); await run(browser, true); } finally { await browser.close(); }
