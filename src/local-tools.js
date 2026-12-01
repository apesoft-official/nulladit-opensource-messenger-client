// Local-only wallet contact preferences. Never used as network authorization.
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const TOKEN = '0x332a8e2CeE5398D52616fCABd87966010C5A7a82';
const TOKEN_SYMBOL = 'NULL22';
const TOKEN_DECIMALS = 18;
let feedback='', busy=false, balances=null, balanceWallet='', generation=0, balanceAttemptedWallet='';
let cadQuote=null, cadQuoteBusy=false, cadQuoteFeedback='', cadQuoteAttempted=false, quoteGeneration=0;
export function resetLocalTools(){ generation++; feedback=''; busy=false; balances=null; balanceWallet=''; balanceAttemptedWallet=''; quoteGeneration++; cadQuote=null; cadQuoteBusy=false; cadQuoteFeedback=''; cadQuoteAttempted=false; }
export function normalizeWallet(value){ if(typeof value!=='string'||!ADDRESS.test(value.trim()))throw Error('Enter a valid EVM wallet address');return value.trim().toLowerCase(); }
const storageKey=wallet=>'nulladit:local-whitelist:v1:324:'+normalizeWallet(wallet);
function read(wallet){
  const value=JSON.parse(localStorage.getItem(storageKey(wallet))||'[]');
  if(!Array.isArray(value)||value.length>500)throw Error('Invalid local whitelist');
  return [...new Set(value.map(normalizeWallet))].filter(x=>x!==normalizeWallet(wallet));
}
function write(wallet,list){localStorage.setItem(storageKey(wallet),JSON.stringify(list));}
export function whitelistView(state,esc){
  let list=[], error='';
  try{list=read(state.wallet);}catch(e){error=e.message;}
  return `<div class="content-page local-tools"><h2>Wallet whitelist</h2><article class="card">
  <p>Approve wallets locally without a messaging node. These preferences are saved in this browser for the connected wallet only. They are not network permissions and do not reveal whether another person has approved you.</p>
  <p class="wallet-address">${esc(state.wallet)}</p>
  <form id="wallet-whitelist-form"><input name="wallet" placeholder="0x… wallet address" aria-label="Wallet to whitelist" required maxlength="42"><button>Add wallet</button></form>
  <p role="status">${esc(error||feedback)}</p>
  ${list.map(address=>`<div class="contact-row"><strong class="wallet-address">${esc(address)}</strong><small>Added by you · reciprocal approval unknown</small><button class="secondary" data-remove-wallet="${esc(address)}">Remove</button></div>`).join('')}
  ${list.length?'<button id="clear-local-whitelist" class="secondary">Clear all local approvals</button>':'<p>No locally whitelisted wallets yet.</p>'}
  </article><article class="card"><h3>Mutual approval</h3><p>Automatic added-you-back status requires an authenticated shared contact service. Until that service is available, reciprocal approval stays unknown. Local additions never unlock messaging.</p></article></div>`;
}
export function formatAmount(value, decimals=18){
  const n=BigInt(value);
  if(n<0n||!Number.isInteger(decimals)||decimals<0||decimals>36)throw Error('Invalid balance');
  const base=10n**BigInt(decimals), whole=n/base;
  if(decimals===0)return String(whole);
  const fraction=String(n%base).padStart(decimals,'0').replace(/0+$/,'');
  return fraction?String(whole)+'.'+fraction:String(whole)+'.0';
}

function decodeAbiString(value){
  if(typeof value!=='string'||!/^0x[0-9a-fA-F]+$/.test(value)||value.length%2!==0)throw Error('Token metadata unavailable');
  const bytes=Uint8Array.from(value.slice(2).match(/.{2}/g)||[],part=>parseInt(part,16));
  if(bytes.length===32)return new TextDecoder().decode(bytes).replace(/\0+$/,'');
  if(bytes.length<64)throw Error('Token metadata unavailable');
  const offset=Number(BigInt('0x'+Array.from(bytes.slice(0,32),b=>b.toString(16).padStart(2,'0')).join('')));
  if(!Number.isSafeInteger(offset)||offset+32>bytes.length)throw Error('Token metadata unavailable');
  const length=Number(BigInt('0x'+Array.from(bytes.slice(offset,offset+32),b=>b.toString(16).padStart(2,'0')).join('')));
  if(!Number.isSafeInteger(length)||length<0||offset+32+length>bytes.length)throw Error('Token metadata unavailable');
  return new TextDecoder('utf-8',{fatal:true}).decode(bytes.slice(offset+32,offset+32+length));
}

function resultHex(value){
  if(typeof value!=='string'||!/^0x[0-9a-fA-F]+$/.test(value))throw Error('Wallet RPC returned invalid data');
  return value;
}

export async function readWalletBalances(provider,wallet){
  const address=normalizeWallet(wallet);
  const chain=await provider.request({method:'eth_chainId'});
  if(typeof chain!=='string'||Number.parseInt(chain,16)!==324)throw Error('ZKsync Era wallet required');
  const accounts=await provider.request({method:'eth_accounts'});
  if(!Array.isArray(accounts)||!accounts.some(item=>typeof item==='string'&&item.toLowerCase()===address))throw Error('Connected account changed');
  const block=resultHex(await provider.request({method:'eth_blockNumber'}));
  const blockNumber=BigInt(block);
  if(blockNumber<=0n)throw Error('Wallet RPC returned an invalid block');
  const blockTag='0x'+blockNumber.toString(16);
  const [code,ethRaw,symbolRaw,decimalsRaw]=await Promise.all([
    provider.request({method:'eth_getCode',params:[TOKEN,blockTag]}),
    provider.request({method:'eth_getBalance',params:[address,blockTag]}),
    provider.request({method:'eth_call',params:[{to:TOKEN,data:'0x95d89b41'},blockTag]}),
    provider.request({method:'eth_call',params:[{to:TOKEN,data:'0x313ce567'},blockTag]})
  ]);
  if(typeof code!=='string'||!/^0x[0-9a-fA-F]+$/.test(code)||code==='0x')throw Error('NULL22 contract is unavailable on this network');
  const symbol=decodeAbiString(resultHex(symbolRaw));
  const decimalsValue=BigInt(resultHex(decimalsRaw));
  if(symbol!==TOKEN_SYMBOL||decimalsValue!==BigInt(TOKEN_DECIMALS))throw Error('NULL22 contract identity could not be verified');
  const tokenRaw=resultHex(await provider.request({method:'eth_call',params:[{to:TOKEN,data:'0x70a08231'+address.slice(2).padStart(64,'0')},blockTag]}));
  if(tokenRaw.length!==66)throw Error('NULL22 contract returned invalid balance data');
  const [finalChain,finalAccounts]=await Promise.all([
    provider.request({method:'eth_chainId'}),provider.request({method:'eth_accounts'})
  ]);
  if(Number.parseInt(finalChain,16)!==324||!Array.isArray(finalAccounts)||!finalAccounts.some(item=>typeof item==='string'&&item.toLowerCase()===address))throw Error('Wallet changed during balance lookup');
  return {
    eth:formatAmount(BigInt(resultHex(ethRaw))),
    ethRaw:BigInt(resultHex(ethRaw)).toString(),
    token:formatAmount(BigInt(tokenRaw),TOKEN_DECIMALS),
    tokenRaw:BigInt(tokenRaw).toString(),
    block:blockNumber.toString(),
    checkedAt:new Date().toISOString(),
    contract:TOKEN
  };
}

export async function readEthCadSpotQuote(fetcher=globalThis.fetch){
  if(typeof fetcher!=='function')throw Error('CAD price service is unavailable');
  const response=await fetcher('https://api.coinbase.com/v2/prices/ETH-CAD/spot',{
    method:'GET',cache:'no-store',credentials:'omit',redirect:'error',
    headers:{Accept:'application/json'},signal:AbortSignal.timeout(6000)
  });
  if(!response?.ok)throw Error('Live ETH-CAD quote is unavailable');
  const data=(await response.json())?.data;
  if(data?.base!=='ETH'||data?.currency!=='CAD'||typeof data?.amount!=='string'||
      !/^\d{1,12}(?:\.\d{1,6})?$/.test(data.amount)||!Number.isFinite(Number(data.amount))||Number(data.amount)<=0){
    throw Error('Price service returned an invalid ETH-CAD quote');
  }
  return {amount:data.amount,source:'Coinbase spot',receivedAt:new Date().toISOString()};
}

export function formatCadValue(rawBaseUnits,quote){
  const amount=BigInt(rawBaseUnits);
  if(amount<0n)throw Error('Invalid balance');
  if(amount===0n)return 'CA$0.00';
  if(!quote||typeof quote.amount!=='string'||!/^\d{1,12}(?:\.\d{1,6})?$/.test(quote.amount))return 'Unavailable';
  const [whole,fraction='']=quote.amount.split('.');
  const priceMicros=BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,'0'));
  const microCad=(amount*priceMicros)/(10n**18n);
  const cents=(microCad+5000n)/10000n;
  return 'CA$'+(cents/100n).toString()+'.'+(cents%100n).toString().padStart(2,'0');
}

export function walletReadsView(state,esc){
  const value=balances&&balanceWallet===state.wallet?.toLowerCase()?balances:null;
  const ethCad=value?formatCadValue(value.ethRaw,cadQuote):'Unavailable';
  const tokenCad=value?formatCadValue(value.tokenRaw,null):'Unavailable';
  const cadQuoteLabel=cadQuote?`Indicative ETH spot · ${cadQuote.source} · ${cadQuote.receivedAt}`:
    (cadQuoteBusy?'Fetching live ETH-CAD quote…':cadQuoteFeedback||'Live ETH-CAD quote unavailable');
  return `<div class="card-grid two wallet-balance-grid">
    <article class="card balance"><span>ETH · ZKsync Era</span><strong>${esc(value?.eth??'Not checked')}</strong><small>Native balance · chain 324</small><small>CAD value: ${esc(ethCad)}</small></article>
    <article class="card balance"><span>NULL22</span><strong>${esc(value?.token??'Not checked')}</strong><small>ERC-20 balance · verified symbol and decimals</small><small>CAD value: ${esc(tokenCad)}</small></article>
  </div><article class="card local-tools"><h3>Live wallet balances</h3>
    <p>Read-only values from the connected wallet RPC, sampled at one ZKsync Era block. No signature or transaction is requested.</p>
    <button id="read-balances" ${busy?'disabled':''}>${busy?'Reading…':'Refresh balances'}</button>
    <button id="refresh-cad-quote" class="secondary" ${cadQuoteBusy?'disabled':''}>${cadQuoteBusy?'Refreshing quote…':'Refresh ETH-CAD quote'}</button>
    <p role="status">${esc(feedback|| (value?`Block ${value.block} · checked ${value.checkedAt}`:'Balances have not been checked.'))}</p>
    <small>${esc(cadQuoteLabel)}. ETH amount is an indicative spot estimate, not a sale quote. NULL22 has no verified CAD market quote; a nonzero balance is shown as unavailable rather than assigned an invented value.</small>
    <small>NULL22 contract: ${esc(TOKEN)}. If the provider cannot verify the network and contract metadata, the balance remains unavailable rather than showing zero.</small>
  </article>`;
}
export function bindLocalTools(state,render){
  document.querySelector('#wallet-whitelist-form')?.addEventListener('submit',event=>{
    event.preventDefault();
    try{const wallet=normalizeWallet(state.wallet), address=normalizeWallet(new FormData(event.currentTarget).get('wallet'));if(wallet===address)throw Error('You cannot add your own wallet');const list=read(wallet);if(list.includes(address))throw Error('Wallet already added');if(list.length>=500)throw Error('Local whitelist limit reached');write(wallet,[...list,address]);feedback='Wallet added locally';}catch(e){feedback=e.message;}render();
  });
  document.querySelector('#clear-local-whitelist')?.addEventListener('click',()=>{
    if(!window.confirm('Delete all locally saved wallet approvals for this wallet on this browser?'))return;
    try{localStorage.removeItem(storageKey(state.wallet));feedback='Local approvals deleted';}catch(e){feedback=e.message;}render();
  });
  document.querySelectorAll('[data-remove-wallet]').forEach(button=>button.addEventListener('click',()=>{
    try{const wallet=normalizeWallet(state.wallet);write(wallet,read(wallet).filter(x=>x!==button.dataset.removeWallet));feedback='Local approval removed';}catch(e){feedback=e.message;}render();
  }));
  const readBalances=async({renderOnStart=true}={})=>{
    if(busy||!state.wallet)return;let wallet;
    try{wallet=normalizeWallet(state.wallet);}catch(e){feedback=e.message;render();return;}
    const attempt=++generation,provider=state.walletProvider;
    const active=()=>attempt===generation&&state.wallet?.toLowerCase()===wallet;
    balanceAttemptedWallet=wallet;busy=true;feedback='';balances=null;
    if(renderOnStart)render();
    try{
      if(!provider?.request)throw Error('Connected wallet provider unavailable');
      const value=await readWalletBalances(provider,wallet);
      if(active()){balances=value;balanceWallet=wallet;feedback='Both values were read at the same verified ZKsync Era block.';}
    }catch(e){if(active()){balances=null;balanceWallet='';feedback=e.message||'Balance lookup failed';}}
    finally{if(active()){busy=false;render();}}
  };
  document.querySelector('#read-balances')?.addEventListener('click',()=>void readBalances());
  const refreshQuote=async({renderOnStart=true}={})=>{
    if(cadQuoteBusy)return;
    const attempt=++quoteGeneration;
    cadQuoteAttempted=true;cadQuoteBusy=true;cadQuoteFeedback='';
    if(renderOnStart)render();
    try{const quote=await readEthCadSpotQuote();if(attempt===quoteGeneration)cadQuote=quote;}
    catch(error){if(attempt===quoteGeneration)cadQuoteFeedback=error?.message||'Live ETH-CAD quote unavailable';}
    finally{if(attempt===quoteGeneration){cadQuoteBusy=false;render();}}
  };
  document.querySelector('#refresh-cad-quote')?.addEventListener('click',()=>void refreshQuote());
  if(state.tab==='wallet'&&!cadQuoteAttempted&&!cadQuoteBusy)void refreshQuote({renderOnStart:false});
  if(state.tab==='wallet'&&ADDRESS.test(state.wallet||'')&&balanceAttemptedWallet!==state.wallet.toLowerCase()&&!busy)void readBalances({renderOnStart:false});
}
