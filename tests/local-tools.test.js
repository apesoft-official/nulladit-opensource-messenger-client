import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWallet, formatAmount, whitelistView, bindLocalTools, resetLocalTools, walletReadsView } from '../src/local-tools.js';
const a='0x'+'a'.repeat(40), b='0x'+'b'.repeat(40);
test('wallet validation and normalization',()=>{assert.equal(normalizeWallet(a.toUpperCase().replace('0X','0x')),a);assert.throws(()=>normalizeWallet('not a wallet'));});
test('exact balances preserve 18 decimals',()=>{assert.equal(formatAmount('0x0'),'0.0');assert.equal(formatAmount(1n),'0.000000000000000001');assert.equal(formatAmount(1234567890123456789n),'1.234567890123456789');});
test('whitelist never claims reciprocal approval',()=>{globalThis.localStorage={getItem:key=>key.endsWith(a)?JSON.stringify([b,b,a]):null};const html=whitelistView({wallet:a},String);assert.match(html,/reciprocal approval unknown/);assert.equal(html.split('data-remove-wallet=').length,2);assert.match(whitelistView({wallet:b},String),/No locally whitelisted wallets/);});

test('failed automatic wallet and quote reads stop until explicit retry',async()=>{
  const previousDocument=globalThis.document, previousFetch=globalThis.fetch;
  let balanceCalls=0,quoteCalls=0,renders=0;const handlers=new Map();
  globalThis.document={querySelector:selector=>({addEventListener:(_event,fn)=>handlers.set(selector,fn)}),querySelectorAll:()=>[]};
  globalThis.fetch=async()=>{quoteCalls++;throw Error('Synthetic quote outage');};
  const state={tab:'wallet',wallet:a,walletProvider:{request:async()=>{balanceCalls++;throw Error('Synthetic RPC outage');}}};
  const render=()=>{renders++;if(renders<10)bindLocalTools(state,render);};
  try{
    resetLocalTools();bindLocalTools(state,render);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(balanceCalls,1);assert.equal(quoteCalls,1);
    assert.match(walletReadsView(state,String),/Synthetic RPC outage/);
    assert.match(walletReadsView(state,String),/Synthetic quote outage/);
    assert.equal(renders,2);
    handlers.get('#read-balances')();handlers.get('#refresh-cad-quote')();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(balanceCalls,2);assert.equal(quoteCalls,2);
    assert.equal(renders,6);
  }finally{resetLocalTools();globalThis.document=previousDocument;globalThis.fetch=previousFetch;}
});
