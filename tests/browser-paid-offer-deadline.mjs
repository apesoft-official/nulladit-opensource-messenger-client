// BROWSER=chromium node tests/browser-paid-offer-deadline.mjs dist [offer posted ...]
// The server serves only a local static site. Run on disposable browser contexts.
// All gateway responses, provider calls and credentials are disposable fixtures.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chromium, firefox, webkit } from 'playwright';
import { Wallet, verifyMessage } from 'ethers';

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';

const port = Number(process.env.NULLADIT_TEST_PORT || 4307);
const origin = 'http://127.0.0.1:' + port;
const base = resolve(process.argv[2]||'dist')+sep;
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

async function run(browser, scenario) {
  const wallet = Wallet.createRandom(), address = wallet.address;
  const key = ['nulladit-registration', 324, registrar, address.toLowerCase()].join(':');
  const hash = '0x' + fresh(), setup = fresh(), offer = fresh();
  const actions = [], signatures = [], errors = [];
  const first = 'Cedar Loon 4828', initialOffer = fresh();
  let generated=0;

  const baseline=process.env.BASELINE==='1';
  let deadline,submitted=false;
  const timed=['offer','cancel-expired','setup','posted'].includes(scenario);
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
  page.setDefaultTimeout(20000);
  page.on('pageerror', () => errors.push('page error'));
  const saved = () => page.evaluate(key => localStorage.getItem(key), key);
  let loginChallenge, setupChallenge;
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
            if(window.afterName==='busy-chain'){
              window.afterName=null;
              window.injected=true;
              throw Object.assign(Error('Wallet busy'),{code:-32000});
            }
            if (window.disconnectedChain) throw Object.assign(Error('Network disconnected'), { code: 4901 });
            return '0x144';
          case 'eth_requestAccounts': return [window.currentAccount];
          case 'eth_accounts':
            window.accountReads++;
            if(window.afterName && --window.untilBusy===0){
              const sc=window.afterName;
              window.injected=true;
              window.afterName=null;
              if(sc==='busy-twice')window.repeat=true;
              if(sc==='busy-disconnect'||sc==='busy-change'||sc==='busy-chain-change'){
                setTimeout(()=>{
                  const event=sc==='busy-disconnect'?'disconnect':sc==='busy-change'?'accountsChanged':'chainChanged';
                  window.handlers[event].forEach(cb=>cb(event==='accountsChanged'?[window.other,address]:event==='chainChanged'?'0x1':{}));
                },50);
              }
              throw Object.assign(Error('Wallet busy'),{code:-32002});
            }
            if(window.repeat)throw Object.assign(Error('Still busy'),{code:-32002});
            if (window.transientFailure) {
              window.readFailures++;
              throw Error('Provider temporarily unavailable');
            }
            return [window.currentAccount,...window.others];
          case 'personal_sign': {
            window.dispatchEvent(new Event('blur'));
            if(params[0].includes('Permanent Account Name Request') && window.hold){
              window.prompted=true;
              await new Promise(r=>window.respond=r);
              if(window.cancel)throw Object.assign(Error('Declined'),{code:4001});
            }
            const signature=await window.signFixture(...params);
            window.dispatchEvent(new Event('focus'));
            if(window.fault && params[0].includes('Permanent Account Name Request')){
              window.afterName=window.fault;
              window.untilBusy=window.fault==='busy-submit'?2:1;
            }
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
          if(scenario==='setup') deadline=Math.floor(Date.now()/1000)+6;
          return reply({ token: setup, wallet: address, expires:scenario==='setup'?deadline:expires, messaging_registrar: registrar });
        case '/setup/register':
          assert.equal(checked, true);
          assert.equal(body.setup_token, setup);
          assert.equal(body.offer_token, offer);
          assert.equal(body.network_name, candidate);
          assert.equal(verifyMessage(lock, body.wallet_signature), address);
          assert.equal(body.signed_registration.payload.identity, identity);
          assert.ok(body.signed_registration.signature);
          assert.equal(registered,false);
          submitted=true;
          if(scenario==='posted') await new Promise(r=>setTimeout(r, Math.max(0,deadline*1000-Date.now()+450)));
          registered=true;
          currentToken=fresh();
          return reply({ registered:true, identity, network_name:candidate, wallet:address,
            fee_waived:false, registration_verified:true, session:{token:currentToken, expires} });
        case '/setup/name':
          if (body.registration_only) {
            assert.deepEqual(body, {token:setup, registration_only:true});
            checked = true;
            return reply({ wallet:address, registrar, messaging_registration:'era-permanent-v1', accepted:true });
          }
          assert.deepEqual(body, { token: setup });
          generated++;
          assert.ok(generated<=3);
          if(generated===2 && timed && scenario!=='setup')deadline=Math.floor(Date.now()/1000)+5;
          return reply({ offer_token: generated===1 ? initialOffer : generated===2?offer:fresh(), network_name: generated===1 ? first : generated===2?candidate:"Blue Lake 3843", expires_at: generated===2 && timed && scenario!=="setup"?deadline:expires, locked: false,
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
            assert.equal(await saved(), null);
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
    await unchanged('regeneration');
    await page.evaluate(sc=>{window.hold=sc!=='posted';window.cancel=sc.startsWith('cancel')},scenario);
    const busy=scenario.startsWith('busy-');
    if(busy)await page.evaluate(({scenario,other})=>{window.fault=scenario;window.other=other;},{scenario,other});
    await use.click();
    if(scenario!=='posted') await page.waitForFunction(()=>window.prompted);
    if(timed) {
      assert.ok(Date.now()<deadline*1000,'signature prompt must start before the deadline');
      await page.waitForTimeout(Math.max(0,deadline*1000-Date.now()+250));
      if(scenario==='posted')assert.ok(submitted,'registration must have been sent while valid');
    }
    if(scenario==='change'||scenario==='disconnect'||scenario==='chain'){
      await page.evaluate(({sc,other})=>{
        if(sc==='change'){window.currentAccount=other;window.ethereum.selectedAddress=other;}
        const event={change:'accountsChanged',chain:'chainChanged',disconnect:'disconnect'}[sc];
        window.handlers[event].forEach(cb=>cb(sc==='change'?[other]:sc==='chain'?'0x1':{}));
      },{sc:scenario,other});
    }
    if(scenario!=='posted')await page.evaluate(()=>window.respond());
    await page.waitForTimeout(750);
    const picker=page.locator('#connect-and-authenticate');
    const safety=async()=>{
      assert.equal(await page.evaluate(()=>window.payments),0);
      assert.equal(await saved(),hash);
      assert.ok(!actions.includes('/setup/register'));
      assert.ok(!registered);
      assert.deepEqual(errors,[]);
      assert.equal(signatures.filter(x=>x==='setup').length,1);
      assert.equal(signatures.filter(x=>x==='name').length,scenario.startsWith('cancel')?0:1);
    };
    if(busy){
      assert.ok(await page.evaluate(()=>window.injected));
      if(baseline||scenario==='busy-twice'){
        await safety();
        assert.ok(await choice.isVisible());
        assert.ok(await use.isEnabled());
        console.log(baseline?'REPRO':'PASS',scenario,'signed name retained at chooser without submission');
        return;
      }
      if(['busy-change','busy-disconnect','busy-chain-change'].includes(scenario)){
        await safety();
        assert.ok(await picker.isVisible());
        assert.ok(actions.includes('/setup/logout'));
        console.log('PASS',scenario,'invalidated during read retry without submission');
        return;
      }
    }
    if(['setup','change','chain','disconnect'].includes(scenario)|| (baseline&&timed&&scenario!=='posted')){
      await safety();
      assert.ok(await picker.isVisible());
      assert.ok(actions.includes('/setup/logout'));
      console.log(baseline?'REPRO':'PASS',scenario,'invalidated setup while final prompt open, no submission');
      return;
    }
    if(scenario==='offer'||scenario==='cancel-expired'){
      await safety();
      assert.equal(await picker.count(),0);
      assert.equal(await use.count(),0);
      assert.ok(!actions.includes('/setup/logout'));
      await page.locator('#generate-setup-name:enabled').click();
      await page.getByRole('heading',{name:'Blue Lake 3843'}).waitFor();
      await use.waitFor();
      await safety();
      assert.equal(generated,3);
      console.log('PASS',scenario,'fresh name available, same setup, no resubmission or payment');
      return;
    }
    if(scenario==='cancel'){
      await safety();
      assert.ok(await choice.isVisible());
      assert.ok(await use.isEnabled());
      console.log('PASS cancellation retained valid selection, no automatic retry');
      return;
    }
    if(baseline && scenario==='posted'){
      assert.ok(registered);
      assert.ok(await picker.isVisible());
      await page.waitForTimeout(300);
      assert.equal(revoked.length,1);
      console.log('REPRO accepted registration lost, returned to picker');
      return;
    }
    await page.getByRole('heading', { name:'Account ready', exact:true }).waitFor();
    await page.getByText(candidate + ' is your permanent NULLADIT name.', {exact:true}).waitFor();
    await page.locator('#add-first-contacts:enabled').waitFor();
    assert.equal(await choice.count(),0);
    assert.deepEqual(actions, [...expected, '/setup/name', '/setup/register']);
    assert.deepEqual(signatures, ['receipt','login','setup','name']);
    assert.equal(await saved(), null);
    assert.equal(await page.evaluate(() => window.payments),0);
    assert.deepEqual(errors, []);
    console.log('PASS',scenario,'Account ready with one name signature and one submission, no payments');
  } catch (err) {
    console.error('Failure',scenario,actions,signatures,errors);
    throw err;
  } finally { await page.close(); }
}

await new Promise((resolve,reject) => http.once('error', reject).listen(port, '127.0.0.1', resolve));
try {
  const engine = process.env.BROWSER || 'chromium';
  const browser = await ({chromium,firefox,webkit}[engine]).launch();
  try {
    const cases = ['busy-account','busy-chain','busy-submit','busy-twice','busy-change','busy-chain-change','busy-disconnect','offer','posted','cancel-expired','cancel','setup','change','chain','disconnect'];
    for (const scenario of process.argv.length > 3 ? process.argv.slice(3) : cases) {
      assert.ok(cases.includes(scenario));
      await run(browser, scenario);
      console.log('Checked', engine, scenario);
    }
  } finally { await browser.close(); }
} finally {
  http.close();
  http.closeAllConnections();
}
