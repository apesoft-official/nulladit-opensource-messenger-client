import { ensureEra, signOnEra, nodeBase } from './session-auth.js';
import { availableWalletKinds, selectProvider } from './wallet-selection.js';
import { formatAmount, whitelistView, walletReadsView, bindLocalTools, resetLocalTools } from './local-tools.js';
import { messengerView, bindMessenger, resetMessenger } from './messenger.js';
import { accountSnapshotView, bindAccountSnapshot, loadAccountSnapshot } from './account-snapshot.js';
import {
  authenticateWallet,
  generateNameOffer,
  registerTesterAccount,
  revokeSession, revokeSetupSession
} from './session-auth.js';

const registrar = window.NULLADIT_CONFIG?.messagingRegistrar;

const firstWords = [
  'Aurora', 'Birch', 'Boreal', 'Cedar', 'Copper',
  'Frost', 'Granite', 'Maple', 'Misty', 'Northern',
  'Pine', 'Prairie', 'River', 'Rocky', 'Silver',
  'Spruce', 'Timber', 'Tundra', 'Wild', 'Winter'
];

const secondWords = [
  'Bear', 'Beaver', 'Caribou', 'Creek', 'Falcon',
  'Harbour', 'Lake', 'Loon', 'Moose', 'Otter',
  'Owl', 'Pines', 'Raven', 'Ridge', 'River',
  'Trail', 'Valley', 'Wolf', 'Woods', 'Yukon'
];


const LOCAL_OPERATOR_MODE = location.protocol === 'http:' && location.hostname === '127.0.0.1' && location.port === '8765';
let localHealthAutoCheckStarted = false;

function storedWalletKind() {
  try {
    const value = localStorage.getItem('nulladit.wallet-kind');
    return value === 'metamask' || value === 'coinbase' ? value : '';
  } catch {
    return '';
  }
}

let localWalletAutoPromptStarted = false;
let waitingForLocalWalletChoice = false;

const state = {
  tab: 'messages',
  candidate: 'Cedar Loon 4827',
  selectedNode: null,
  autoSelect: true,
  strictRelays: true,
  wallet: null,
  walletProvider: null,
  walletKind: storedWalletKind(),
  walletError: '',
  session: null,
  walletOnly: false,
  accountSnapshot: null,
  accountSnapshotBusy: false,
  accountSnapshotError: '',
  sessionWallet: null,
  identity: null,
  sessionExpires: null,
  authBusy: false,
  needsRegistration: false,
  setupToken: null,
  setupExpires: null,
  nameOffer: null,
  showAccountSetup: false,
  localHealth: null,
  localHealthBusy: false,
  localNodeInfo: null,
  localNodeMessage: '',
  discoveredNodes: [],
  discoveryMessage: 'Network discovery has not run yet.',
};



const nav = [
  ['messages', 'Messages'],
  ['contacts', 'Whitelist'],
  ['my-node', 'My Node'],
  ['active-nodes', 'Active Nodes'],
  ['wallet', 'Wallet'],
  ['updates', 'Updates'],
  ['governance', 'PoS Proposals & Voting'],
  ['settings', 'Settings'],
];

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;',
    '"': '&quot;', "'": '&#39;'
  })[char]);
}

function logo() {
  return '<img class="logo-image" src="/nulladit-loon-mark.svg" alt="NULLADIT loon">';
}

function statusPill(text, tone = 'safe') {
  return `<span class="status-pill ${tone}">${escapeHTML(text)}</span>`;
}

function contactWhitelistView() {
  if (!state.session) return whitelistView(state, escapeHTML);
  const template = document.createElement('template');
  template.innerHTML = messengerView(state, escapeHTML);
  const panel = template.content.querySelector('.contact-panel');
  panel.querySelector('h2').textContent = 'Whitelist';
  panel.querySelector('#refresh-inbox')?.remove();
  panel.querySelector('#gateway-health')?.remove();
  return panel.outerHTML + '<section class="card"><h3>Who added me back</h3><div id="approval-status" role="status">Checking approvals…</div><button id="refresh-approvals">Refresh approvals</button></section><details><summary>Local wallet preferences</summary>' + whitelistView(state, escapeHTML) + '</details>';
}

async function refreshApprovals() {
  const output = document.querySelector('#approval-status');
  if (!output || !state.session) return;
  const token = state.session;
  const identity = state.identity;
  try {
    const response = await fetch(new URL('/contacts', nodeBase()), {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({session_token: token}), credentials: 'include',
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw Error();
    const result = await response.json();
    if (result.identity !== identity || !Array.isArray(result.contacts)) throw Error();
    if (!output.isConnected || token !== state.session) return;
    const rows = result.contacts.map(contact => {
      const row = document.createElement('p');
      const status = contact.mutual === true ? 'Added you back' :
        contact.mutual === false ? 'Awaiting their approval' : 'Approval status unavailable';
      row.textContent = contact.identity + ' · ' + status;
      return row;
    });
    output.replaceChildren(...rows);
    if (!rows.length) output.textContent = 'No saved messaging contacts.';
  } catch {
    if (output.isConnected && token === state.session) output.textContent = 'Approval status unavailable. Refresh to retry.';
  }
}

function messagesView() {
  if (state.session && state.walletOnly) return accountSnapshotView(state, escapeHTML);
  if (state.session) return messengerView(state, escapeHTML);
  return '<div class="content-page"><h2>Messages</h2><article class="card"><h3>Messaging unavailable</h3><p>Connect to the node and authenticate your account to access encrypted conversations. No messages are loaded in local mode.</p></article></div>';
}

function myNodeView() {
  const enabled = state.localNodeInfo?.node_enabled === true;
  const known = state.localNodeInfo?.node_enabled === false;
  return `
    <div class="content-page">
      <div class="page-title">
        <div><p class="eyebrow">Operator console</p><h2>My Node</h2></div>
        ${statusPill(enabled ? 'Node on' : known ? 'Node off' : 'Status not verified', enabled ? 'safe' : 'warning')}
      </div>
      <div class="card-grid two">
        <article class="card">
          <h3>Node status</h3>
          <div class="metric">${enabled ? 'On' : known ? 'Off' : 'Not checked'}</div>
          <p>${state.localHealth ? 'This device’s node: ' + escapeHTML(state.localHealth) : 'This controls the node running on this device.'}</p>
          ${LOCAL_OPERATOR_MODE ? `<button id="node-toggle" ${state.localHealthBusy || !state.localNodeInfo ? 'disabled' : ''}>${state.localHealthBusy ? 'Updating…' : enabled ? 'Turn node off' : 'Turn node on'}</button>` : '<p>Node controls are available in the installed client.</p>'}
          <button id="local-health" ${state.localHealthBusy || !LOCAL_OPERATOR_MODE ? 'disabled' : ''}>${state.localHealthBusy ? 'Checking…' : 'Refresh node status'}</button>
          <p role="status">${escapeHTML(state.localNodeMessage)}</p>
          <small>Turning the node off stops its local node process. The dashboard stays open. Mining remains paused.</small>
        </article>
        <article class="card">
          <h3>Network discovery</h3>
          <div class="metric">${state.discoveredNodes.length} found</div>
          <p>${escapeHTML(state.discoveryMessage)}</p>
          <button id="refresh-nodes" ${state.localHealthBusy || !LOCAL_OPERATOR_MODE ? 'disabled' : ''}>Refresh found nodes</button>
        </article>
      </div>
      <article class="card">
        <h3>Operator support</h3>
        <p>Verified working node operators may contact <strong>apesoft.eth</strong> through dedicated support for setup assistance, a support ticket, or to report malicious wallet activity observed through your node.</p>
        <button disabled>Open operator support</button><small>Working-node eligibility verification and encrypted support transport are not connected yet. Private chat permissions are unchanged.</small>
      </article>
      <article class="card">
        <h3>Diagnostics sharing</h3>
        <p>Diagnostic logs are never sent automatically. Message content and encryption keys are never included.</p>
        <label class="toggle-row"><input type="checkbox" disabled><span>Share selected diagnostics with a support ticket</span></label>
      </article>
    </div>
  `;
}

function activeNodesView() {
  const rows = state.discoveredNodes.map((node) => `
    <article class="node-card">
      <div>
        <div class="node-title">
          <h3>${escapeHTML(node.node_id)}</h3>
          ${statusPill('Reachable · identity verified', 'safe')}
        </div>
        <p>${escapeHTML(node.endpoint)}</p>
        <small>Found through configured, signature-verified network discovery.</small>
      </div>
    </article>
  `).join('');
  const empty = LOCAL_OPERATOR_MODE
    ? `<article class="card"><h3>No verified nodes found by this device</h3><p>${escapeHTML(state.discoveryMessage)}</p></article>`
    : '<article class="card"><h3>Open the installed client</h3><p>Verified network discovery is shown in the installed operator dashboard.</p></article>';
  return `
    <div class="content-page">
      <div class="page-title">
        <div><p class="eyebrow">NULLADIT network</p><h2>Found nodes</h2></div>
        ${statusPill(LOCAL_OPERATOR_MODE ? `${state.discoveredNodes.length} found` : 'Installed client required', LOCAL_OPERATOR_MODE && state.discoveredNodes.length ? 'safe' : 'warning')}
      </div>
      <article class="card selection-card">
        <p>Only nodes returned by configured, signature-verified discovery are listed here. A local node or a placeholder is never presented as a network peer.</p>
        <button id="refresh-nodes" ${state.localHealthBusy || !LOCAL_OPERATOR_MODE ? 'disabled' : ''}>Refresh found nodes</button>
      </article>
      <div class="node-list">${rows || empty}</div>
    </div>
  `;
}

function walletView() {
  return `
    <div class="content-page">
      <div class="page-title">
        <div>
          <p class="eyebrow">ZKsync Era · Chain 324</p>
          <h2>Wallet</h2>
        </div>
        ${state.wallet
  ? statusPill('Connected · Chain 324', 'safe')
  : statusPill('Disconnected', 'neutral')}
      </div>

      <article class="card">
        <h3>Browser wallet</h3>
        <p id="wallet-feedback">
          ${state.wallet
            ? `Connected: ${escapeHTML(state.wallet)}`
            : escapeHTML(
                state.walletError ||
                'Connect the wallet that will own this account.'
              )}
        </p>
        <button id="connect-wallet" ${state.wallet ? "disabled" : ""}>
          ${state.wallet ? 'Wallet connected' : 'Connect wallet'}
        </button>
        <small>
          Console access requires a fresh wallet signature; no payment or network authorization is implied.
        </small>
      </article>

      <div class="card-grid three">
        <article class="card balance">
          <span>$NULL22</span><strong>—</strong><small>See live balances below</small>
        </article>
        <article class="card balance">
          <span>Retirement Bonds</span><strong>—</strong><small>Not connected</small>
        </article>
        <article class="card balance">
          <span>Unclaimed node earnings</span><strong>—</strong>
          <button disabled>Claim</button>
        </article>
      </div>

      ${walletReadsView(state, escapeHTML)}
      <article class="card notice">
        <h3>Transfer-tax notice</h3>
        <p>
          NULLADIT intends a 1% transfer tax payable to Apesoft Canada
          to help fund security updates. The console must confirm actual
          contract enforcement before displaying the tax as active.
        </p>
      </article>
    </div>
  `;
}

function updatesView() {
  return `
    <div class="content-page">
      <div class="page-title">
        <div>
          <p class="eyebrow">Operator choice</p>
          <h2>Proposed Updates</h2>
        </div>
        ${statusPill('Proposal service unavailable', 'warning')}
      </div>

      <article class="card">
        <h3>Update availability not verified</h3>
        <p>
          A future proposal will show its version, proof-of-service scope,
          three-constituency approval record, source fingerprint, and any
          government-mandated or access-affecting flag.
        </p>
        <div class="button-row">
          <button disabled>Accept with wallet signature</button>
          <button class="secondary" disabled>Reject</button>
        </div>
      </article>

      <article class="card warning-card">
        <h3>Node operators retain the choice</h3>
        <p>
          Flagged updates remain visible. Users may exclude nodes that
          installed a government-mandated access change.
        </p>
      </article>
    </div>

  `;
}

function governanceView() {
  return `<div class="content-page">
    <div class="page-title"><div><p class="eyebrow">NULL22 · Network governance</p><h2>Proof-of-Service Proposals &amp; Voting</h2></div>${statusPill('Preview · voting unavailable','warning')}</div>
    <article class="card"><h3>Proposal registry</h3><p>No live proposal registry is connected. Proposal availability, eligibility and results cannot yet be verified. No ballots or signatures are collected by this preview.</p><small>Only Apesoft Canada may propose proof-standard upgrades.</small></article>
    <div class="card-grid three">
      <article class="card balance"><span>Apesoft Canada</span><strong>⅓</strong><small>Corporate vote only; optional abstention</small></article>
      <article class="card balance"><span>Independent operators</span><strong>⅓</strong><small>One vote per verified operator · 90 days of service</small></article>
      <article class="card balance"><span>Independent NULL22 holders</span><strong>⅓</strong><small>Proportional holdings · 30-day historical snapshot</small></article>
    </div>
    <article class="card"><h3>Voting rules</h3><p>Two-thirds approval of active voting weight; 50% participation in each independent constituency. When Apesoft abstains or does not vote, operators and token holders each carry half of active voting weight. Apesoft-controlled nodes and holdings cannot vote in either independent bloc.</p><p>30-day ballot period · seven-day execution delay · seven-day historical proof migration.</p></article>
    <article class="card"><h3>Cast your vote</h3><p>Wallet connection does not establish governance eligibility. A verified election, constituency and snapshot proof are required.</p><div class="button-row"><button disabled>Vote yes</button><button class="secondary" disabled>Vote no</button></div><small>No vote will be stored, signed or submitted in preview mode.</small></article>
    <article class="card warning-card"><h3>Scope and operator choice</h3><p>Proof-standard proposals do not confer adjudication or confiscation powers. Operators choose whether to install updates; obsolete standards may cease to qualify for new rewards. Previously authorized rewards remain protected.</p></article>
  </div>`;
}

function settingsView() {
  return `
    <div class="content-page">
      <div class="page-title">
        <div>
          <p class="eyebrow">Account and privacy</p>
          <h2>Settings</h2>
        </div>
      </div>

      <article class="card name-card">
        <div>
          <p class="eyebrow">Permanent network name</p>
          <h3>${escapeHTML(state.identity || 'Not authenticated')}</h3>
          <p>
            Generate another name until you find one you like.
            Once wallet-signed and locked, it can never be changed,
            transferred, or used by another account or node.
          </p>
        </div>
        <div class="button-row">
          <button id="generate-name" class="secondary" disabled>
            Generate new name
          </button>
          <button id="lock-name" disabled>Lock with wallet signature</button>
        </div>
        <small id="name-feedback">
          ${state.session ? 'Wallet-bound preview account' : 'Network account not verified'}
        </small>
      </article>

      <article class="card">
        <label class="toggle-row">
          <input id="strict-relays" type="checkbox" disabled
            ${state.strictRelays ? 'checked' : ''}>
          <span>
            <strong>Exclude access-flagged or unknown nodes</strong>
            <small>No silent fallback outside these parameters.</small>
          </span>
        </label>
      </article>
    </div>
  `;
}

function view() {
  if (state.tab === 'contacts') return contactWhitelistView();
  if (state.tab === 'messages') return messagesView();
  if (state.tab === 'my-node') return myNodeView();
  if (state.tab === 'active-nodes') return activeNodesView();
  if (state.tab === 'wallet') return walletView();
  if (state.tab === 'updates') return updatesView();
  if (state.tab === 'governance') return governanceView();
  return settingsView();
}

function candidate() {
  const first =
    firstWords[Math.floor(Math.random() * firstWords.length)];
  const second =
    secondWords[Math.floor(Math.random() * secondWords.length)];
  const number = 1000 + Math.floor(Math.random() * 9000);
  return `${first} ${second} ${number}`;
}

const boundProviders = new WeakSet();
let authGeneration = 0;
let sessionExpiryTimer = null;
let walletContextTimer = null;

const registrationFeeNotice = 'New messaging accounts cost US$10.00, payable in ETH on ZKsync Era. Authorized fee-exempt wallets pay US$0.00. ' + (registrar ? 'Network gas is separate.' : 'This client currently supports fee-exempt registration only.');

function confirmRegistrationQuote(message) {
  const dialog = document.createElement('dialog');
  const form = document.createElement('form');
  form.method = 'dialog';
  const quote = document.createElement('p');
  quote.textContent = message;
  const cancel = document.createElement('button');
  cancel.value = 'cancel';
  cancel.textContent = 'Cancel';
  const approve = document.createElement('button');
  approve.value = 'approve';
  approve.textContent = 'Continue to wallet';
  const actions = document.createElement('div');
  actions.className = 'registration-quote-actions';
  actions.append(cancel, approve);
  form.append(quote, actions);
  dialog.append(form);
  document.body.append(dialog);
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'approve');
    }, { once: true });
    dialog.showModal();
  });
}

async function showRegistrationPrice(output) {
  const provider = state.walletProvider;
  const pricing = '0xdEbbc5932516c6FC083b2F2B8aAd823402f148B5';
  try {
    const readChain = () => provider.request({ method: 'eth_chainId' });
    if (Number(await readChain()) !== 324) throw Error();
    const block = await provider.request({ method: 'eth_blockNumber' });
    if (!/^0x[0-9a-f]+$/i.test(block)) throw Error();
    const read = data => provider.request({
      method: 'eth_call', params: [{ to: pricing, data }, block]
    });
    // REGISTRATION_USD() and registrationFeeWei() from NVSPRegistrationPricing.
    const [usd, wei] = await Promise.all([read('0x4ce27318'), read('0x5b9d2b61')]);
    if (![usd, wei].every(value => /^0x[0-9a-f]{64}$/i.test(value)) ||
        BigInt(usd) !== 10n || BigInt(wei) === 0n || Number(await readChain()) !== 324) throw Error();
    output.textContent = 'Standard registration fee at block ' + BigInt(block) +
      ': US$10.00 (' + formatAmount(wei) + ' ETH), plus network gas.';
  } catch {
    output.textContent = 'Live ETH quote unavailable. Paid registration is unavailable.';
  }
}

function accountSetupGate() {
  return `
    <main class="auth-page">
      <section class="auth-card account-setup-card">
        ${logo()}
        <p class="eyebrow">Permanent network name</p>
        <h1>${escapeHTML(state.candidate)}</h1>
        <p class="auth-copy">
          Generate another name until you find one you like.
          Once locked, it is permanent and globally reserved.
        </p>
        <p class="auth-copy">${registrationFeeNotice}</p>
        <p id="registration-quote" role="status">Reading the registration contract…</p>
        <button id="generate-setup-name" class="secondary">
          Generate new name
        </button>
        <button id="lock-setup-name">
          Review registration fee and lock name
        </button>
        <p class="auth-status">
          ${escapeHTML(state.walletError || 'Wallet verified · candidate not locked')}
        </p>
        <small>
          Signing a name reservation does not pay the registration fee.
        </small>
      </section>
    </main>
  `;
}

function authenticationGate() {
  if (state.showAccountSetup) return accountSetupGate();
  const status = state.authBusy
    ? 'Check your wallet to continue.'
    : state.needsRegistration
      ? 'Wallet verified. This browser needs account setup.'
      : state.walletError ||
        'Connect your ZKsync Era wallet to open the console.';

  return `
    <main class="auth-page">
      <section class="auth-card">
        ${logo()}
        <p class="eyebrow">Inviolable conversations</p>
        <h1>NULLADIT</h1>
        <p class="auth-copy">
          The installed controller asks your selected wallet for a one-time signature to unlock this browser.
          You must approve it in your wallet. No transaction or payment is requested; messaging sign-in needs
          a separate, fresh challenge from the live gateway.
        </p>
        <p class="auth-copy">${registrationFeeNotice}</p>
        <label for="wallet-choice">Choose your wallet</label>
        <select id="wallet-choice" ${state.authBusy?'disabled':''}>
          <option value="" disabled ${!state.walletKind?'selected':''}>Choose a wallet</option>
          <option value="metamask" ${state.walletKind==='metamask'?'selected':''}>MetaMask</option>
          <option value="coinbase" ${state.walletKind==='coinbase'?'selected':''}>Coinbase Wallet</option>
        </select>
        <button id="connect-and-authenticate"
          ${state.authBusy || state.needsRegistration ? 'disabled' : ''}>
          ${state.authBusy ? 'Waiting for wallet…' : 'Connect selected wallet'}
        </button>
        <p class="auth-status" role="status">${escapeHTML(status)}</p>
        <details id="network-settings" ${status.startsWith('Wallet stopped while') ? 'open' : ''}>
          <summary>Copy ZKsync Era network settings</summary>
          ${[
            ['Network name', 'ZKsync Era Mainnet'], ['Chain ID', '324'],
            ['Currency symbol', 'ETH'], ['RPC URL', 'https://mainnet.era.zksync.io'],
            ['Block explorer URL', 'https://explorer.zksync.io']
          ].map(([label, value]) => `<div><label>${label}<input readonly value="${value}"></label>
            <button type="button" data-copy-network aria-label="Copy ${label}">Copy</button></div>`).join('')}
          <span role="status" data-copy-status></span>
        </details>
        ${state.needsRegistration ? `
          <button id="begin-account-setup" class="secondary" disabled>
            Account setup is the next sweep
          </button>
        ` : ''}
        <small>
          Session ends on refresh, connection loss, wallet disconnect,
          account change, chain change, or server expiry.
        </small>
      </section>
    </main>
  `;
}

async function clearSession(reason, revoke = true) {
  const token = state.session;
  const setupToken = state.setupToken;
  authGeneration++;
  resetMessenger();
  resetLocalTools();
  state.setupToken = null;
  state.setupExpires = null;
  state.nameOffer = null;
  state.showAccountSetup = false;
  state.needsRegistration = false;

  state.session = null; state.walletOnly = false;
  state.sessionWallet = null;
  state.identity = null;
  state.sessionExpires = null;
  state.wallet = null;
  state.walletProvider = null;
  state.tab = 'messages';
  state.walletError = reason || 'Session ended.';
  state.authBusy = false;

  if (sessionExpiryTimer) {
    clearTimeout(sessionExpiryTimer);
    sessionExpiryTimer = null;
  }
  if (walletContextTimer) {
    clearTimeout(walletContextTimer);
    walletContextTimer = null;
  }

  renderConsole();

  if (revoke && token && navigator.onLine) {
    await revokeSession(token);
  }
  if (revoke && setupToken && navigator.onLine) await revokeSetupSession(setupToken);
}

function bindProviderEvents(provider) {
  if (boundProviders.has(provider) || !provider?.on) return;
  boundProviders.add(provider);

  provider.on('accountsChanged', () => {
    if(state.walletProvider!==provider)return;
    clearSession('Wallet account changed. Sign in again.');
  });
  provider.on('chainChanged', (chainHex) => {
    if (state.walletProvider===provider && Number.parseInt(chainHex, 16) !== 324) {
      clearSession('Wallet left ZKsync Era. Sign in again.');
    }
  });
  provider.on('disconnect', () => {
    if(state.walletProvider===provider)clearSession('Wallet disconnected.');
  });
}

function scheduleSessionExpiry(expires) {
  if (sessionExpiryTimer) clearTimeout(sessionExpiryTimer);

  const delay = Math.max(0, (expires * 1000) - Date.now());
  sessionExpiryTimer = setTimeout(() => {
    clearSession('Session expired. Sign in again.');
  }, delay);
}

async function validateSessionWallet(token = state.session) {
  if (!token || state.session !== token) return false;
  const wallet = state.sessionWallet;
  const provider = state.walletProvider;
  if (!wallet || !provider?.request) {
    await clearSession('Active wallet could not be verified. Sign in again.');
    return false;
  }

  try {
    const [accounts, chainHex] = await Promise.all([
      provider.request({ method: 'eth_accounts' }),
      provider.request({ method: 'eth_chainId' }),
    ]);
    if (state.session !== token) return false;
    if (accounts?.[0]?.toLowerCase() !== wallet.toLowerCase() ||
        Number.parseInt(chainHex, 16) !== 324) {
      await clearSession('Wallet changed or disconnected. Sign in again.');
      return false;
    }
    return true;
  } catch {
    if (state.session === token) {
      await clearSession('Active wallet could not be verified. Session ended.');
    }
    return false;
  }
}

function scheduleWalletContextCheck(token) {
  if (walletContextTimer) clearTimeout(walletContextTimer);
  const check = async () => {
    if (state.session !== token) return;
    if (await validateSessionWallet(token) && state.session === token) {
      walletContextTimer = setTimeout(check, 2000);
    }
  };
  walletContextTimer = setTimeout(check, 1500);
}

window.addEventListener('focus', () => {
  if (state.session) void validateSessionWallet(state.session);
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.session) {
    void validateSessionWallet(state.session);
  }
});

async function connectBrowserWallet() {
  const attempt = ++authGeneration;
  state.walletError = '';
  state.needsRegistration = false;
  state.authBusy = true;
  renderConsole();

  try {
    if (!['metamask', 'coinbase'].includes(state.walletKind)) {
      throw new Error('Choose MetaMask or Coinbase Wallet first.');
    }
    const provider = selectProvider(state.walletKind);
    if (!provider?.request) {
      throw new Error('Compatible browser wallet not detected');
    }

    let accountPickerAvailable = true;
    try {
      await provider.request({
        method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }]
      });
    } catch (error) {
      if (![4200, -32601].includes(Number(error?.code))) throw error;
      accountPickerAvailable = false;
    }
    const accounts = await provider.request({
      method: 'eth_requestAccounts'
    });
    const wallet = accounts?.[0];

    if (!/^0x[a-fA-F0-9]{40}$/.test(wallet || '')) {
      throw new Error('Wallet did not provide a valid address');
    }

    if (!accountPickerAvailable && !window.confirm(
      'Connect NULLADIT with this address?\n' + wallet +
      '\nIf you intended another address, cancel and change the account connected to nulladit.org in your wallet.'
    )) throw new Error('Wallet connection cancelled.');
    if (attempt !== authGeneration) return;
    await ensureEra(provider, wallet);

    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2,'0')).join('');
    const expires = Math.floor(Date.now() / 1000) + 300;
    const message = [
      'NULLADIT Wallet Access',
      'Action: Unlock this browser console',
      'Purpose: Prove control of this wallet so this browser can open the NULLADIT console at the origin below.',
      'This signature unlocks only this browser console. It does not sign you in to a messaging account.',
      'Messaging sign-in requires a separate fresh gateway challenge. Review that request separately before signing.',
      'No transaction or payment is requested. This is not a blockchain transaction. It does not transfer funds or approve tokens.',
      'Origin: ' + location.origin,
      'Wallet: ' + wallet.toLowerCase(),
      'Network: ZKsync Era Mainnet (Chain ID: 324)',
      'Nonce: ' + nonce,
      'Expires (UTC): ' + new Date(expires * 1000).toISOString(),
      'Only approve if you initiated this action on the displayed origin.'
    ].join('\n');
    const signature = await signOnEra(provider,wallet,message,expires);
    if (!/^0x[0-9a-fA-F]{130}$/.test(signature || '')) throw new Error('Wallet signature required');
    const { secp256k1 } = await import('@noble/curves/secp256k1');
    const { keccak_256 } = await import('@noble/hashes/sha3');
    const encoder = new TextEncoder();
    const bytes = encoder.encode(message);
    const prefix = encoder.encode('\x19Ethereum Signed Message:\n'+bytes.length);
    const payload = new Uint8Array(prefix.length+bytes.length);
    payload.set(prefix); payload.set(bytes,prefix.length);
    const recovery = Number.parseInt(signature.slice(-2),16)-27;
    if (recovery !== 0 && recovery !== 1) throw new Error('Invalid signature recovery ID');
    const recovered = secp256k1.Signature.fromCompact(signature.slice(2,-2)).addRecoveryBit(recovery).recoverPublicKey(keccak_256(payload)).toRawBytes(false);
    const signer = '0x'+Array.from(keccak_256(recovered.slice(1)).slice(-20),b=>b.toString(16).padStart(2,'0')).join('');
    if (signer !== wallet.toLowerCase()) throw new Error('Wallet signature mismatch');
    const currentAccounts = await provider.request({method:'eth_accounts'});
    const currentChain = await provider.request({method:'eth_chainId'});
    if (currentAccounts?.[0]?.toLowerCase() !== wallet.toLowerCase() || Number.parseInt(currentChain,16) !== 324) throw new Error('Wallet changed during authentication');
    if (attempt !== authGeneration) return;
    state.wallet = wallet;
    state.walletProvider = provider;
    try { localStorage.setItem('nulladit.wallet-kind', state.walletKind); } catch {}
    bindProviderEvents(provider);
    state.walletError = '';


  } catch (error) {
    if (attempt !== authGeneration) return;
    state.wallet = null;
    state.walletProvider = null;
    state.needsRegistration = false;
    state.showAccountSetup = false;
    state.walletError =
      error?.code === 4001
        ? 'Wallet request cancelled.'
        : error?.message || 'Wallet authentication failed.';
  } finally {
    if (attempt === authGeneration) {
      state.authBusy = false;
      renderConsole();
      if (state.wallet && !state.session) {
        void connectNodeSession();
      }
    }
  }
}

async function connectNodeSession(createAccount = false, accountName = '') {
  if (!state.wallet || state.session || state.authBusy) return;
  const attempt = ++authGeneration;
  const wallet = state.wallet;
  const provider = state.walletProvider;
  state.authBusy = true;
  state.walletError = '';
  renderConsole();
  try {
    const result = await authenticateWallet(provider, wallet, { createAccount, accountName });
    if (attempt !== authGeneration) { if (result.token) await revokeSession(result.token); if (result.setupToken) await revokeSetupSession(result.setupToken); return; }

    if (result.needsRegistration) {
      if (!registrar || result.messagingRegistrar?.toLowerCase() !== registrar.toLowerCase()) {
        await revokeSetupSession(result.setupToken);
        throw Error('Gateway is not ready for this registration contract. No payment requested.');
      }
      state.needsRegistration = true;
      state.setupToken = result.setupToken;
      state.setupExpires = result.setupExpires;
      const offer = await generateNameOffer(result.setupToken);
      if (attempt !== authGeneration) { await revokeSetupSession(result.setupToken); return; }
      state.candidate = offer.network_name;
      state.nameOffer = offer.offer_token;
      state.showAccountSetup = true;
      scheduleSessionExpiry(result.setupExpires);
      state.walletError = '';
      return;
    }

    state.walletOnly = result.walletOnly === true;
    state.session = result.token;
    state.sessionWallet = wallet;
    state.identity = result.identity;
    state.sessionExpires = result.expires;
    scheduleSessionExpiry(result.expires);
    scheduleWalletContextCheck(result.token);
    if (state.walletOnly) void loadAccountSnapshot(state).then(renderConsole);

  } catch (error) {
    if (attempt !== authGeneration) return;
    const setupToken = state.setupToken;
    state.setupToken = null;
    state.nameOffer = null;
    state.needsRegistration = false;
    state.showAccountSetup = false;
    state.walletError = (createAccount ? 'Account creation incomplete: ' : 'Messaging sign-in incomplete: ') + (error?.message || 'Connection failed') + '. Local wallet access remains available.';
    if (setupToken) void revokeSetupSession(setupToken);
  } finally {
    if (attempt === authGeneration) { state.authBusy = false; renderConsole(); }
  }
}

window.addEventListener('offline', () => {
  authGeneration++; resetMessenger(); state.session = null; state.walletOnly = false; state.sessionWallet = null; state.identity = null; state.sessionExpires = null; state.setupToken = null; state.showAccountSetup = false; state.needsRegistration = false; state.authBusy = false; state.walletError = 'Internet offline. Local tools remain available.'; if (sessionExpiryTimer) clearTimeout(sessionExpiryTimer); if (walletContextTimer) { clearTimeout(walletContextTimer); walletContextTimer = null; } renderConsole();
});


async function refreshLocalNodeHealth() {
  if (state.localHealthBusy || !LOCAL_OPERATOR_MODE) return;
  state.localHealthBusy = true;
  state.localNodeMessage = '';
  const attempt = authGeneration;
  renderConsole();
  try {
    const response = await fetch('/health', {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3000)
    });
    const data = await response.json();
    if (!response.ok || data.service !== 'NULLADIT' || data.control !== true ||
        typeof data.node_enabled !== 'boolean' || attempt !== authGeneration) {
      throw Error();
    }
    state.localNodeInfo = data;
    state.localHealth = /^nd-[0-9a-f]{64}$/.test(data.node || '') ? data.node : null;
    const nodesResponse = await fetch('/nodes', {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000)
    });
    const nodesData = await nodesResponse.json();
    if (!nodesResponse.ok || !Array.isArray(nodesData.nodes) || attempt !== authGeneration) {
      throw Error();
    }
    state.discoveredNodes = nodesData.nodes.filter(node =>
      node && typeof node.node_id === 'string' &&
      /^nd-[0-9a-f]{64}$/.test(node.node_id) &&
      typeof node.endpoint === 'string'
    ).slice(0, 256);
    state.discoveryMessage = typeof nodesData.message === 'string'
      ? nodesData.message
      : nodesData.discovery_configured
        ? 'Nodes are refreshed from configured verified network sources.'
        : 'No trusted, multi-source network directory is configured for this installer.';
  } catch {
    state.localNodeInfo = null;
    state.localHealth = null;
    state.discoveredNodes = [];
    state.discoveryMessage = 'Verified network discovery is unavailable. No nodes are being assumed or listed.';
  } finally {
    state.localHealthBusy = false;
    renderConsole();
  }
}

async function setLocalNodeEnabled(enabled) {
  if (!LOCAL_OPERATOR_MODE || state.localHealthBusy || !state.localNodeInfo) return;
  state.localHealthBusy = true;
  state.localNodeMessage = '';
  renderConsole();
  try {
    const response = await fetch('/node/control', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({enabled}),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json();
    if (!response.ok || data.service !== 'NULLADIT' ||
        data.node_enabled !== enabled) throw Error();
    state.localNodeInfo = data;
    state.localHealth = /^nd-[0-9a-f]{64}$/.test(data.node || '') ? data.node : null;
    state.localNodeMessage = enabled ? 'Local node started.' : 'Local node stopped.';
    await refreshLocalNodeHealth();
  } catch {
    state.localNodeMessage = 'Node control failed. The node status was not changed.';
    state.localHealthBusy = false;
    renderConsole();
  }
}

async function enrollLocalNode() {
  const info = state.localNodeInfo;
  if (!LOCAL_OPERATOR_MODE || !state.wallet || !state.walletProvider ||
      !info?.contract_enforcement ||
      !/^0x[0-9a-fA-F]{40}$/.test(info.peer_registry || '')) return;
  try {
    state.localHealthBusy = true;
    state.localNodeMessage = 'Preparing permissionless node enrollment…';
    renderConsole();
    await ensureEra(state.walletProvider, state.wallet);
    const raw = Uint8Array.from(
      atob(info.public_key), character => character.charCodeAt(0)
    );
    if (raw.length !== 32) throw Error('Invalid local node public key');
    const { keccak_256 } = await import('@noble/hashes/sha3');
    const selector = [...keccak_256(new TextEncoder().encode('enroll(bytes32)')).slice(0,4)]
      .map(byte => byte.toString(16).padStart(2,'0')).join('');
    const key = [...raw].map(byte => byte.toString(16).padStart(2,'0')).join('');
    const hash = await state.walletProvider.request({
      method: 'eth_sendTransaction',
      params: [{
        from: state.wallet,
        to: info.peer_registry,
        data: '0x' + selector + key,
        value: '0x0',
      }],
    });
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash || '')) {
      throw Error('Wallet did not return a transaction hash');
    }
    state.localNodeMessage = 'Enrollment submitted. The node will announce itself automatically after finalization. Transaction: ' + hash;
  } catch (error) {
    state.localNodeMessage = error?.code === 4001
      ? 'Node enrollment cancelled.'
      : error?.message || 'Node enrollment failed.';
  } finally {
    state.localHealthBusy = false;
    renderConsole();
  }
}

function bind() {
  document.querySelector('#local-health')?.addEventListener('click', refreshLocalNodeHealth);
  document.querySelector('#refresh-nodes')?.addEventListener('click', refreshLocalNodeHealth);
  document.querySelector('#node-toggle')?.addEventListener('click', () => {
    void setLocalNodeEnabled(state.localNodeInfo?.node_enabled !== true);
  });
  document.querySelector('#enroll-local-node')?.addEventListener('click', enrollLocalNode);
  bindLocalTools(state, renderConsole);
  if (state.tab === 'contacts' && state.session) {
    document.querySelector('#refresh-approvals')?.addEventListener('click', refreshApprovals);
    void refreshApprovals();
  }
  if (state.session && (!state.walletOnly || state.tab === 'contacts')) bindMessenger(state, renderConsole, validateSessionWallet);
  if (state.session && state.walletOnly) bindAccountSnapshot(state, renderConsole);
  document.querySelector('#connect-node')?.addEventListener('click', () => connectNodeSession(false));
  document.querySelector('#registration-details')?.addEventListener('toggle', event => {
    if (event.currentTarget.open) void showRegistrationPrice(event.currentTarget.querySelector('#registration-quote'));
  });
  document.querySelector('#create-messaging-account')?.addEventListener('click', () => connectNodeSession(true));
  document.querySelector('#logout')?.addEventListener('click', () => clearSession('Signed out.'));
  document.querySelector('#connect-wallet')
    ?.addEventListener('click', connectBrowserWallet);
  document.querySelectorAll('[data-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      state.tab = button.dataset.tab;
      renderConsole();
    });
  });


  document.querySelector('#generate-name')
    ?.addEventListener('click', () => {
      state.candidate = candidate();
      renderConsole();
    });

  document.querySelector('#lock-name')
    ?.addEventListener('click', () => {
      document.querySelector('#name-feedback').textContent =
        'Connect the wallet that will own this account before locking.';
    });

  document.querySelector('#auto-select')
    ?.addEventListener('change', (event) => {
      state.autoSelect = event.target.checked;
    });

  document.querySelector('#strict-relays')
    ?.addEventListener('change', (event) => {
      state.strictRelays = event.target.checked;
    });

  document.querySelectorAll('[data-node]').forEach((button) => {
    button.addEventListener('click', () => {
      state.selectedNode = button.dataset.node;
      button.textContent = 'Awaiting secure connection';
      button.disabled = true;
    });
  });
}

function startLocalWalletAuth() {
  if (!LOCAL_OPERATOR_MODE || localWalletAutoPromptStarted || state.wallet || state.authBusy) return;
  localWalletAutoPromptStarted = true;
  window.setTimeout(() => {
    if (state.wallet || state.authBusy) return;
    const available = availableWalletKinds();
    if (state.walletKind && available.includes(state.walletKind)) {
      // Honor the wallet the operator chose on an earlier launch.
    } else if (available.length === 1) {
      state.walletKind = available[0];
    } else {
      waitingForLocalWalletChoice = true;
      state.walletError = available.length
        ? 'More than one wallet is available. Choose MetaMask or Coinbase Wallet; the selected wallet will ask you to approve a gas-free login signature.'
        : 'No supported wallet was detected. Install or enable MetaMask or Coinbase Wallet, then choose it here. No signature or transaction has been requested.';
      renderConsole();
      return;
    }
    try { localStorage.setItem('nulladit.wallet-kind', state.walletKind); } catch {}
    void connectBrowserWallet();
  }, 900);
}

export function renderConsole() {
  if (!state.wallet || state.showAccountSetup) {
    document.querySelector('#app').innerHTML = authenticationGate();
    if (state.showAccountSetup) void showRegistrationPrice(document.querySelector('#registration-quote'));
    document.querySelector('#network-settings')?.addEventListener('click', async event => {
      const button = event.target.closest('[data-copy-network]');
      if (!button) return;
      const input = button.parentElement.querySelector('input');
      const status = event.currentTarget.querySelector('[data-copy-status]');
      try {
        await navigator.clipboard.writeText(input.value);
        status.textContent = button.getAttribute('aria-label').replace('Copy ', '') + ' copied.';
      } catch {
        input.focus();
        input.select();
        input.setSelectionRange(0, input.value.length);
        status.textContent = 'Value selected. Touch and hold it, then choose Copy.';
      }
    });
    document.querySelector('#wallet-choice')?.addEventListener('change', e => {
      state.walletKind = e.target.value;
      try { localStorage.setItem('nulladit.wallet-kind', state.walletKind); } catch {}
      if (LOCAL_OPERATOR_MODE && waitingForLocalWalletChoice && state.walletKind) {
        waitingForLocalWalletChoice = false;
        void connectBrowserWallet();
      }
    });
    document.querySelector('#connect-and-authenticate')
      ?.addEventListener('click', connectBrowserWallet);

    document.querySelector('#generate-setup-name')
      ?.addEventListener('click', async () => {
        try {
          const attempt = authGeneration;
          const button = document.querySelector('#generate-setup-name');
          button.disabled = true;
          document.querySelector('#lock-setup-name').disabled = true;
          const offer = await generateNameOffer(state.setupToken);
          if (attempt !== authGeneration) return;
          state.candidate = offer.network_name;
          state.nameOffer = offer.offer_token;
          renderConsole();
        } catch (error) {
          state.walletError =
            error?.message || 'Name generation failed.';
          await clearSession(state.walletError);
        }
      });

    document.querySelector('#lock-setup-name')
      ?.addEventListener('click', async () => {
        const button = document.querySelector('#lock-setup-name');
        button.disabled = true;
        button.textContent = 'Check your wallet…';

        document.querySelector('#generate-setup-name').disabled = true;
        const attempt = authGeneration;
        try {
          {
            await ensureEra(state.walletProvider, state.wallet);
            if (attempt !== authGeneration) return;
            const { registerOnEra } = await import('./registration-payment.js');
            await registerOnEra(state.walletProvider, state.wallet, registrar, confirmRegistrationQuote);
            if (attempt !== authGeneration) return;
          }
          const result = await registerTesterAccount({
            provider: state.walletProvider,
            wallet: state.wallet,
            setupToken: state.setupToken,
            offerToken: state.nameOffer,
            networkName: state.candidate,
          });

          if (attempt !== authGeneration) { await revokeSession(result.session.token); return; }
          state.session = result.session.token;
          state.sessionWallet = state.wallet;
          state.identity = result.identity;
          state.sessionExpires = result.session.expires;
          state.needsRegistration = false;
          state.showAccountSetup = false;
          state.setupToken = null;
          state.nameOffer = null;
          scheduleSessionExpiry(result.session.expires);
          scheduleWalletContextCheck(result.session.token);
          renderConsole();
        } catch (error) {
          if (attempt !== authGeneration) return;
          state.walletError =
            error?.code === 4001
              ? 'Wallet request cancelled. Your name is still available for this setup session.'
              : error?.message || 'Account setup failed.';
          renderConsole();
        }
      });
    if (LOCAL_OPERATOR_MODE) startLocalWalletAuth();
    return;
  }
  document.querySelector('#app').innerHTML = `
    <div class="console-shell">
      <aside class="console-sidebar">
        <div class="brand">
          ${logo()}
          <div>
            <div class="brand-name">NULLADIT</div>
            <div class="brand-tag">INVIOLABLE CONVERSATIONS</div>
          </div>
        </div>

        <nav>
          ${nav.map(([id, label]) => `
            <button data-tab="${id}"
              class="${state.tab === id ? 'active' : ''}" aria-current="${state.tab === id ? 'page' : 'false'}">
              <span>${escapeHTML(label)}</span>
            </button>
          `).join('')}
        </nav>

        <div class="sidebar-foot">
          ${statusPill('Mining paused', 'warning')}
          <small>Experimental preview · decentralized network not live</small><button id="logout">Sign out</button>
        </div>
      </aside>

      <main class="console-main">
        <div class="top-strip">
          <span>${state.session ? 'Network session active' : 'Local wallet mode · network not authenticated'}</span>
          <strong>Do not use for sensitive communications yet</strong>
        </div>
        ${!state.session ? `<section class="content-page"><article class="card"><h3>Messaging sign-in</h3>${state.walletError ? '' : '<p>Your wallet will ask for a signature when your messaging account and signing challenge are ready.</p>'}<p role="status">${escapeHTML(state.walletError)}</p><button id="connect-node" ${state.authBusy ? 'disabled' : ''}>${state.authBusy ? 'Signing in…' : 'Open messaging session'}</button>${state.authBusy ? '' : `<details id="registration-details"><summary>New to NULLADIT?</summary><p>${registrationFeeNotice}</p><p id="registration-quote" role="status">Reading the registration contract…</p><button id="create-messaging-account" class="secondary">${registrar ? 'Start account setup' : 'Start fee-exempt account setup'}</button></details>`}</article></section>` : ''}
        ${view()}
      </main>
    </div>
  `;
  bind();
  if (LOCAL_OPERATOR_MODE && !localHealthAutoCheckStarted) {
    localHealthAutoCheckStarted = true;
    void refreshLocalNodeHealth();
  }
}
