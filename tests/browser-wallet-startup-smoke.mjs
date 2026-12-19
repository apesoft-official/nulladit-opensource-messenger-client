import { chromium } from 'playwright';
import { getBytes, id, Wallet, verifyMessage } from 'ethers';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

const kind = process.env.NULLADIT_TEST_WALLET || 'metamask';
assert.ok(['metamask', 'coinbase', 'phantom'].includes(kind));

// Run inside a synthetic wallet-only session. Hold the final reads until after sign-out.
async function checkAccountRefresh(page) {
  await page.locator('[data-snapshot-peer="fixture-peer"]').waitFor();
  await page.locator('.chat-body .bubble').waitFor();
  await page.clock.install();
  await page.evaluate(() => {
    const original = window.fetch;
    const reads = window.accountReads = { paths: [], held: [], limit: true, hold: false };
    window.fetch = async (url, options) => {
      const path = new URL(url, location.href).pathname;
      if (!['/contacts', '/inbox'].includes(path)) return original(url, options);
      reads.paths.push(path);
      if (path === '/contacts' && reads.limit) {
        return Response.json({}, { status: 429, headers: { 'Retry-After': '10' } });
      }
      if (reads.hold && (path === '/inbox' || reads.held.length)) {
        await new Promise(resolve => reads.held.push({ signal: options.signal, resolve }));
      }
      return Response.json(path === '/contacts'
        ? { identity: 'test-account', contacts: [{ identity: 'fixture-peer', mutual: true }] }
        : { identity: 'test-account', messages: [{ sender: 'fixture-peer' }] });
    };
  });
  const tab = name => page.locator('[data-tab="' + name + '"]').click();
  await tab('contacts');
  await page.locator('#add-contact-details > summary').click();
  await page.locator('#contact-device-note').waitFor();
  const form = page.locator('#contact-form');
  await form.getByRole('button', {name: 'Save on this device only', exact: true}).waitFor();
  assert.equal(await page.locator('#contact-device').count(), 0);
  assert.equal(await form.getByRole('button', {name: 'Approve contact'}).count(), 0);
  await form.locator('[name=identity]').fill('new-peer');
  await form.locator('[name=key]').fill('eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHg=');
  await form.locator('[name=verified]').check();
  await form.locator('button').click();
  await page.getByText(/new-peer · Saved here/).waitFor();
  await page.getByText('Saved on this device only. No approval was sent.', {exact:true}).waitFor();
  assert.equal(await page.locator('#withdraw-contact').count(), 0);
  await page.getByRole('button', {name:'Open chat with fixture-peer'}).click();
  await page.locator('[data-snapshot-peer="fixture-peer"][aria-pressed=true]').waitFor();
  assert.deepEqual(await page.evaluate(() => accountReads.paths), []);
  await tab('contacts');
  await page.getByText('Browser-local pending contacts', {exact:true}).click();
  await page.locator('#add-contact-details > summary').click();
  const card = page.getByLabel('Contact details for new-peer');
  const value = await card.inputValue();
  assert.equal(value, 'new-peer ' + btoa('x'.repeat(32)));
  await form.locator('[name=verified]').check();
  await form.locator('[name=identity]').evaluate((input, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    input.dispatchEvent(new ClipboardEvent('paste', {clipboardData, bubbles:true, cancelable:true}));
  }, value);
  assert.equal(await form.locator('[name=verified]').isChecked(), false);
  assert.equal(await form.locator('[name=identity]').inputValue(), 'new-peer');
  assert.equal(await form.locator('[name=key]').inputValue(), btoa('x'.repeat(32)));
  await page.getByRole('button', {name:'Remove local entry'}).click();
  assert.equal(await card.count(), 0);
  await page.locator('#refresh-approvals').click();
  await page.getByText(/Contact approvals are rate-limited/).waitFor();
  await tab('messages');
  await page.locator('#refresh-account-snapshot').click();
  await page.locator('[role=alert]').filter({hasText: 'rate-limited'}).waitFor();
  assert.deepEqual(await page.evaluate(() => accountReads.paths), ['/contacts']);
  assert.equal(await page.locator('[data-snapshot-peer]').count(), 1);
  assert.equal(await page.locator('.chat-body .bubble').count(), 1);
  await tab('contacts');
  await page.clock.fastForward(10500);
  await page.getByText('Ready to refresh contact approvals.').waitFor();
  await page.evaluate(() => { accountReads.limit = false; });
  await tab('messages');
  await page.locator('#refresh-account-snapshot').click();
  await page.locator('.contact-panel [role=alert]').waitFor({ state: 'detached' });
  await tab('contacts');
  await page.locator('.approved-contact').filter({hasText:'fixture-peer'}).getByText('Mutually approved', {exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(() => accountReads.paths), ['/contacts', '/contacts', '/inbox']);
  await page.evaluate(() => { accountReads.hold = true; });
  await tab('messages');
  await page.locator('#refresh-account-snapshot').click();
  await page.waitForFunction(() => accountReads.held.length === 1);
  await tab('contacts');
  await page.locator('#refresh-approvals').click();
  await page.waitForFunction(() => accountReads.held.length === 2);
}

async function runStartupFlow({ remembered, gatewayOnline = false, wrongChain = false, registered = true, discovery = "normal", handoff = false, connectionOutcome, endSession = "accountsChanged", enrollment = false, legacyRegistration = false, missingAccount = false, finalizedRegistration = true, wallet = Wallet.createRandom() }) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  const localSignatures = [];
  const gatewayAttempts = [];
  const nonce = randomBytes(32).toString('hex');
  const token = randomBytes(32).toString('hex');
  const registry = '0x' + '3'.repeat(40);
  const txHash = '0x' + '4'.repeat(64);
  const nodeKey = Buffer.alloc(32, 5);
  const enrollmentRequests = [];
  let message;
  let expires;
  const checkRefresh = gatewayOnline && endSession === 'signOut' && kind === 'metamask';
  let eraRegistrationCheck = false;

  page.on('pageerror', error => errors.push(error.message));

  await page.exposeFunction('testSign', async (message, address) => {
    assert.equal(address.toLowerCase(), wallet.address.toLowerCase());
    const bytes = kind === 'phantom' ? getBytes(message) : message;
    localSignatures.push({ message, signature: await wallet.signMessage(bytes) });
    return localSignatures.at(-1).signature;
  });

  await page.exposeFunction('recordEnrollment', transaction => {
    assert.deepEqual(transaction, {
      from: wallet.address,
      to: registry,
      data: id('enroll(bytes32)').slice(0, 10) + nodeKey.toString('hex'),
      value: '0x0',
    });
    enrollmentRequests.push(transaction);
  });

  await page.addInitScript(({ address, selectedKind, rememberedChoice, wrongNetwork, discoveryMode, testHandoff, connectionOutcome, enrollment, txHash, legacyRegistration, finalizedRegistration }) => {
    if (rememberedChoice) localStorage.setItem('nulladit.wallet-kind', selectedKind);
    const events = {};
    window.testAccountChange = () => events.accountsChanged?.([]);
    let chainId = selectedKind === 'phantom' ? (wrongNetwork ? '0x89' : '0x1') : '0x144';
    window.testWalletEvent = (name, ...args) => {
      if (name === 'chainChanged') chainId = args[0];
      return events[name]?.(...args);
    };
    window.__walletCounters = { selected: 0, wrong: 0, permissions: 0 };
    const selected = {
      isMetaMask: selectedKind === 'metamask',
      isCoinbaseWallet: selectedKind === 'coinbase',
      isPhantom: selectedKind === 'phantom',
      on: (name, fn) => { events[name] = fn; },
      request: async ({ method, params }) => {
        if (method === 'wallet_requestPermissions') {
          window.__walletCounters.permissions++;
          if (selectedKind !== 'metamask' || !params?.[0]?.eth_accounts) throw new Error('Unexpected account picker');
          if (connectionOutcome === 'cancelled') throw Object.assign(new Error('Connection cancelled'), { code: 4001 });
          return [{ parentCapability: 'eth_accounts' }];
        }
        if (method === 'eth_chainId') {
          return chainId;
        }
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') {
          window.__walletCounters.selected++;
          if (method === 'eth_requestAccounts' && connectionOutcome === 'cancelled') throw Object.assign(new Error('Connection cancelled'), { code: 4001 });
          if (connectionOutcome === 'empty') return [];
          if (connectionOutcome === 'multiple') return [address, '0x' + '2'.repeat(40)];
          return [address];
        }
        if (method === 'eth_call' && params[0].data.startsWith('0x38463969')) {
          const registered = !legacyRegistration && (params[1] !== 'finalized' || finalizedRegistration);
          return '0x' + Number(registered).toString(16).padStart(64, '0');
        }
        if (method === 'personal_sign') return window.testSign(...params);
        // No transaction reaches a real provider; this path exists only in the disposable fixture.
        if (method === 'eth_sendTransaction' && enrollment && window.testEnrollmentOutcome) {
          await window.recordEnrollment(params[0]);
          if (window.testEnrollmentOutcome === 'cancelled') {
            throw Object.assign(new Error('Transaction cancelled'), { code: 4001 });
          }
          return window.testEnrollmentOutcome === 'submitted' ? txHash : 'invalid hash';
        }
        throw new Error('Unexpected selected wallet method: ' + method);
      }
    };
    const wrong = {
      isMetaMask: selectedKind !== 'metamask',
      isCoinbaseWallet: selectedKind === 'metamask',
      on: () => {},
      request: async () => { window.__walletCounters.wrong++; throw new Error('Wrong provider selected'); }
    };
    if (selectedKind === 'phantom') {
      window.ethereum = wrong;
      if (testHandoff) {
        window.testEraAddress = '0x' + '5'.repeat(40);
        window.testEraMethods = [];
        window.ethereum = {
          isMetaMask: true,
          request: async ({ method, params }) => {
            window.testEraMethods.push(method);
            if (method === 'wallet_requestPermissions') return [{ parentCapability: 'eth_accounts' }];
            if (method === 'eth_accounts') return [window.testEraAddress];
            if (method === 'eth_chainId') return '0x144';
            if (method === 'eth_call' && params[0].data.startsWith('0x38463969')) return '0x' + '0'.repeat(64);
            throw new Error('Unexpected MetaMask method during handoff: ' + method);
          },
        };
      }
      const announce = provider => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', {
        detail: { info: { rdns: 'app.phantom' }, provider }
      }));
      if (discoveryMode === 'solana-only') {
        window.phantom = { solana: wrong };
      } else if (discoveryMode === 'late-announce') {
        let requests = 0;
        window.addEventListener('eip6963:requestProvider', () => {
          if (++requests === 2) setTimeout(() => announce(selected), 180);
        });
      } else if (discoveryMode === 'late-injection') {
        let requests = 0;
        window.addEventListener('eip6963:requestProvider', () => {
          if (++requests === 2) {
            setTimeout(() => { window.phantom = { ethereum: selected }; }, 350);
          }
        });
      } else if (discoveryMode === 'dedicated') {
        window.addEventListener('eip6963:requestProvider', () => announce(wrong));
        window.phantom = { ethereum: selected };
      } else if (rememberedChoice) {
        window.addEventListener('eip6963:requestProvider', () => announce(selected));
      } else {
        window.phantom = { ethereum: selected };
      }
    } else {
      window.ethereum = { providers: [wrong, selected], request: wrong.request };
    }
  }, { address: wallet.address, selectedKind: kind, rememberedChoice: remembered, wrongNetwork: wrongChain, discoveryMode: discovery, testHandoff: handoff, connectionOutcome, enrollment, txHash, legacyRegistration, finalizedRegistration });

  await page.route('http://127.0.0.1:8765/health', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(enrollment ? {
      service: 'NULLADIT', status: 'local', node: 'nd-' + 'a'.repeat(64),
      contract_enforcement: true, peer_registry: registry, public_key: nodeKey.toString('base64'),
    } : { service: 'NULLADIT', status: 'local', node: 'a'.repeat(64) })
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
    const path = new URL(request.url()).pathname;
    gatewayAttempts.push(path);
    if (gatewayOnline) {
      if (path === '/wallet/login/challenge') {
        assert.deepEqual(request.postDataJSON(), legacyRegistration
          ? { wallet: wallet.address, identity: 'test-account' }
          : { wallet: wallet.address });
        if (legacyRegistration && gatewayAttempts.filter(path => path === '/wallet/login/challenge').length > 1) {
          await route.fulfill({ status: 429, headers: { ...headers, 'Retry-After': '60' }, json: {} });
          return;
        }
        if (eraRegistrationCheck || missingAccount) {
          await route.fulfill({ status: 403, headers, json: { error: 'Request rejected' } });
          return;
        }
        expires = Math.floor(Date.now() / 1000) + 120;
        message = [
          'NULLADIT — Wallet Access Request',
          'Action: Sign in to an existing NULLADIT messaging account',
          'Purpose: Unlock this browser session so you can use NULLADIT messaging with this existing account.',
          'What this approves: A temporary messaging login session for this account.',
          'What this does not do: It does not send a blockchain transaction, transfer funds, approve tokens, create an account, or decrypt messages by itself.',
          'Review: Approve only if you opened https://nulladit.org and started messaging sign-in.',
          'Origin: https://nulladit.org',
          legacyRegistration ? 'Account: test-account' : 'Account: Existing account linked to this wallet',
          `Wallet: ${wallet.address}`,
          'Network: ZKsync Era Mainnet (Chain ID: 324)',
          `Nonce: ${nonce}`,
          `Expires (UTC): ${new Date(expires * 1000).toISOString()}`,
        ].join('\n');
        await route.fulfill({ headers, json: { message, nonce, expires } });
        return;
      }
      if (path === '/wallet/login') {
        const body = request.postDataJSON();
        assert.equal(body.wallet === wallet.address && body.nonce === nonce &&
          body.signature === localSignatures[0]?.signature, true);
        assert.equal(body.identity, legacyRegistration ? 'test-account' : undefined);
        const signedMessage = kind === 'phantom'
          ? Buffer.from(getBytes(localSignatures[0].message)).toString('utf8')
          : localSignatures[0].message;
        assert.equal(signedMessage, message);
        assert.equal(verifyMessage(message, body.signature), wallet.address);
        if (!registered) {
          await route.fulfill({ status: 403, headers, json: { error: 'Request rejected' } });
          return;
        }
        await route.fulfill({ headers, json: { token, identity: 'test-account', expires } });
        return;
      }
      if (checkRefresh && (path === '/contacts' || path === '/inbox')) {
        assert.equal(request.postDataJSON().session_token, token);
        await route.fulfill({ headers, json: path === '/contacts'
          ? { identity: 'test-account', contacts: [{ identity: 'fixture-peer', mutual: true }] }
          : { identity: 'test-account', messages: [{ sender: 'fixture-peer' }] } });
        return;
      }
      if (path === '/wallet/logout') {
        assert.deepEqual(request.postDataJSON(), { token });
        await route.fulfill({ headers, json: { revoked: true } });
        return;
      }
    }
    await route.fulfill({
      status: 503,
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'test gateway unavailable' })
    });
  });

  try {
    await page.goto('http://127.0.0.1:8765/?client=1');
    assert.equal(await page.locator('#connect-and-authenticate').isDisabled(), true);
    assert.equal((await page.locator('.auth-copy').innerText()).trim(),
      'Use the browser where you set up messaging to approve new contacts and read replies.');
    assert.equal(await page.locator('#connect-node, #create-messaging-account').count(), 0);
    assert.equal(await page.locator('#wallet-choice option[value="phantom"]').innerText(), 'Phantom (no ZKsync Era support yet)');
    assert.equal(await page.locator('#wallet-choice option[value="coinbase"]').innerText(), 'Base Wallet (No Nulladit support yet)');
    if (!remembered) {
      assert.equal(await page.evaluate(() => localStorage.getItem('nulladit.wallet-kind')), null);
    }
    if (legacyRegistration) {
      await page.evaluate(async () => {
        const { generateIdentity } = await import('/src/crypto.js');
        const { saveIdentity } = await import('/src/key-storage.js');
        await saveIdentity('test-account', await generateIdentity());
      });
    }
    await page.locator('#wallet-choice').selectOption(kind);
    await page.locator('#age-confirmation').check();
    await page.locator('#connect-and-authenticate').click();
    if (missingAccount) {
      await page.getByText(/This wallet was not matched to a messaging account/).waitFor();
      const finishSetup = page.getByRole('button', {name: 'Finish account setup', exact: true});
      await finishSetup.waitFor({timeout: 5000});
      assert.equal(await page.getByRole('button', {name: 'Register this wallet', exact: true}).count(), 0);
      assert.deepEqual(gatewayAttempts.filter(path => path.startsWith('/wallet/') || path.startsWith('/setup/')),
        ['/wallet/login/challenge']);
      assert.equal(localSignatures.length, 0);
      console.log(`PASS ${kind} pending account setup uses verified Era registration and remains explicit`);
      return;
    }
    if (connectionOutcome) {
      const expected = { cancelled: /Wallet request cancelled/, empty: /Wallet did not provide a valid address/, multiple: /Choose one MetaMask account/ };
      await page.getByText(expected[connectionOutcome]).waitFor();
      assert.equal(await page.locator('#connect-and-authenticate').isEnabled(), true);
      assert.equal(localSignatures.length, 0);
      assert.ok(gatewayAttempts.every(path => !path.startsWith('/wallet/') && !path.startsWith('/setup/')));
      assert.equal(await page.evaluate(() => window.__walletCounters.wrong), 0);
      assert.deepEqual(errors, []);
      console.log(`PASS ${kind} connection ${connectionOutcome}: no signature or gateway sign-in`);
      return;
    }
    if (discovery === 'solana-only') {
      await page.getByText(/Phantom’s Ethereum provider is unavailable/).waitFor({ timeout: 10000 });
      assert.ok(!gatewayAttempts.includes('/wallet/login/challenge'));
      assert.equal(await page.evaluate(() => window.__walletCounters.wrong), 0);
      assert.equal(localSignatures.length, 0);
      console.log('PASS Solana-only Phantom stays on the Ethereum connection guidance');
      return;
    }
    if (wrongChain) {
      await page.getByText(/Select Ethereum Mainnet in Phantom/).waitFor();
      assert.ok(!gatewayAttempts.includes('/wallet/login/challenge'));
      assert.equal(localSignatures.length, 0);
      return;
    }
    if (gatewayOnline && !registered) {
      await page.getByText(/gateway could not open a NULLADIT session for this Phantom address/).waitFor();
      await page.getByText('Local wallet mode · network not authenticated').waitFor();
      await page.getByText(`Connected wallet ${wallet.address}`).waitFor();
      await page.getByRole('heading', { name: 'Messaging unavailable' }).waitFor();
      assert.equal(await page.locator('#connect-and-authenticate').count(), 0);
      assert.equal(await page.getByRole('button', { name: 'Retry message sign-in' }).isEnabled(), true);
      assert.equal(localSignatures.length, 1);
      assert.deepEqual(gatewayAttempts.filter(path => path.startsWith('/wallet/')),
        ['/wallet/login/challenge', '/wallet/login']);
      assert.equal(await page.locator('#create-messaging-account').count(), 0);
      assert.ok(gatewayAttempts.every(path => !path.startsWith('/setup/')));
      if (handoff) {
        await page.getByText(/New accounts pay Apesoft through the registration contract/).waitFor();
        await page.getByRole('button', { name: 'Create or finish account' }).click();
        await page.getByText(wallet.address, { exact: true }).waitFor();
        assert.equal(await page.locator('#wallet-choice option[value="phantom"]').count(), 0);
        assert.equal(await page.locator('#connect-and-authenticate').isDisabled(), true);
        await page.locator('#age-confirmation').check();
        await page.locator('#connect-and-authenticate').click();
        await page.getByText(/Select the same Ethereum address you used in Phantom/).waitFor();
        assert.equal(await page.evaluate(() => window.testEraMethods.includes('eth_chainId')), false);
        assert.equal(gatewayAttempts.filter(path => path === '/wallet/login/challenge').length, 1);
        eraRegistrationCheck = true;
        await page.evaluate(address => { window.testEraAddress = address; }, wallet.address);
        await page.locator('#connect-and-authenticate').click();
        await page.getByRole('button', { name: 'Register this wallet' }).waitFor();
        await page.getByText(/Messaging sign-in incomplete: This wallet was not matched/).waitFor();
        assert.equal(await page.evaluate(() => window.testEraMethods.includes('eth_sendTransaction')), false);
        assert.equal(localSignatures.length, 1);
        assert.deepEqual(errors, []);
        console.log('PASS Phantom handoff rejects a different address and enters standard ZKsync Era registration for the matching address');
        return;
      }
      await page.evaluate(() => window.testAccountChange());
      await page.getByText(/Wallet account changed/).waitFor();
      assert.equal(await page.locator('#connect-and-authenticate').isDisabled(), true);
      assert.deepEqual(errors, []);
      console.log('PASS Phantom stays in local wallet mode after messaging rejection and clears on account change');
      return;
    }
    if (gatewayOnline) {
      await page.getByText('Network session active').waitFor();
      assert.equal(localSignatures.length, 1);
      assert.equal(await page.evaluate(() => window.__walletCounters.wrong), 0);
      assert.equal(await page.locator('#create-messaging-account').count(), 0);
      if (checkRefresh) await checkAccountRefresh(page);
      const logout = page.waitForRequest('https://node.nulladit.org/wallet/logout');
      const events = {
        accountsChanged: { args: [[]], status: /Wallet account changed/ },
        chainChanged: { args: ['0x89'], status: kind === 'phantom' ? /Phantom left Ethereum Mainnet/ : /Wallet left ZKsync Era/ },
        disconnect: { args: [], status: /Wallet disconnected/ },
        signOut: { status: /Signed out/ },
      };
      const { args, status } = events[endSession];
      if (endSession === 'signOut') {
        await page.getByRole('button', { name: 'Sign out' }).click();
      } else {
        await page.evaluate(({ name, args }) => window.testWalletEvent(name, ...args), { name: endSession, args });
      }
      await logout;
      if (checkRefresh) {
        assert.deepEqual(await page.evaluate(() => accountReads.held.map(read => read.signal.aborted)), [true, true]);
        await page.evaluate(() => accountReads.held.forEach(read => read.resolve()));
        await page.locator('.auth-page').waitFor();
        assert.equal(await page.locator('[data-snapshot-peer], #approval-status').count(), 0);
      }
      await page.getByText(status).waitFor();
      await page.getByText('Network session active', { exact: true }).waitFor({ state: 'hidden' });
      assert.equal(localSignatures.length, 1, 'session termination must not request a new signature');
      assert.deepEqual(errors, []);
      assert.ok(gatewayAttempts.every(path => !path.startsWith('/setup/')));
      assert.deepEqual(gatewayAttempts.filter(path => path.startsWith('/wallet/')),
        ['/wallet/login/challenge', '/wallet/login', '/wallet/logout']);
      console.log(`PASS returning account: wallet=${kind}, remembered=${remembered}, discovery=${discovery}, endSession=${endSession}`);
      return;
    }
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
    if (enrollment) {
      await page.locator('[data-tab="my-node"]').click();
      await page.locator('#local-health').click();
      const enroll = page.getByRole('button', { name: 'Enroll this node on ZKsync Era' });
      const outcomes = [
        ['cancelled', /Node enrollment cancelled/],
        ['invalid', /Wallet did not return a transaction hash/],
        ['submitted', new RegExp(`Enrollment submitted.*${txHash}`)],
      ];
      for (const [outcome, expected] of outcomes) {
        await page.evaluate(value => { window.testEnrollmentOutcome = value; }, outcome);
        await enroll.click();
        await page.getByText(expected).waitFor();
        assert.equal(await page.getByText('Network session active', { exact: true }).count(), 0);
        assert.equal(localSignatures.length, 0);
        console.log(`PASS ${kind} synthetic local node enrollment: ${outcome}`);
      }
      assert.equal(enrollmentRequests.length, outcomes.length);
      assert.equal(await page.evaluate(() => window.__walletCounters.wrong), 0);
    }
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

if (kind !== 'phantom') {
  await runStartupFlow({ remembered: false, gatewayOnline: true, missingAccount: true });
  await runStartupFlow({ remembered: false, gatewayOnline: true, missingAccount: true, finalizedRegistration: false });
  await runStartupFlow({ remembered: false, gatewayOnline: true, legacyRegistration: true });
}

await runStartupFlow({ remembered: true, enrollment: kind !== 'phantom' });
await runStartupFlow({ remembered: false });
await runStartupFlow({ remembered: false, connectionOutcome: 'cancelled' });
await runStartupFlow({ remembered: false, connectionOutcome: 'empty' });
if (kind === 'metamask') await runStartupFlow({ remembered: false, connectionOutcome: 'multiple' });

// Reuse one disposable identity across independent browser contexts. Each
// session still receives a fresh challenge and token from the mock gateway.
const returningWallet = Wallet.createRandom();
await runStartupFlow({ remembered: true, gatewayOnline: true, wallet: returningWallet });
await runStartupFlow({ remembered: false, gatewayOnline: true, wallet: returningWallet });
await runStartupFlow({ remembered: false, gatewayOnline: true, wallet: returningWallet });
if (kind !== 'phantom') {
  await runStartupFlow({ remembered: false, gatewayOnline: true, wallet: returningWallet, endSession: 'signOut' });
  await runStartupFlow({ remembered: false, gatewayOnline: true, wallet: returningWallet, endSession: 'disconnect' });
  await runStartupFlow({ remembered: false, gatewayOnline: true, wallet: returningWallet, endSession: 'chainChanged' });
}
if (kind === 'phantom') {
  await runStartupFlow({ remembered: false, gatewayOnline: true, registered: false });
  await runStartupFlow({ remembered: false, gatewayOnline: true, registered: false, handoff: true });
  await runStartupFlow({ remembered: false, wrongChain: true });
  await runStartupFlow({ remembered: true, gatewayOnline: true, discovery: 'late-announce', endSession: 'chainChanged' });
  await runStartupFlow({ remembered: false, gatewayOnline: true, discovery: 'late-injection', endSession: 'disconnect' });
  await runStartupFlow({ remembered: false, gatewayOnline: true, discovery: 'dedicated', endSession: 'signOut' });
  await runStartupFlow({ remembered: false, discovery: 'solana-only' });
}

