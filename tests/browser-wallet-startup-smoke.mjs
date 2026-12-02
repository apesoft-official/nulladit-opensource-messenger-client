import { chromium } from 'playwright';
import { Wallet, verifyMessage } from 'ethers';
import assert from 'node:assert/strict';

const kind = process.env.NULLADIT_TEST_WALLET || 'metamask';
assert.ok(['metamask', 'coinbase'].includes(kind));

async function runStartupFlow({ remembered }) {
  const wallet = Wallet.createRandom();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  const localSignatures = [];
  const gatewayAttempts = [];

  page.on('pageerror', error => errors.push(error.message));

  await page.exposeFunction('testSign', async (message, address) => {
    assert.equal(address.toLowerCase(), wallet.address.toLowerCase());
    localSignatures.push({ message, signature: await wallet.signMessage(message) });
    return localSignatures.at(-1).signature;
  });

  await page.addInitScript(({ address, selectedKind, rememberedChoice }) => {
    if (rememberedChoice) localStorage.setItem('nulladit.wallet-kind', selectedKind);
    const events = {};
    window.__walletCounters = { selected: 0, wrong: 0, permissions: 0 };
    const selected = {
      isMetaMask: selectedKind === 'metamask',
      isCoinbaseWallet: selectedKind === 'coinbase',
      on: (name, fn) => { events[name] = fn; },
      request: async ({ method, params }) => {
        if (method === 'wallet_requestPermissions') {
          window.__walletCounters.permissions++;
          if (selectedKind !== 'metamask' || !params?.[0]?.eth_accounts) throw new Error('Unexpected account picker');
          return [{ parentCapability: 'eth_accounts' }];
        }
        if (method === 'eth_chainId') return '0x144';
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') {
          window.__walletCounters.selected++;
          return [address];
        }
        if (method === 'eth_call' && params[0].data.startsWith('0x38463969')) return '0x'+'1'.padStart(64,'0');
        if (method === 'personal_sign') return window.testSign(...params);
        throw new Error('Unexpected selected wallet method: ' + method);
      }
    };
    const wrong = {
      isMetaMask: selectedKind === 'coinbase',
      isCoinbaseWallet: selectedKind === 'metamask',
      on: () => {},
      request: async () => { window.__walletCounters.wrong++; throw new Error('Wrong provider selected'); }
    };
    window.ethereum = { providers: [wrong, selected], request: wrong.request };
  }, { address: wallet.address, selectedKind: kind, rememberedChoice: remembered });

  await page.route('http://127.0.0.1:8765/health', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ service: 'NULLADIT', status: 'local', node: 'a'.repeat(64) })
  }));

  await page.route('https://node.nulladit.org/**', async route => {
    const request = route.request();
    const headers = {
      'Access-Control-Allow-Origin': 'http://127.0.0.1:8765',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type'
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers });
      return;
    }
    gatewayAttempts.push(new URL(request.url()).pathname);
    await route.fulfill({
      status: 503,
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'test gateway unavailable' })
    });
  });

  try {
    await page.goto('http://127.0.0.1:8765/?client=1');
    assert.equal(await page.locator('#connect-and-authenticate').isDisabled(), true);
    await page.locator('#wallet-choice').selectOption(kind);
    await page.locator('#age-confirmation').check();
    await page.locator('#connect-and-authenticate').click();
    await page.getByText(/Messaging sign-in incomplete:/).waitFor({ timeout: 10000 });
    assert.equal(gatewayAttempts.includes('/wallet/login/challenge'), true,
      'initial wallet connection must attempt challenge-bound sign-in');
    assert.equal(await page.locator('#connect-node').innerText(), 'Retry message sign-in',
      'gateway failure must expose a retry action, not imply an authenticated session');
    assert.equal(localSignatures.length, 0, 'no signature is requested without a valid server challenge');

    for (const tab of ['messages','contacts','my-node']) assert.equal(await page.locator('[data-tab="'+tab+'"]').count(), 1);
    assert.equal(localSignatures.length, 0, 'gateway outage must not trigger a local-only signature');
    const counters = await page.evaluate(() => window.__walletCounters);
    assert.equal(counters.selected >= 2, true, 'selected provider should supply account reads');
    assert.equal(counters.wrong, 0, 'injected competing wallet must not receive requests');
    assert.equal(counters.permissions, kind === 'metamask' ? 1 : 0, 'only MetaMask opens the account picker');
    assert.deepEqual(gatewayAttempts, ['/bootstrap/v1/key','/bootstrap/v1/catalog','/wallet/login/challenge'], 'bootstrap discovery must not trigger automatic setup');
    assert.equal(await page.locator('#create-messaging-account').count(),0);
    assert.deepEqual(errors, []);
    console.log(`PASS startup wallet flow: wallet=${kind}, remembered=${remembered}, no signature without a gateway challenge, gateway failure stayed fail-closed`);
  } catch (error) {
    console.error('UI state:', await page.locator('body').innerText());
    console.error('Errors:', errors);
    throw error;
  } finally {
    await browser.close();
  }
}

await runStartupFlow({ remembered: true });
await runStartupFlow({ remembered: false });
