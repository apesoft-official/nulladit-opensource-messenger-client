// Run locally as BROWSER=chromium node tests/browser-paid-confirmation.mjs /path/to/beta
// All gateway responses, provider calls and credentials are disposable fixtures.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chromium, firefox, webkit } from 'playwright';
import { Wallet, verifyMessage } from 'ethers';

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';

const port=Number(process.env.NULLADIT_TEST_PORT||4673);
const origin='http://127.0.0.1:'+port;
const base = resolve(process.argv[2])+sep;
const types = {'.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript',
  '.css':'text/css', '.json':'application/json','.png':'image/png', '.wasm':'application/wasm', '.svg':'image/svg+xml'};
const http = createServer(async (req, res) => {
  try {
    const name = decodeURIComponent(new URL(req.url, origin).pathname);
    const path = resolve(base, '.' + (name === '/' ? '/index.html' : name));
    if (req.method !== 'GET' || !path.startsWith(base)) throw Error('not available');
    const data = await readFile(path);
    res.writeHead(200, {'Content-Type':types[extname(path)] || 'application/octet-stream'}).end(data);
  } catch { res.writeHead(404).end(); }
});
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

async function run(browser, mode) {
  const wallet = Wallet.createRandom(), address = wallet.address;
  const key = ['nulladit-registration', 324, registrar, address.toLowerCase()].join(':');
  const hash = '0x' + fresh(), setup = fresh(), offer = fresh();
  const actions = [], signatures = [], errors = [];
  const first = 'Cedar Loon 4828', initialOffer = fresh();
  let generated=0;
  const identity = candidate.toLowerCase().replaceAll(' ', '-');
  let checked = false, registered = false, currentToken;
  const other = Wallet.createRandom().address, revoked = [];


  const lock = [
    'NULLADIT — Permanent Account Name Request',
    'Action: Permanently reserve the displayed NULLADIT name',
    'Purpose: Attach this permanent public network name to your NULLADIT account.',
    'What this approves: The exact account and name shown below become permanently bound to this wallet.',
    'What this does not do: It does not send a blockchain transaction, transfer funds, approve tokens, or reveal message contents.',
    'Review: This name cannot be changed, transferred, or reused. Approve only if you chose this name on https://nulladit.org.',
    'Origin: https://nulladit.org',
    'Wallet: ' + address.toLowerCase(),
    'Account: ' + identity,
    'Name: ' + candidate,
    'Network: ZKsync Era Mainnet (Chain ID: 324)',
    'Offer token (one-time request ID; not a payment): ' + offer,
  ].join('\n');
  const page = await browser.newPage({ serviceWorkers: 'block' });
  page.setDefaultTimeout(13000);
  page.on('pageerror', () => errors.push('page error'));
  const saved = () => page.evaluate(key => localStorage.getItem(key), key);
  let loginChallenge, setupChallenge;
  if(mode==='expiry') await page.clock.install();
  await page.exposeFunction('signFixture', async (message, signer) => {
    assert.equal(signer.toLowerCase(), address.toLowerCase());
    if (message.startsWith('NULLADIT — View saved registration\n')) signatures.push('receipt');
    else if (message === loginChallenge?.message) signatures.push('login');
    else if (message === setupChallenge?.message) signatures.push('setup');
    else if (message === lock && checked) signatures.push('name');
    else throw Error('Unexpected signature');
    return wallet.signMessage(message);
  });
  await page.addInitScript(({ key, hash, address, registrar }) => {
    if(!sessionStorage.getItem('initialized')){
      localStorage.setItem(key, hash);
      sessionStorage.setItem('initialized','yes');
    }
    window.handlers = {};
    window.others = [];
    window.payments = 0;
    window.accountReads = 0;
    window.readFailures = 0;
    window.currentAccount = address;
    window.ethereum = {
      isMetaMask: true, selectedAddress:address,
      on(event,cb){(window.handlers[event] ||= []).push(cb);},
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
            return [window.currentAccount,...window.others];
          case 'personal_sign': {
            window.dispatchEvent(new Event('blur'));
            const signature=await window.signFixture(...params);
            window.dispatchEvent(new Event('focus'));
            return signature;
          }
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

  await page.context().route('**/*', async route => {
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

        case '/contacts':
        case '/ratchet/v3/ordinary/contacts':
          assert.equal(body.session_token,currentToken);
          return reply({identity,contacts:[]});
        case '/inbox': return reply({identity,messages:[]});
        case '/wallet/logout':
          assert.equal(body.token,currentToken);
          revoked.push(currentToken);
          return reply({revoked:true});
        case '/wallet/login/challenge':
          if(registered){
            assert.deepEqual(body,{wallet:address,identity});
            if(mode==='reject')return reject();
            if(mode==='wrong')return reply(challenge('login',address));
            loginChallenge=challenge('login',address);
            loginChallenge.message = loginChallenge.message.replace('Existing account linked to this wallet', identity);
            return reply(loginChallenge);
          }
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
        case '/setup/register':
          assert.equal(checked, true);
          assert.equal(body.setup_token, setup);
          assert.equal(body.offer_token, offer);
          assert.equal(body.network_name, candidate);
          assert.equal(verifyMessage(lock, body.wallet_signature), address);
          assert.equal(body.signed_registration.payload.identity, identity);
          assert.ok(body.signed_registration.signature);
          assert.equal(registered,false);
          registered=true;
          currentToken=fresh();
          if(mode==='gateway')return reply({},504);
          return route.abort('connectionreset');
        case '/setup/name':
          if (body.registration_only) {
            assert.deepEqual(body, {token:setup, registration_only:true});
            checked = true;
            return reply({ wallet:address, registrar, messaging_registration:'era-permanent-v1', accepted:true });
          }
          assert.deepEqual(body, { token: setup });
          generated++;
          assert.ok(generated<=2);
          return reply({ offer_token: generated===1 ? initialOffer : offer, network_name: generated===1 ? first : candidate, expires_at: expires, locked: false,
            messaging_registration: 'era-permanent-v1', registration_accepted: true });
        case '/setup/logout':
          assert.deepEqual(body, { token: setup });
          return reply({ revoked: true });
        case '/wallet/login':
          assert.equal(body.wallet, address);
          assert.equal(body.nonce, loginChallenge.nonce);
          assert.equal(verifyMessage(loginChallenge.message, body.signature), address);
          if(registered){
            assert.equal(body.identity,identity);
            assert.equal(await saved(), hash);
            currentToken=fresh();
            return reply({identity,token:currentToken,expires});
          }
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
    const original = page.getByRole('heading',{name:first,exact:true});
    await original.waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.locator('#generate-setup-name:enabled').click();
    const choice = page.getByRole('heading', { name: candidate, exact: true });
    const use = page.locator('#lock-setup-name:enabled');
    await choice.waitFor();
    assert.equal(await original.count(),0);
    assert.equal(generated,2);
    await use.waitFor();
    const expected = ['/wallet/login/challenge', '/wallet/login', '/setup/challenge', '/setup/authenticate', '/setup/name', '/setup/name'];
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
    if(mode==='unreadable'){
      // Simulate a completed write followed by an empty read in a new transaction.
      await page.evaluate(()=>{
        const get=IDBObjectStore.prototype.get,add=IDBObjectStore.prototype.add;
        window.saves=0;
        IDBObjectStore.prototype.add=function(...args){
          if(this.name==='identities')window.saves++;
          return add.apply(this,args);
        };
        IDBObjectStore.prototype.get=function(...args){
          if(this.name==='identities'&&this.transaction.mode==='readonly'&&window.saves)
            return get.call(this,'absent-in-this-fixture');
          return get.apply(this,args);
        };
        window.restoreReads=()=>{IDBObjectStore.prototype.get=get};
      });
      for(let count=1;count<=2;count++){
        await use.click();
        await page.getByText(/Could not confirm this browser/).waitFor();
        await use.waitFor();
        expected.push('/setup/name');
        await unchanged('unreadable storage '+count);
        assert.equal(await page.evaluate(()=>window.saves),1);
      }
      await page.evaluate(()=>window.restoreReads());
    }
    await use.click();
    const check=page.locator('#check-paid-name:enabled');
    await check.waitFor();
    await page.waitForTimeout(250);
    assert.ok(registered);
    if(mode==='unreadable')assert.equal(await page.evaluate(()=>window.saves),1);
    assert.deepEqual(signatures,['receipt','login','setup','name']);
    assert.deepEqual(actions,[...expected,'/setup/name','/setup/register']);
    assert.equal(await saved(),hash);
    assert.equal(await page.evaluate(()=>window.payments),0);
    assert.deepEqual(errors,[]);
    await page.evaluate(()=>{window.dispatchEvent(new Event('blur'));window.dispatchEvent(new Event('focus'));});
    assert.equal(await use.count(),0);
    assert.equal(await choice.isVisible(),true);
    if(mode==='expiry' || mode==='switch-pending'){
      await page.evaluate(()=>{
        const send = window.ethereum.request.bind(window.ethereum);
        window.ethereum.request=async args=>{
          if (args.method==='personal_sign') await new Promise(resolve=>window.releaseLogin=resolve);
          return send(args);
        };
      });
      await check.click();
      await page.waitForFunction(()=>!!window.releaseLogin);
      if (mode==='expiry') await page.clock.fastForward(125000);
      else await page.evaluate(alt=>{
        window.currentAccount=window.ethereum.selectedAddress=alt;
        window.handlers.accountsChanged.forEach(cb=>cb([alt]));
      },other);
      await page.locator('#connect-and-authenticate').waitFor();
      await page.evaluate(()=>window.releaseLogin());
      await page.waitForTimeout(700);
      assert.equal(await page.locator('#add-first-contacts').count(),0);
      assert.equal(actions.filter(x=>x==='/wallet/login').length,1);
      assert.equal(actions.filter(x=>x==='/setup/register').length,1);
      assert.equal(await page.evaluate(()=>window.payments),0);
      assert.equal(await saved(),hash);
      assert.deepEqual(errors,[]);
      console.log('PASS',mode,'during sign-in invalidated recovery, stale response unused');
      return;
    }
    if(mode==='switch'||mode==='disconnect'||mode==='chain'){
      await page.evaluate(({mode,other})=>{
        if(mode==='switch')window.currentAccount=window.ethereum.selectedAddress=other;
        const event={switch:'accountsChanged',chain:'chainChanged',disconnect:'disconnect'}[mode];
        window.handlers[event].forEach(cb=>cb(mode==='switch'?[other]:mode==='chain'?'0x1':{}));
      },{mode,other});
      await page.locator('#connect-and-authenticate').waitFor();
      assert.equal(await saved(),hash);
      assert.deepEqual(signatures,['receipt','login','setup','name']);
      assert.equal(actions.filter(x=>x==='/setup/register').length,1);
      assert.equal(await page.evaluate(()=>window.payments),0);
      assert.deepEqual(errors,[]);
      console.log('PASS',mode,'invalidated recovery before another prompt');
      return;
    }
    if(mode==='transient') {
      await page.evaluate(()=>window.transientFailure=true);
      await check.click();
      await check.waitFor();
      assert.equal(await choice.isVisible(),true);
      assert.deepEqual(signatures,['receipt','login','setup','name']);
      await page.evaluate(()=>window.transientFailure=false);
    }
    if(mode==='cancel')await page.evaluate(()=>{
      const req=window.ethereum.request.bind(window.ethereum);
      window.ethereum.request=async args=>{
        if(args.method==='personal_sign')throw Object.assign(Error('no'),{code:4001});
        return req(args);
      };
    });
    const firstToken=currentToken;
    await check.click();
    if(['reject','wrong','cancel'].includes(mode)){
      await check.waitFor();
      assert.equal(await choice.isVisible(),true);
      assert.equal(await saved(),hash);
      assert.deepEqual(signatures,['receipt','login','setup','name']);
      assert.equal(actions.filter(x=>x==='/setup/register').length,1);
      assert.deepEqual(errors,[]);
      assert.equal(await page.evaluate(()=>window.payments),0);
      assert.equal(await page.locator('#add-first-contacts').count(),0);
      await page.locator('#exit-name-check').click();
      await page.locator('#connect-and-authenticate').waitFor();
      console.log('PASS',mode,'no false login or repeat enrollment');
      return;
    }
    await page.getByRole('heading',{name:'Account ready'}).waitFor();
    await page.getByText(candidate+' is your permanent NULLADIT name.',{exact:true}).waitFor();
    assert.notEqual(currentToken,firstToken);
    assert.equal(await saved(),null);
    assert.equal(actions.filter(x=>x==='/setup/register').length,1);
    assert.deepEqual(signatures,['receipt','login','setup','name','login']);
    assert.deepEqual(errors,[]);
    await page.locator('#add-first-contacts').click();
    const active=page.getByText('Network session active',{exact:true});
    await active.waitFor();
    console.log('PASS',mode,'Account ready, one name signature, one explicit recovery login, zero payments');
    await page.evaluate(other=>{
      const previous=window.currentAccount;
      window.currentAccount=other; window.ethereum.selectedAddress=other;
      window.others=[previous];
      window.handlers.accountsChanged.forEach(cb=>cb([other,previous]));
    },other);
    await page.locator('#connect-and-authenticate').waitFor();
    await page.waitForTimeout(300);
    assert.deepEqual(revoked,[currentToken]);
    assert.equal(await active.count(),0);
    assert.deepEqual(errors,[]);
    assert.equal(await page.evaluate(()=>window.payments),0);
    console.log('PASS genuine account switch ended the returning session, exactly one revocation');
  } catch (err) {
    console.error('Test failure',mode,actions,signatures,errors);
    throw err;
  } finally { await page.close(); }
}

await new Promise((resolve,reject) => http.once('error', reject).listen(port, '127.0.0.1', resolve));
try {
  const result = await Promise.allSettled((process.env.BROWSER?[process.env.BROWSER]:['chromium','firefox','webkit']).map(async name => {
    const browser = await ({chromium,firefox,webkit}[name]).launch();
    try { for(const mode of process.argv.length>3?process.argv.slice(3):['unreadable','lost','gateway','transient','reject','wrong','cancel','switch','chain','disconnect','expiry','switch-pending'])await run(browser,mode); console.log('PASS browser', name); } finally { await browser.close(); }
  }));
  for (const row of result) if (row.status === 'rejected') {console.error(row.reason); process.exitCode=1;}
} finally {
  http.close();
  http.closeAllConnections();
}
