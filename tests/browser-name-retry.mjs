// Serve the built site on 127.0.0.1:4173 (or NULLADIT_TEST_PORT).
// All gateway responses, provider calls and credentials are disposable fixtures.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chromium, firefox, webkit } from 'playwright';
import { Wallet, verifyMessage } from 'ethers';

const origin = 'http://127.0.0.1:' + Number(process.env.NULLADIT_TEST_PORT || 4173);
const registrar = '0x18918563bf8876db7951321ee5ef7318d8685706';
const identity = 'fixture-user';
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
  const hash = '0x' + fresh(), setup = fresh(), session = fresh();
  const actions = [], signatures = [], errors = [];
  const page = await browser.newPage({ serviceWorkers: 'block',viewport:{width:scenario==='second-profile'?390:1280,height:844} });
  page.setDefaultTimeout(10000);
  page.on('pageerror', () => errors.push('page error'));
  const saved = () => page.evaluate(key => localStorage.getItem(key), key);
  let loginChallenge, setupChallenge, first = true;
  let offers=0, unavailable=false, rejectName=false;
  const alt=Wallet.createRandom().address;
  await page.exposeFunction('signFixture', async (message, signer) => {
    assert.equal(signer.toLowerCase(), address.toLowerCase());
    if (message.startsWith('NULLADIT — View saved registration\n')) signatures.push('receipt');
    else if (message === loginChallenge?.message) signatures.push('login');
    else if (message === setupChallenge?.message) signatures.push('setup');
    else throw Error('Unexpected signature');
    return wallet.signMessage(message);
  });
  await page.addInitScript(({ key, hash, address, registrar, scenario, alt }) => {
    localStorage.setItem(key, hash);
    window.payments = 0;
    window.ethereum = {
      isMetaMask: true, selectedAddress:address, events:{},on(k,fn) {this.events[k]=fn;},
      accounts:[address], chain:'0x144', reads:0, failCode:null,
      async request({ method, params }) {
        switch (method) {
          case 'wallet_requestPermissions': return [{ parentCapability: 'eth_accounts' }];
          case 'eth_chainId': return this.chain;
          case 'eth_accounts': case 'eth_requestAccounts': {
            this.reads++;
            if(this.failOnRead && --this.failOnRead===0){
              this.faulted=true;
              if(scenario==='after-2-chain') this.chain='0x1';
              if(scenario==='after-2-change') setTimeout(()=>{
                this.accounts=[alt];this.selectedAddress=alt;this.events.accountsChanged(this.accounts);
              },30);
              if(scenario==='after-2-disconnect')setTimeout(()=>this.events.disconnect(),30);
              if(scenario.endsWith('-denied'))throw Object.assign(Error('Access denied'),{code:4100});
              throw Object.assign(Error('Wallet temporarily busy'),{code:-32002});
            }
            if(this.failCode) {const code=this.failCode; this.failCode=null; throw Object.assign(Error('Wallet temporarily unavailable'),{code});}
            return this.accounts;
          }
          case 'personal_sign': {
            const result=await window.signFixture(...params);
            if(scenario==='receipt' && params[0].includes('View saved registration'))this.failOnRead=1;
            return result;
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
  }, { key, hash, address, registrar, scenario, alt });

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
          if (first) { first = false; return reject(); }
          loginChallenge = challenge('login', address);
          return reply(loginChallenge);
        case '/setup/challenge':
          assert.deepEqual(body, { wallet: address, chain_id: 324 });
          setupChallenge = challenge('setup', address);
          return reply(setupChallenge);
        case '/setup/authenticate':
          assert.equal(body.nonce, setupChallenge.nonce);
          assert.equal(verifyMessage(setupChallenge.message, body.signature), address);
          if(scenario.startsWith('after-'))await page.evaluate(n=>window.ethereum.failOnRead=n,Number(scenario.split('-')[1]));
          return reply({ token: setup, wallet: address, expires:scenario==='setup-expiry'?Math.floor(Date.now()/1000)+4:expires, messaging_registrar: registrar });
        case '/setup/name':
          if(body.registration_only){
            assert.equal(body.token,setup);
            return reply({wallet:address,registrar,messaging_registration:'era-permanent-v1',accepted:true});
          }
          assert.deepEqual(body,{token:setup});
          if(unavailable){unavailable=false;if(['lost','first-lost'].includes(scenario))return route.abort('connectionreset');return reply({error:'REGISTRATION_CHECK_UNAVAILABLE'},503);}
          if(rejectName)return reject();
          offers++;
          if ((scenario==='late-first' && offers===1) || (scenario==='late-next' && offers===2)) {
            const until=Math.floor(Date.now()/1000)+2;
            await new Promise(resolve=>setTimeout(resolve,until*1000-Date.now()+250));
            return reply({offer_token:fresh(),network_name:'Expired Lake 101',expires_at:until,locked:false,messaging_registration:'era-permanent-v1',registration_accepted:true});
          }
          return reply({offer_token:fresh(),network_name:'Maple Lake '+(500+offers),expires_at:['offer-expiry','offline-offer'].includes(scenario)&&offers===1?Math.floor(Date.now()/1000)+4:expires,locked:false,messaging_registration:'era-permanent-v1',registration_accepted:true});
        case '/setup/logout':
          assert.deepEqual(body, { token: setup });
          return reply({ revoked: true });
        case '/wallet/login':
          assert.equal(body.wallet, address);
          assert.equal(body.nonce, loginChallenge.nonce);
          assert.equal(verifyMessage(loginChallenge.message, body.signature), address);
          assert.equal(await saved(), hash);
          if (first && scenario === 'login-rejected') { first = false; return reject(); }
          return reply({ token: session, identity, expires });
        case '/contacts': case '/inbox':
          assert.equal(body.session_token, session);
          return reply({ identity, contacts: [], messages: [] });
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
    await finish.waitFor();
    if(scenario==='finish-error'){
      await page.evaluate(()=>{
        window.ethereum.failCode=-32002;
        document.querySelector('#create-messaging-account').click();
      });
      await page.getByText(/Could not verify MetaMask right now/).first().waitFor();
      assert.deepEqual(signatures,['receipt']);
      assert.equal(await saved(),hash);
      assert.equal(actions.includes('/setup/challenge'),false);
    }
    if(['first-503','first-lost'].includes(scenario))unavailable=true;
    await finish.click();
    if(['first-503','first-lost','late-first'].includes(scenario)){
      await page.getByText(/Account creation incomplete/).first().waitFor();
      assert.deepEqual(signatures,['receipt','setup']);
      assert.equal(await saved(),hash);
      await finish.click();
    }
    const name=page.locator('.account-setup-card h1'), generate=page.locator('#generate-setup-name'), use=page.locator('#lock-setup-name');
    const signOut=page.locator('#connect-and-authenticate');
    const checkName=async(expected='Maple Lake 501')=>{
      assert.equal(await signOut.count(),0,'unexpected return to wallet picker: '+(await page.locator('.auth-status').first().innerText()).slice(0,120));
      assert.equal(await name.innerText(),expected);
      assert.ok(await generate.isEnabled());
      assert.ok(await use.isEnabled());
      assert.equal((await use.innerText()).trim().toLowerCase(),'use account');
    };
    const checkSafety=async()=>{
      assert.equal(await saved(),hash);
      assert.deepEqual(signatures,['receipt','setup']);
      assert.equal(await page.evaluate(()=>window.payments),0);
      assert.deepEqual(errors,[]);
      assert.equal(actions.includes('/setup/register'),false);
      assert.equal(actions.filter(x=>x==='/setup/challenge').length,1);
    };
    if(scenario.startsWith('after-')||scenario==='receipt'){
      await page.waitForFunction(()=>window.ethereum.faulted);
      if(scenario.startsWith('after-2-') || scenario==='after-1-denied'){
        await signOut.waitFor();
        assert.equal(offers,0);
      }else{
        await name.waitFor();
        await checkName();
        assert.equal(offers,1);
        assert.equal(actions.includes('/setup/logout'),false);
      }
      await checkSafety();
      console.log('PASS',scenario,'receipt preserved, no extra signature or payment');
      return;
    }
    await name.waitFor();
    if(scenario==='late-first'||scenario==='late-next'){
      if(scenario==='late-next'){
        await checkName();
        await generate.click();
        await page.waitForFunction(()=>!document.querySelector('#generate-setup-name')?.disabled);
        await checkName();
        await generate.click();
        await page.getByRole('heading',{name:'Maple Lake 503'}).waitFor();
      }
      assert.equal(offers,scenario==='late-first'?2:3);
      await checkName('Maple Lake '+(500+offers));
      await checkSafety();
      assert.equal(actions.includes('/setup/logout'),false);
      console.log('PASS',scenario,'setup kept, manual retry loaded fresh name without an extra signature or transaction');
      return;
    }
    await checkName();
    const proceed=async()=>{
      await generate.click();
      await page.getByRole('heading',{name:'Maple Lake 502'}).waitFor();
      await checkName('Maple Lake 502');
    };
    if(['finish-error','first-503','first-lost'].includes(scenario)){
      await proceed();
    }else if(['offline-reconnect','offline-change','offline-offer'].includes(scenario)){
      await page.context().setOffline(true);
      await page.locator('#setup-offline').waitFor();
      assert.equal(await name.innerText(),'Maple Lake 501');
      assert.ok(await use.isDisabled());
      assert.ok(await generate.isDisabled());
      await checkSafety();
      if(scenario==='offline-change'){
        await page.evaluate(alt=>window.ethereum.events.accountsChanged([alt]),alt);
        await signOut.waitFor();
      }
      if(scenario==='offline-offer'){
        await page.getByRole('heading',{name:'Choose a new name'}).waitFor();
        assert.ok(await use.isDisabled());
        assert.ok(await generate.isDisabled());
      }
      await page.context().setOffline(false);
      await page.locator('#setup-offline').waitFor({state:'detached'});
      if(scenario==='offline-change'){
        assert.equal(await name.count(),0);
        assert.ok(await signOut.isVisible());
      }else{
        if(scenario==='offline-offer') assert.ok(await use.isDisabled());
        else await checkName();
        await proceed();
      }
    }else if(['first-profile','second-profile'].includes(scenario)){
      const reads=await page.evaluate(()=>window.ethereum.reads);
      await page.evaluate(alt=>{
        const e=window.ethereum;
        e.accounts=[e.selectedAddress,alt];
        e.events.accountsChanged(e.accounts);
        e.events.chainChanged('0x144');
        e.failCode=-32002;
        document.documentElement.dispatchEvent(new PointerEvent('pointerleave',{pointerType:'mouse',relatedTarget:null}));
        window.dispatchEvent(new Event('blur'));
        Object.defineProperty(document,'hidden',{configurable:true,value:true});
        document.dispatchEvent(new Event('visibilitychange'));
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('focus'));
      },alt);
      await page.waitForFunction(reads=>window.ethereum.reads>=reads+7,reads,{timeout:18000});
      await checkName();await proceed();await checkSafety();
      await page.evaluate(alt=>{const e=window.ethereum;e.accounts=[alt,e.selectedAddress];e.selectedAddress=alt;e.events.accountsChanged(e.accounts)},alt);
      await signOut.waitFor();
    }else if(scenario==='setup-expiry'||scenario==='offer-expiry'){
      await page.waitForFunction(()=>!document.querySelector('#lock-setup-name')||document.querySelector('#lock-setup-name').disabled||!document.querySelector('.account-setup-card h1')?.textContent.includes('Maple Lake 501'));
      if(scenario==='offer-expiry'){
        assert.equal(await signOut.count(),0,'name offer expired before the setup session and signed the wallet out');
        assert.ok(await generate.isEnabled());
        assert.ok(await use.isDisabled());
        await proceed();
      }else{
        assert.ok(await signOut.isVisible(),'true setup expiry must invalidate access');
      }
    }else if(scenario==='gateway'||scenario==='lost'||scenario==='denied'){
      unavailable=scenario!=='denied';rejectName=!unavailable;
      await generate.click();
      await page.waitForFunction(()=>!document.querySelector('#generate-setup-name')||!document.querySelector('#generate-setup-name').disabled);
      if(rejectName){
        await signOut.waitFor();
      }else{await checkName();await proceed();}
    }else{
      const [target,error]=scenario.split('/');
      const trigger=target==='use'?'#lock-setup-name':'#generate-setup-name';
      await page.evaluate(({trigger,error})=>{
        window.ethereum.failCode=Number(error);
        document.querySelector(trigger).click();
      },{trigger,error});
      await page.waitForFunction(()=>!document.querySelector('#generate-setup-name')||!document.querySelector('#generate-setup-name').disabled);
      if(Number(error)>0) await signOut.waitFor();
      else{
        await checkName();
        assert.equal(offers,1);
        assert.equal(actions.includes('/setup/logout'),false);
        await proceed();
      }
    }
    await checkSafety();
    console.log('PASS',scenario,'payment kept, no extra signature or transaction');
  }catch(error){
    console.log('FAIL',scenario,error.message.slice(0,240),{actions,signatures,offers,errors,paid:await saved()===hash});
    throw error;
  }finally{await page.close()}
}
const browser=await ({chromium,firefox,webkit}[process.env.BROWSER||'chromium']).launch();
try{
 const cases=process.argv.slice(2);
 const runs=cases.length?cases:['offline-reconnect','offline-change','offline-offer','late-first','late-next','first-profile','second-profile','generate/-32000','use/-32002','gateway','denied','setup-expiry','offer-expiry','generate/4100','use/4900','generate/4901', 'finish-error','first-503','receipt','after-1','after-2','lost','first-lost','after-2-disconnect','after-2-change','after-2-chain','after-1-denied','after-2-denied'];
 let failures=0;
 for(let i=0;i<runs.length;i+=3)for(const item of await Promise.allSettled(runs.slice(i,i+3).map(s=>run(browser,s))))if(item.status==='rejected')failures++;
 console.log('Results',runs.length-failures,'passed,',failures,'failed');
 if(failures)process.exitCode=1;
}finally{await browser.close()}
