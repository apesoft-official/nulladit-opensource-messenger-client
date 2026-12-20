import { showPending } from './pending-contacts.js';
import { usesAurora, attachAurora, closeAurora } from './aurora-client.js';
import {messagingPanels, observedAurora} from './node-security.js';
import {checkActiveNodes} from './active-nodes.js';
import { nicknameEditor, paintNicknames } from './contact-nicknames.js';
import {auroraUpdateView, startNoticeClock} from './aurora-update.js';
import { clearSavedRegistrationHash, hasNetworkRegistration, registerOnEra, registrationReceiptStatus, savedRegistrationHash, verifySavedRegistrationWallet } from './registration-payment.js';
import { checkAcceptedRegistration, ensureEra, signOnEra, nodeBase, PHANTOM_SIGN_IN_CHAIN_ID } from './session-auth.js';
import { availableWalletKinds, discoverPhantomProvider, selectProvider, walletLabels } from './wallet-selection.js';
import { formatAmount, whitelistView, walletReadsView, bindLocalTools, resetLocalTools } from './local-tools.js';
import { messengerView, bindMessenger, resetMessenger } from './messenger.js';
import { forgetWalletActivation } from './wallet-message.js';
import { accountSnapshotView, bindAccountSnapshot, loadAccountSnapshot, loadContactApprovals, resetAccountReads } from './account-snapshot.js';
import { showHistoryTransferAvailability } from './chat-history.js';
import { getSwcPlayer } from './swc-player.js';
import { attachLocalAudioGridVisualizer } from './audio-grid-visualizer.js';
import { publishWalletContextInvalidation, subscribeWalletContextInvalidation } from './wallet-context.js';
import {
  authenticateWallet,
  generateNameOffer,
  hasGatewayAccount,
  registerTesterAccount,
  revokeSession, revokeSetupSession
} from './session-auth.js';

const registrar = window.NULLADIT_CONFIG?.messagingRegistrar;
let stopLoginGridVisualizer = null;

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
    return Object.hasOwn(walletLabels, value) ? value : '';
  } catch {
    return '';
  }
}


const state = {
  tab: 'messages',
  candidate: 'Cedar Loon 4827',
  selectedNode: null,
  strictRelays: true,
  ageConfirmed: false,
  wallet: null,
  walletProvider: null,
  walletKind: storedWalletKind(),
  phantomSetupAddress: null,
  walletError: '',
  session: null,
  walletOnly: false,
  accountSnapshot: null,
  accountSnapshotBusy: false,
  accountSnapshotError: '',
  contactApprovals: null,
  sessionWallet: null,
  identity: null,
  sessionExpires: null,
  authBusy: false,
  needsRegistration: false,
  setupToken: null,
  setupExpires: null,
  nameOffer: null,
  nameOfferExpires: null,
  pendingNameCheck: false,
  showAccountSetup: false,
  showAccountReady: false,
  registrationReceipt: null,
  signInBeforeSetup: false,
  permanentRegistration: false,
  localHealth: null,
  localHealthBusy: false,
  localNodeInfo: null,
  localNodeMessage: '',
  gatewayHealth: null,
  activeNodesBusy: false,
  nodeWalletChecking: false,
  nodeWalletAddress: '',
  nodeWalletCheckMessage: 'No trusted node registry is configured in this client, so enrollment cannot yet be confirmed.',
};

subscribeWalletContextInvalidation(() => {
  if (!state.wallet && !state.session && !state.setupToken && !state.showAccountSetup && !state.authBusy) return;
  void clearSession('Wallet changed in another NULLADIT tab. Sign in again.', true, false);
});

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

const SUPPORT_UNLOCK_KEY = 'nulladit.support-unlocked';

function supportUnlocked() {
  try { return localStorage.getItem(SUPPORT_UNLOCK_KEY) === '1'; } catch { return false; }
}

function rememberSignedTransaction() {
  try { localStorage.setItem(SUPPORT_UNLOCK_KEY, '1'); } catch {}
}

function technicalSupportLink() {
  return supportUnlocked()
    ? '<a class="persistent-support-link" href="mailto:nulladit@proton.me?subject=NULLADIT%20technical%20assistance%20or%20complaint" aria-label="Email NULLADIT technical assistance or complaints">Technical help or complaint</a>'
    : '';
}

function logo() {
  return '<a class="brand-home" href="https://nulladit.org/" aria-label="Go to the NULLADIT homepage" title="Go to nulladit.org home"><img class="logo-image" src="/nulladit-loon-mark.svg" alt="NULLADIT loon"></a>';
}

function statusPill(text, tone = 'safe') {
  return `<span class="status-pill ${tone}">${escapeHTML(text)}</span>`;
}

function contactWhitelistView() {
  if (!state.session && (state.networkRegistered !== true || state.resumePaidSetup ||
      (state.registrationReceipt && state.registrationReceipt.status !== 'failed'))) {
    return `<div class="content-page"><h2>My contacts</h2><article class="card">
      <h3>${state.registrationReceipt ? 'Finish setting up Whitelist' : 'Set up contact access'}</h3>
      <p>Once your account is active, you can check approvals, add contacts, and share your public encryption key here.</p>
      <p role="status">${escapeHTML(state.walletError)}</p>
      ${messagingAction()}
    </article></div>`;
  }
  if (!state.session) return `<div class="content-page"><h2>My contacts</h2>
    <article class="card"><h3>Check contact approvals</h3>
      <p>Check your saved NULLADIT contacts and see which ones approved you back. A short wallet-authorized contact session is required to read the server's contact list. This does not open the message inbox.</p>
      <button id="check-my-contacts" ${state.authBusy || !state.wallet ? 'disabled' : ''}>${state.authBusy ? 'Checking contacts…' : 'Check my contacts'}</button>
      <p role="status">${escapeHTML(state.walletError || (state.wallet ? 'Your wallet is connected. Contact status has not been checked.' : 'Connect your wallet to check contacts.'))}</p>
    </article></div>`;
  return '<div class="contacts-page">' + messengerView(state, escapeHTML) +
    '<details class="contacts-disclosure"><summary>Local wallet preferences</summary>' + whitelistView(state, escapeHTML) + '</details></div>';
}

let approvalRetryTimer;

function showApprovals() {
  clearTimeout(approvalRetryTimer);
  const output = document.querySelector('#approval-status');
  const button = document.querySelector('#refresh-approvals');
  const approvals = state.contactApprovals;
  if (!output || !button || approvals?.token !== state.session) return;
  const remaining = approvals.retryAt - Date.now();
  if (remaining > 0) {
    approvalRetryTimer = setTimeout(showApprovals, Math.min(remaining, 2147483647));
  }
  button.disabled = approvals.pending;
  const origin = nodeBase().origin;
  showPending(state, origin);
  const rows = approvals.contacts?.map(contact => {
    const group = document.createElement('article');
    group.className = 'approved-contact';
    const heading = document.createElement('h3');
    heading.dataset.contactName = contact.identity;
    heading.textContent = contact.identity;
    const status = document.createElement('p');
    status.className = 'contact-approval-state';
    status.textContent = contact.mutual === true ? 'Mutually approved' :
      contact.mutual === false ? 'Awaiting their approval' : 'Approval status unavailable';
    group.append(heading, status);
    const editor = nicknameEditor(state, origin, approvals, contact.identity, { showAlias: false });
    const snapshot = state.accountSnapshot;
    const canOpen = () => state.tab === 'contacts' && contact.mutual === true &&
      approvals === state.contactApprovals && approvals.token === state.session &&
      snapshot && snapshot === state.accountSnapshot && snapshot.token === state.session &&
      snapshot.contacts.some(peer => peer.identity === contact.identity && peer.mutual === true);
    if (canOpen()) {
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'contact-open-chat';
      open.textContent = 'Open chat';
      open.setAttribute('aria-label', 'Open chat with ' + contact.identity);
      open.addEventListener('click', () => {
        if (!open.isConnected || !canOpen() || !(state.sessionExpires * 1000 > Date.now())) return;
        snapshot.selected = contact.identity;
        state.tab = 'messages';
        renderConsole();
        document.querySelector('.chat-panel')?.scrollIntoView({block: 'nearest'});
      });
      group.append(open);
    }
    if (editor) group.append(editor);
    return group;
  });
  if (rows?.length && !approvals.message) output.replaceChildren(...rows);
  else if (approvals.retryAt && approvals.retryAt <= Date.now()) {
    output.textContent = 'Ready to refresh contact approvals.';
  } else output.textContent = approvals.message || 'No saved messaging contacts.';
}

async function refreshApprovals() {
  const token = state.session;
  const pending = loadContactApprovals(state);
  showApprovals();
  try {
    await pending;
  } catch {
    // The shared Contacts reader records the error and retry deadline.
  }
  if (state.session === token && state.sessionExpires * 1000 > Date.now()) {
    showApprovals();
    paintNicknames(state, nodeBase().origin);
  }
}

function messagesView() {
  if (state.session && (usesAurora || state.walletOnly)) return accountSnapshotView(state, escapeHTML);
  if (state.session) return messengerView(state, escapeHTML);
  return '<div class="content-page"><h2>Messages</h2><article class="card"><h3>Messaging unavailable</h3><p>Connect to the node and authenticate your account to access encrypted conversations. No messages are loaded in local mode.</p></article></div>';
}

async function checkWalletNode() {
  if (!state.ageConfirmed || state.nodeWalletChecking) return;
  state.nodeWalletChecking = true;
  state.nodeWalletAddress = '';
  state.nodeWalletCheckMessage = 'Reading the selected wallet address… No signature or transaction will be requested.';
  renderConsole();
  try {
    let provider = state.walletProvider;
    let wallet = state.wallet;
    if (!provider?.request || !/^0x[a-fA-F0-9]{40}$/.test(wallet || '')) {
      const kinds = availableWalletKinds();
      const kind = state.walletKind || (kinds.length === 1 ? kinds[0] : '');
      if (!kind) throw Error(kinds.length ? 'Choose a wallet in Wallet settings first.' : 'No supported browser wallet was detected.');
      provider = kind === 'phantom' ? await discoverPhantomProvider() : selectProvider(kind);
      if (!provider?.request) throw Error('The selected wallet is unavailable.');
      let accounts = await provider.request({method: 'eth_accounts'});
      if (!accounts?.length) accounts = await provider.request({method: 'eth_requestAccounts'});
      wallet = accounts?.[0];
    }
    if (!/^0x[a-fA-F0-9]{40}$/.test(wallet || '')) throw Error('The wallet did not provide an account address.');
    state.nodeWalletAddress = wallet;
    const chainId = await provider.request({method: 'eth_chainId'});
    const chainLabel = Number.parseInt(chainId, 16) === 324 ? 'ZKsync Era' : 'another network';
    state.nodeWalletCheckMessage = 'Wallet address read on ' + chainLabel + '. Enrollment cannot be verified: this client has no trusted node registry lookup configured.';
  } catch (error) {
    state.nodeWalletCheckMessage = error?.code === 4001 ? 'Wallet connection was cancelled. No signature or transaction was requested.' : error?.message || 'Wallet address could not be read.';
  } finally {
    state.nodeWalletChecking = false;
    renderConsole();
  }
}

function pelaviumTestCreditsCard() {
  return `<article class="card" aria-labelledby="pelavium-test-credits">
  <h3 id="pelavium-test-credits">PELAVIUM test credits</h3>
  <p><strong>Balance unavailable.</strong> This client is not connected to the test-credit ledger.</p>
  <p>These credits are for testing Proof-of-Service only. They cannot be redeemed for NULL22, now or after launch.</p>
</article>`;
}

function myNodeView() {
  const runtimeLabel = state.localHealthBusy
    ? 'CHECKING LOCAL NODE'
    : state.localHealth
      ? 'ACTIVE · LOCAL RUNTIME RESPONDING'
      : LOCAL_OPERATOR_MODE
        ? 'NOT RESPONDING · LOCAL NODE INACTIVE'
        : 'UNKNOWN · NO LOCAL NODE LINKED';
  const runtimeTone = state.localHealth ? 'safe' : 'warning';
  const runtimeMetric = state.localHealthBusy
    ? 'Checking this device…'
    : state.localHealth
      ? 'ACTIVE ON THIS DEVICE'
      : LOCAL_OPERATOR_MODE
        ? 'NOT RESPONDING'
        : 'STATUS UNKNOWN';

  return `
    <div class="content-page">
      <div class="page-title">
        <div>
          <p class="eyebrow">Operator console</p>
          <h2>My Node</h2>
        </div>
        ${statusPill(runtimeLabel, runtimeTone)}
      </div>

      ${pelaviumTestCreditsCard()}

      <article class='card'>
        <h3>Check if this wallet has a node</h3>
        <p>Read the connected wallet address without signing in to messaging. No signature, payment, or transaction is requested.</p>
        <button id='check-wallet-node' ${state.nodeWalletChecking ? 'disabled' : ''}>${state.nodeWalletChecking ? 'Checking wallet…' : 'Check if this wallet has a node'}</button>
        <p id='node-wallet-check-status' role='status'>${escapeHTML(state.nodeWalletCheckMessage)}</p>
        ${state.nodeWalletAddress ? '<small>Wallet checked: ' + escapeHTML(state.nodeWalletAddress.slice(0, 6) + '…' + state.nodeWalletAddress.slice(-4)) + '</small>' : ''}
        <small>A node enrollment result will appear only after a trusted network registry is connected. Local process activity does not prove which wallet operates a node.</small>
      </article>

      <div class="card-grid two">
        <article class="card">
          <h3>Runtime activity</h3>
          <div class="metric">${runtimeMetric}</div>
          <p>
            ${state.localHealth
              ? 'The local node process answered its health check. Node ID: ' + escapeHTML(state.localHealth)
              : LOCAL_OPERATOR_MODE
                ? 'No valid health response came from the local node process.'
                : 'This page is not connected to a node on this device. Unknown means the site cannot check it; it does not mean the node is stopped.'}
          </p>
          <button id="local-health" ${state.localHealthBusy || !LOCAL_OPERATOR_MODE ? 'disabled' : ''}>${state.localHealthBusy ? 'Checking node…' : 'Refresh local status'}</button>
          ${state.walletKind !== 'phantom' && state.localNodeInfo?.contract_enforcement ? `<button id="enroll-local-node" ${!state.wallet || state.localHealthBusy ? 'disabled' : ''}>Enroll this node on ZKsync Era</button>` : ''}
          <p role="status">${escapeHTML(state.localNodeMessage)}</p>
          <small>Runtime activity only means the process answered locally. It does not prove public reachability.</small>
        </article>

        <article class="card">
          <h3>Network validity</h3>
          <div class="metric">NOT VERIFIED</div>
          <p>This client has no trusted live registry response proving this node is enrolled, enforcing the required contracts, or eligible for network service.</p>
          <small>A local health response alone cannot establish a valid public node. Mining remains paused.</small>
        </article>

        <article class="card">
          <h3>Operator support</h3>
          <p>
            Verified working node operators may contact <strong>apesoft.eth</strong> through dedicated support for setup assistance,
            a support ticket, or to report malicious wallet activity
            observed through your node.
          </p>
          <button disabled>Open operator support</button><small>Working-node eligibility verification and encrypted support transport are not connected yet. Private chat permissions are unchanged.</small>
          <small>
            Reports never automatically blacklist or punish a wallet.
          </small>
        </article>
      </div>

      <article class="card">
        <h3>Diagnostics sharing</h3>
        <p>
          Diagnostic logs are never sent automatically. Message content
          and encryption keys are never included.
        </p>
        <label class="toggle-row">
          <input type="checkbox" disabled>
          <span>Share selected diagnostics with a support ticket</span>
        </label>
      </article>
    </div>
  `;
}

function publicUpdateText(value, maxLength) {
  if (typeof value !== 'string' || value.length > maxLength ||
      /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)) return '';
  return value.trim();
}

function nodeUpdatesView(health) {
  const runtime = health?.status === 'experimental-local-preview' ? 'Experimental local preview' : '';
  const reports = Array.isArray(health?.installed_updates) ? health.installed_updates : null;
  const rows = reports?.slice(0, 64).flatMap(update => {
    const title = publicUpdateText(update?.title, 120);
    const flagged = update?.government_ordered === true;
    if (!title && !flagged) return [];
    const version = publicUpdateText(update.version, 80);
    const jurisdiction = flagged ? publicUpdateText(update.claimed_jurisdiction, 120) : '';
    const orderStatus = flagged
      ? statusPill('Government-ordered update', 'danger')
      : update.government_ordered === false
        ? '<small>No government-order flag reported.</small>'
        : '<small>Government-order status unavailable.</small>';
    return [`<li>
      <strong>${escapeHTML(title || 'Update title unavailable')}</strong>
      ${version ? `<small>Version ${escapeHTML(version)}</small>` : ''}
      ${orderStatus}
      ${flagged ? `<small>Claimed jurisdiction: ${escapeHTML(jurisdiction || 'Unspecified')}</small>` : ''}
    </li>`];
  });
  return `<section class="node-updates" aria-label="Installed updates">
    <h4>Installed updates</h4>
    ${runtime ? `<small>Reported runtime: ${runtime}</small>` : ''}
    ${rows?.length
      ? `<small>Reported by this endpoint.</small><ul>${rows.join('')}</ul>`
      : '<p>Installed update details and government-order status are unavailable.</p>'}
    ${reports?.length > 64 ? '<small>This endpoint reported more than 64 updates. The list is incomplete.</small>' : ''}
  </section>`;
}

function activeNodesView() {
  const snapshot = state.gatewayHealth;
  const now = Date.now();
  const nodes = snapshot?.nodes.filter(node => node.until * 1000 > now) || [];
  const sfo3 = snapshot?.sfo3;
  const fresh = sfo3 && sfo3.until * 1000 > now;
  const status = !sfo3 ? 'Fully live · operator-reported' : !fresh ? 'Report expired' :
    sfo3.mode === 'public' ? 'Public node live' : sfo3.mode === 'preview' ? 'Gateway online' : 'Stopped';
  const reportedTime = node => escapeHTML(new Date(node.observed_at * 1000).toLocaleString());
  const release = node => escapeHTML(publicUpdateText(node?.release,80) || 'Version unreported');
  function panels(node, isSfo3) {
    const current = Boolean(node && node.until * 1000 > now);
    const revision = node?.aurora_staging_release;
    const observation = typeof revision === 'string' && /^[a-f0-9]{40}$/.test(revision)
      ? `<p>${current ? 'Reported staging release' : 'Expired staging report'} <code>${revision.slice(0,7)}</code> · ${reportedTime(node)}</p>`
      : !isSfo3 ? '' : node ? '<p>Staging version unreported.</p>' :
        '<p>Last verified staging release <code>' + observedAurora.revision.slice(0,7) + '</code> · December 13, 2026</p>';
    const gateway = isSfo3 ? `<h5>Gateway release</h5>
          ${sfo3 ? `<p><strong>${fresh && sfo3.mode !== 'stopped' ? 'Reported gateway release' : 'Last reported gateway release'}</strong> · ${release(sfo3)}</p>
          ${sfo3.release ? '' : '<small>Last verified registration update · ERA355 · December 13, 2026</small>'}
          <small>Node reported ${reportedTime(sfo3)}</small>${nodeUpdatesView(sfo3)}`
          : '<p><strong>Last verified registration update</strong> · ERA355 · Permanent ZKsync Era registration</p><small>Deployment record · December 13, 2026. Registration only. The signed messaging release is pending.</small>'}` :
      `<h5>Gateway release</h5><p><strong>Reported gateway release</strong> · ${release(node)}</p>
       <small>Node reported ${reportedTime(node)}</small>${nodeUpdatesView(node)}`;
    return messagingPanels(node, current, isSfo3, gateway, observation);
  }
  return `
    <div class="content-page">
      <div class="page-title">
        <div><p class="eyebrow">Network directory</p><h2>Active Nodes</h2></div>
        ${statusPill(!snapshot ? 'Loading…' : snapshot.available ? 'Public nodes with current signed reports · ' + nodes.length : 'Signed public node count unavailable', nodes.length ? 'safe' : 'warning')}
      </div>
      <div class="node-list">
        <article class="node-card"><div>
          <h3>Node reports</h3><p>The directory refreshes signed reports every 30 seconds. Only current public reports count toward the total.</p>
          </div><button id="refresh-active-nodes" ${state.activeNodesBusy ? 'disabled' : ''}>${state.activeNodesBusy ? 'Loading…' : 'Refresh reports'}</button>
        </article>
        <article class="node-card"><div>
          <div class="node-title"><h3>Apesoft SFO3 · San Francisco</h3>${statusPill(status, !sfo3 ? 'neutral' : fresh && sfo3.mode !== 'stopped' ? 'safe' : 'warning')}</div>
          <p>San Francisco, California, USA · Apesoft-operated gateway</p>
          ${panels(sfo3, true)}
        </div></article>
        ${nodes.filter(node => node.site !== 'sfo3').map(node => `<article class="node-card"><div>
          <div class="node-title"><h3>${escapeHTML(node.name)}</h3>${statusPill('Public node live', 'safe')}</div>
          <p>Independent public relay</p>${panels(node, false)}
        </div></article>`).join('')}
      </div>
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
  ? statusPill(state.walletKind === 'phantom' ? 'Phantom · Ethereum sign-in' : 'Connected · Chain 324', 'safe')
  : statusPill('Disconnected', 'neutral')}
      </div>

      ${pelaviumTestCreditsCard()}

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
          A fresh gateway message signature opens your messaging session; no payment or transaction is requested.
        </small>
      </article>

      ${state.walletKind === 'phantom'
        ? '<p>Use a ZKsync Era wallet to check Era balances or submit transactions.</p>'
        : walletReadsView(state, escapeHTML)}
      <div class="card-grid two">
        <article class="card balance"><span>Retirement Bonds</span><strong>Unavailable</strong><small>Not connected to a verified bond contract.</small></article>
        <article class="card balance"><span>Unclaimed node earnings</span><strong>Unavailable</strong><small>No verified rewards ledger is connected.</small></article>
      </div>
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
  if (state.tab === 'updates') return auroraUpdateView();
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
let registrationAttempt = null;
let registrationReceiptTimer = null;
let nodeEnrollmentAttempt = null;

function stopRegistrationReceiptWatch() {
  clearTimeout(registrationReceiptTimer);
  registrationReceiptTimer = null;
  state.registrationReceipt = null;
}

// Independent gateways upgrade on their own schedule. This hint controls
// presentation only. The gateway must always validate the signed setup.
async function supportsEraRegistration() {
  try {
    const response = await fetch(new URL('/health', nodeBase()), {
      cache: 'no-store', credentials: 'omit', redirect: 'error',
      referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(3000)
    });
    if (!response.ok) return false;
    const health = await response.json();
    return health?.service === 'NULLADIT' && health.messaging_registration === 'era-permanent-v1';
  } catch { return false; }
}

function watchRegistrationReceipt(hash) {
  if (!hash || state.registrationReceipt?.hash === hash) return;
  stopRegistrationReceiptWatch();
  const { walletProvider: provider, wallet } = state;
  const receipt = { hash, status: 'pending' };
  let polls = 0;
  state.registrationReceipt = receipt;
  const update = status => {
    if (state.registrationReceipt !== receipt || status === receipt.status) return;
    receipt.status = status;
    if (['accepted', 'confirmed', 'finalized'].includes(status)) {
      rememberSignedTransaction();
      state.networkRegistered = true;
      state.registrationReadError = false;
      state.resumePaidSetup = true;
      // An old receipt can belong to a fully named account. Only continue
      // directly when this tab is already in the middle of choosing a name.
      state.signInBeforeSetup = !state.showAccountSetup && !state.nameOffer;
    }
    renderConsole();
  };
  const check = async () => {
    const verified = await validateSessionWallet(null, { passive: true });
    if (state.registrationReceipt !== receipt) return;
    if (!verified) {
      // Wait for a fresh wallet check before reading or advancing this receipt.
      if (awaitingRegistrationReceipt()) registrationReceiptTimer = setTimeout(check, 5000);
      return;
    }
    let status;
    let included = false;
    try {
      status = await registrationReceiptStatus(provider, wallet, hash, {
        onIncluded() {
          included = true;
          if (receipt.status !== 'settling') update('included');
        },
      });
      if (state.registrationReceipt !== receipt) return;
      if (status === 'confirmed') {
        if (state.setupToken && state.permanentRegistration) {
          status = await checkAcceptedRegistration(state.setupToken, wallet, registrar) ? 'accepted' : 'included';
        } else if (!await supportsEraRegistration()) {
          status = await hasNetworkRegistration(provider, wallet, 'finalized') ? 'finalized' : 'settling';
        }
      }
    } catch {
      status = included ? 'included' : 'retrying';
    }
    if (state.registrationReceipt !== receipt) return;
    update(status);
    if (awaitingRegistrationReceipt()) {
      const delay = status === 'settling' ? 15000 : ++polls <= 8 ? 1500 : 5000;
      registrationReceiptTimer = setTimeout(check, delay);
    }
  };
  void check();
}

const registrationFeeNotice = 'New messaging accounts cost US$10.00, payable in ETH on ZKsync Era. Authorized fee-exempt wallets pay US$0.00. ' + (registrar ? 'Network gas is separate.' : 'This client currently supports fee-exempt registration only.');
const bridgeGuide = `<details class="bridge-guide"><summary>Need ETH on ZKsync Era?</summary>
  <p>Already have a permanent NULLADIT account? You can sign in and chat with your registered wallet even if its ZKsync Era ETH balance is zero.</p>
  <p>For one-time setup, we recommend bridging about US$15 worth of ETH to your own wallet on ZKsync Era. The registration fee is US$10. Keep extra ETH on Ethereum mainnet for the bridge transaction fee.</p>
  <a href="https://portal.zksync.io/" target="_blank" rel="noopener noreferrer">Open the official ZKsync bridge ↗</a>
  <p>Choose ETH from Ethereum to ZKsync Era, enter the amount, and review the recipient and fees in your wallet.</p></details>`;


function confirmRegistrationQuote(quote, signal) {
  signal.throwIfAborted();
  const dialog = document.createElement('dialog');
  const form = document.createElement('form');
  form.method = 'dialog';
  const title = document.createElement('h2');
  title.id = 'registration-payment-title';
  title.textContent = 'Review registration payment';
  dialog.setAttribute('aria-labelledby', title.id);
  const details = document.createElement('dl');
  details.className = 'registration-quote-details';
  const rows = [
    ['Purpose', 'Register one NULLADIT messaging account'],
    ['Network', 'ZKsync Era Mainnet · Chain ID 324'],
    ['Registration fee', quote.usd + ' (' + quote.eth + ' ETH)'],
    ['Official NULLADIT Messaging Registration smart contract (wallet recipient)', quote.registrar],
    ['Apesoft registration treasury (final payout address)', quote.treasury],
    ['Network gas', 'Charged separately by your wallet'],
    ['Fee handling', quote.exempt ? 'This wallet is fee-exempt. The smart contract records your registration without a payment to the treasury.' : 'The smart contract records your registration on ZKsync Era and forwards the fee to the Apesoft registration treasury.']
  ];
  for (const [label, value] of rows) {
    const term = document.createElement('dt');
    term.textContent = label;
    const description = document.createElement('dd');
    description.textContent = value;
    details.append(term, description);
  }
  const note = document.createElement('p');
  note.className = 'payment-review-text';
  note.textContent = [
    'Before you approve',
    '',
    'A registration payment is a public ZKsync Era blockchain transaction. It exposes your public wallet address and transaction details, including the recipient, amount, time, and contract call. The payment identifies the wallet; it does not by itself give Apesoft Canada your legal name, email address, or other identifying information. Public blockchain analysis or information you share elsewhere may still link the address to you.',
    '',
    'Messaging nodes need your public EVM wallet address to verify your access to encrypted messages. The address is pseudonymous, not anonymous, and may be visible to the node operators and network services involved in authentication and delivery.',
    '',
    'Third-party apps built on NULLADIT may associate your wallet address with login information you choose to give them. Apesoft Canada does not receive that third-party login information through this registration payment or the NULLADIT network. Review each app\'s own privacy terms.',
    '',
    'PELAVIUM status: its synthetic-traffic shield is experimental research and is not currently deployed. The proposed design would send randomly generated synthetic bot envelopes to and from accounts to make public traffic analysis less able to distinguish genuine messages to friends from synthetic traffic. This is a design goal, not a guarantee of anonymity or a feature active in this client.',
    '',
    'Your wallet will ask you to approve a registration transaction. Check that the recipient in your wallet matches the smart contract address above. Verify the amount and ZKsync Era network before approving. Cancel if any detail differs. After registration, use this same wallet to sign in through other NULLADIT clients; a replacement wallet requires a new registration fee.'
  ].join('\n');
  const readAloud = document.createElement('button');
  readAloud.type = 'button';
  readAloud.textContent = 'Read aloud on this device';
  const speechStatus = document.createElement('small');
  speechStatus.className = 'registration-speech-status';
  speechStatus.setAttribute('role', 'status');
  const speechControls = document.createElement('div');
  speechControls.className = 'registration-speech-controls';
  speechControls.append(readAloud, speechStatus);
  const speech = window.speechSynthesis;
  const highlights = window.CSS?.highlights;
  const highlightName = 'nulladit-registration-word';
  let activeSpeech = null;

  function finishReading(message = '') {
    activeSpeech = null;
    highlights?.delete(highlightName);
    readAloud.textContent = 'Read aloud on this device';
    speechStatus.textContent = message;
  }

  function stopReading() {
    if (!activeSpeech) return;
    finishReading();
    speech.cancel();
  }

  readAloud.addEventListener('click', () => {
    if (activeSpeech) {
      stopReading();
      return;
    }
    const voice = speech?.getVoices().find(candidate =>
      candidate.localService === true && /^en(?:-|$)/i.test(candidate.lang));
    if (!voice || typeof window.SpeechSynthesisUtterance !== 'function') {
      speechStatus.textContent = 'No on-device English voice is available in this browser.';
      return;
    }

    // Short utterances avoid browser limits on continuous speech.
    const parts = [title, ...details.children].map(element => ({
      node: element.firstChild, offset: 0, text: element.textContent,
    }));
    let noteOffset = 0;
    for (const text of note.textContent.split(/(\n+|(?<=[.!?])\s+)/)) {
      if (text.trim()) parts.push({ node: note.firstChild, offset: noteOffset, text });
      noteOffset += text.length;
    }
    const pendingParts = parts[Symbol.iterator]();

    function readNext() {
      highlights?.delete(highlightName);
      const part = pendingParts.next().value;
      if (!part || !dialog.open) {
        finishReading();
        return;
      }
      const utterance = new window.SpeechSynthesisUtterance(part.text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      if (highlights && typeof window.Highlight === 'function') {
        const words = [...part.text.matchAll(/\S+/g)];
        utterance.onboundary = ({ name, charIndex }) => {
          if (activeSpeech !== utterance || !dialog.open || (name && name !== 'word')) return;
          const word = words.find(match => charIndex >= match.index && charIndex < match.index + match[0].length);
          if (!word) return;
          const start = part.offset + word.index;
          const range = document.createRange();
          range.setStart(part.node, start);
          range.setEnd(part.node, start + word[0].length);
          highlights.set(highlightName, new window.Highlight(range));

          const wordBounds = range.getBoundingClientRect();
          const dialogBounds = dialog.getBoundingClientRect();
          const top = part.node === title.firstChild ? dialogBounds.top : speechControls.getBoundingClientRect().bottom;
          dialog.scrollTop += Math.min(0, wordBounds.top - top) + Math.max(0, wordBounds.bottom - dialogBounds.bottom);
        };
      }
      utterance.onend = () => {
        if (activeSpeech === utterance) readNext();
      };
      utterance.onerror = () => {
        if (activeSpeech === utterance) finishReading('On-device playback stopped. Try Read aloud again.');
      };
      activeSpeech = utterance;
      speech.speak(utterance);
    }
    speechStatus.textContent = '';
    readAloud.textContent = 'Stop reading';
    readNext();
  });

  const cancel = document.createElement('button');
  cancel.value = 'cancel';
  cancel.textContent = 'Cancel';
  cancel.autofocus = true;
  const approve = document.createElement('button');
  approve.value = 'approve';
  approve.textContent = 'Continue to wallet';
  const actions = document.createElement('div');
  actions.className = 'registration-quote-actions';
  actions.append(cancel, approve);
  form.append(title, speechControls, details, note, actions);
  dialog.append(form);
  document.body.append(dialog);
  return new Promise(resolve => {
    const cancelReview = () => {
      dialog.close('cancel');
      stopReading();
    };
    signal.addEventListener('abort', cancelReview, { once: true });
    dialog.addEventListener('close', () => {
      signal.removeEventListener('abort', cancelReview);
      stopReading();
      dialog.remove();
      resolve(!signal.aborted && dialog.returnValue === 'approve');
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

function awaitingRegistrationReceipt() {
  return state.registrationReceipt && !['accepted', 'confirmed', 'finalized', 'failed'].includes(state.registrationReceipt.status);
}

function registrationReceiptView() {
  const receipt = state.registrationReceipt;
  if (!receipt) return '';
  const receiptStatus = {
    pending: 'Registration transaction submitted. Checking for confirmation…',
    included: 'Transaction included on ZKsync Era. Checking your registration. Do not pay again.',
    retrying: 'Could not check the transaction right now. Retrying automatically…',
    confirmed: 'Registration confirmed on ZKsync Era. Do not pay again.',
    accepted: 'NULLADIT accepted your registration. Your locked name stays yours even if ZKsync reverses the transaction. No second payment is required.',
    settling: 'Registration confirmed on ZKsync Era. This gateway has not confirmed acceptance. Checking automatically. Do not pay again.',
    finalized: 'Registration finalized. Do not pay again.',
    failed: 'The registration transaction failed. You can review the fee and try again.',
  };
  return `<div class="auth-status registration-receipt">
    <div id="registration-receipt-status" role="status">${receiptStatus[receipt.status]}</div>
    <a href="https://explorer.zksync.io/tx/${escapeHTML(receipt.hash)}" target="_blank" rel="noopener noreferrer">View ZKsync Era transaction</a>
    <code>${escapeHTML(receipt.hash)}</code>
  </div>`;
}

function accountSetupGate() {
  if (state.pendingNameCheck) {
    const disabled = state.authBusy ? 'disabled' : '';
    return `
      <main class="auth-page">
        <canvas id="audio-grid-visualizer" class="audio-grid-visualizer" aria-hidden="true"></canvas>
        <section class="auth-card account-setup-card">
          ${logo()}
          <p class="eyebrow">Name confirmation missing</p>
          <h1>${escapeHTML(state.candidate)}</h1>
          <p class="auth-copy">Your name request may have succeeded. Check this name with the same wallet. If the account is found, sign in to confirm it. Do not pay again.</p>
          <button id="check-paid-name" ${disabled}>Check name and sign in</button>
          <button id="exit-name-check" class="secondary" ${disabled}>Return to sign-in</button>
          <p class="auth-status" role="status">${escapeHTML(state.authBusy ? 'Checking your account…' : state.walletError)}</p>
        </section>
        ${audioGridControl()}
        ${technicalSupportLink()}
      </main>`;
  }
  const receipt = state.registrationReceipt;
  const awaitingReceipt = awaitingRegistrationReceipt();
  const setupExpired = !state.setupToken;
  const needsNewOffer = !setupExpired && !state.nameOffer;
  return `
    <main class="auth-page">
      <canvas id="audio-grid-visualizer" class="audio-grid-visualizer" aria-hidden="true"></canvas>
      <section class="auth-card account-setup-card">
        ${logo()}
        <p class="eyebrow">Permanent network name</p>
        <h1>${needsNewOffer ? 'Choose a new name' : escapeHTML(state.candidate)}</h1>
        <p class="auth-copy">
          Generate another name until you find one you like.
          Once locked, it is permanent and globally reserved.
        </p>
        ${state.resumePaidSetup ? '<p class="auth-copy">Finish setup with this wallet. No new payment will be requested.</p>' :
          `<p class="auth-copy">${registrationFeeNotice}</p>${bridgeGuide}
           <p id="registration-quote" role="status">Reading the registration contract…</p>`}
        ${registrationReceiptView()}
        ${awaitingReceipt ? '<button id="resume-accepted" type="button">Resume without payment</button><button id="open-receipt-whitelist" type="button">Add contacts</button>' : `
        <button id="generate-setup-name" class="secondary" ${setupExpired || state.authBusy ? 'disabled' : ''}>
          Generate new name
        </button>
        <button id="lock-setup-name" ${state.authBusy || needsNewOffer ? 'disabled' : ''}>
          ${receipt?.status === 'confirmed' || state.resumePaidSetup ? 'Use account' :
            setupExpired ? 'Renew account setup' : 'Review registration fee and lock name'}
        </button>`}
        <p class="auth-status" role="status">
          ${escapeHTML(state.walletError || (setupExpired ? 'Your setup authorization expired. Renew it to finish account setup.' : 'Wallet verified · candidate not locked'))}
        </p>
        <small>
          Signing a name reservation does not pay the registration fee.
        </small>
      </section>
      ${audioGridControl()}
      ${technicalSupportLink()}
      <footer class="auth-footer"><a href="/?client=1&amp;view=active-nodes">Active Nodes</a> · <a href="https://apesoft.ca">Apesoft Canada</a></footer>
    </main>
  `;
}

function audioGridControl() {
  return `
    <button id="swc-music" class="music-corner-button" type="button" aria-label="Play SWC" title="Loading SWC playlist…" disabled>
      <span aria-hidden="true">♪</span>
    </button>
    <span id="audio-grid-status" class="music-status" role="status">Loading SWC playlist…</span>
  `;
}

function mountAudioGrid(rootSelector) {
  const grid = attachLocalAudioGridVisualizer({
    root: document.querySelector(rootSelector),
    canvas: document.querySelector('#audio-grid-visualizer'),
  });
  const control = document.querySelector('#swc-music');
  const status = document.querySelector('#audio-grid-status');
  const player = getSwcPlayer();
  let playing = false;
  control.addEventListener('click', () => {
    if (playing) player.toggleMute();
    else void player.play();
  });
  const unbind = player.bind(({ available, busy, playing: active, muted, analyser, statusMessage, title }) => {
    playing = active;
    const label = playing ? (muted ? 'Unmute music' : 'Mute music') : 'Play SWC';
    control.setAttribute('aria-label', label);
    control.title = statusMessage || label;
    control.disabled = !available || busy;
    control.classList.toggle('is-muted', playing && muted);
    status.textContent = statusMessage || title;
    grid?.setAnalyser(playing ? analyser : null);
  });
  stopLoginGridVisualizer = () => {
    unbind();
    grid?.cleanup();
  };
}

function authenticationGate() {
  if (state.showAccountSetup) return accountSetupGate();
  const setupAddress = state.phantomSetupAddress;
  const status = state.authBusy
    ? 'Check your wallet to continue.'
    : state.needsRegistration
      ? 'Wallet verified. This browser needs account setup.'
      : state.walletError ||
        'Connect your wallet to continue.';

  return `
    <main class="auth-page">
      <canvas id="audio-grid-visualizer" class="audio-grid-visualizer" aria-hidden="true"></canvas>
      <section class="auth-card">
        ${logo()}
        <p class="eyebrow">Inviolable conversations</p>
        <h1>NULLADIT</h1>
        <p class="auth-copy">
          ${setupAddress ? 'Connect MetaMask or Coinbase Wallet with the same Ethereum address to check your registration on ZKsync Era.' :
            usesAurora ? 'Choose your wallet, then follow its prompts to continue.' :
            'Use the browser where you set up messaging to approve new contacts and read replies.'}
        </p>
        ${setupAddress ? `<p>Required address <code>${escapeHTML(setupAddress)}</code></p>` : ''}
        <label for="wallet-choice">Choose your wallet</label>
        <select id="wallet-choice" ${state.authBusy?'disabled':''}>
          <option value="" disabled ${!state.walletKind?'selected':''}>Choose a wallet</option>
          ${Object.entries(walletLabels).filter(([kind]) => !setupAddress || kind !== 'phantom').map(([kind, label]) =>
            `<option value="${kind}" ${state.walletKind === kind ? 'selected' : ''}>${label}</option>`
          ).join('')}
        </select>
        <label for="age-confirmation" style="display:flex;align-items:center;gap:.6rem;text-align:left">
          <input id="age-confirmation" type="checkbox" style="width:auto" ${state.ageConfirmed ? 'checked' : ''} ${state.authBusy ? 'disabled' : ''}>
          I confirm that I am at least 21 years old.
        </label>
        <button id="connect-and-authenticate"
          ${!state.ageConfirmed || state.authBusy || state.needsRegistration ? 'disabled' : ''}>
          ${state.authBusy ? 'Waiting for wallet…' : 'Connect selected wallet'}
        </button>
        <p class="auth-status" role="status">${escapeHTML(status)}</p>
        ${setupAddress ? `<button id="cancel-phantom-setup" type="button" class="secondary" ${state.authBusy ? 'disabled' : ''}>Back to wallet selection</button>` : ''}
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
          A brief internet interruption can leave your messaging session active.
          NULLADIT checks your wallet again when you reconnect. Refreshing the page,
          disconnecting your wallet, changing accounts or networks, or reaching
          session expiry ends the session.
        </small>
      </section>
      ${audioGridControl()}
      ${technicalSupportLink()}
      <footer class="auth-footer"><a href="/?client=1&amp;view=active-nodes">Active Nodes</a> · <a href="https://apesoft.ca">Apesoft Canada</a></footer>
    </main>
  `;
}

async function clearSession(reason, revoke = true, broadcast = true) {
  closeAurora();
  forgetWalletActivation(state);
  if (broadcast) publishWalletContextInvalidation();
  const token = state.session;
  const setupToken = state.setupToken;
  authGeneration++;
  registrationAttempt?.abort();
  stopRegistrationReceiptWatch();
  resetMessenger();
  resetLocalTools();
  state.setupToken = null;
  state.setupExpires = null;
  state.nameOffer = null;
  state.nameOfferExpires = null;
  state.pendingNameCheck = false;
  state.showAccountSetup = false;
  state.showAccountReady = false;
  state.needsRegistration = false;

  state.session = null; state.walletOnly = false;
  state.sessionWallet = null;
  state.networkRegistered = null;
  state.resumePaidSetup = false;
  state.signInBeforeSetup = false;
  state.permanentRegistration = false;
  resetAccountReads(state);
  state.identity = null;
  state.sessionExpires = null;
  state.ageConfirmed = false;
  state.wallet = null;
  state.walletProvider = null;
  state.phantomSetupAddress = null;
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

// MetaMask's single eth_accounts RPC can emit accountsChanged([]) before
// rejecting a busy read. Its optional batch API keeps errors distinct from
// empty results. Use it only after the initial connection and selection.
// Forward every provider event and all other requests unchanged.
const accountReaders = new WeakMap();
function metaMaskAccountReader(raw) {
  if (accountReaders.has(raw)) return accountReaders.get(raw);
  if (raw.isMetaMask !== true || typeof raw.on !== 'function' ||
      typeof raw._metamask?.requestBatch !== 'function') return raw;
  let sequence = 0;
  const reader = {
    isMetaMask: true,
    get selectedAddress() { return raw.selectedAddress; },
    on: raw.on.bind(raw),
    request(args) {
      return args.method === 'eth_accounts' ? accounts() : raw.request(args);
    },
  };
  async function accounts() {
    const id = ++sequence;
    const generation = authGeneration;
    const wallet = state.wallet;
    const current = () => generation === authGeneration &&
      state.walletProvider === reader && state.wallet === wallet;
    const invalid = () => {
      if (current()) void clearSession('Wallet changed or disconnected. Sign in again.');
      throw Error('Connected wallet changed');
    };
    const changed = () => {
      const selected = raw.selectedAddress;
      return !current() || !wallet || raw.isConnected?.() === false ||
        (typeof selected === 'string' && selected.toLowerCase() !== wallet.toLowerCase());
    };
    if (changed()) return invalid();
    let replies;
    try {
      replies = await raw._metamask.requestBatch([{jsonrpc: '2.0', method: 'eth_accounts', id}]);
    } catch (error) {
      if (changed() || [4100, 4900, 4901].includes(Number(error?.code))) return invalid();
      throw error;
    }
    if (changed() || !Array.isArray(replies) || replies.length !== 1 ||
        replies[0]?.id !== id || replies[0].jsonrpc !== '2.0') return invalid();
    const [response] = replies;
    if ('error' in response) {
      const code = response.error?.code;
      if ('result' in response || !Number.isInteger(code) || [4100, 4900, 4901].includes(code)) return invalid();
      throw Object.assign(Error('Wallet account check failed'), {code});
    }
    const result = response.result;
    if (!Array.isArray(result) || !result.length ||
        !result.every(value => typeof value === 'string' && /^0x[0-9a-f]{40}$/i.test(value)) ||
        result[0].toLowerCase() !== wallet.toLowerCase()) return invalid();
    return result;
  }
  accountReaders.set(raw, reader);
  return reader;
}

function bindProviderEvents(provider) {
  if (boundProviders.has(provider) || !provider?.on) return;
  boundProviders.add(provider);

  provider.on('accountsChanged', accounts => {
    if (state.walletProvider !== provider) return;
    if (typeof accounts?.[0] === 'string' && accounts[0].toLowerCase() === state.wallet?.toLowerCase()) return;
    clearSession('Wallet account changed. Sign in again.');
  });
  provider.on('chainChanged', (chainHex) => {
    const phantom = state.walletKind === 'phantom';
    if (state.walletProvider === provider && Number(chainHex) !== (phantom ? PHANTOM_SIGN_IN_CHAIN_ID : 324)) {
      clearSession(phantom ? 'Phantom left Ethereum Mainnet. Sign in again.' : 'Wallet left ZKsync Era. Sign in again.');
    }
  });
  provider.on('disconnect', () => {
    if(state.walletProvider===provider)clearSession('Wallet disconnected.');
  });
}

function discardExpiredName() {
  state.nameOffer = null;
  state.nameOfferExpires = null;
  state.walletError = 'This name offer expired. Generate a new name to continue.';
  scheduleSessionExpiry(state.setupExpires);
  renderConsole();
}

function scheduleSessionExpiry(expires) {
  if (sessionExpiryTimer) clearTimeout(sessionExpiryTimer);

  const delay = Math.max(0, (expires * 1000) - Date.now());
  const timer = setTimeout(() => {
    // A superseded or cancelled timer cannot expire the current authorization.
    if (sessionExpiryTimer !== timer) return;
    sessionExpiryTimer = null;
    // An offer can end before the wallet's setup authorization. Never
    // submit the expired offer or extend the original setup deadline.
    // A paid name prompt or registration response can outlast the offer.
    // Keep the controls locked until it settles. Only the setup deadline
    // ends the session. registerTesterAccount checks the offer before sending.
    if (registrationAttempt && state.resumePaidSetup && state.setupToken &&
        expires === state.nameOfferExpires && expires < state.setupExpires && Date.now() < state.setupExpires * 1000) {
      scheduleSessionExpiry(state.setupExpires);
      return;
    }
    if (state.setupToken && state.nameOffer && !registrationAttempt && !state.registrationReceipt &&
        !state.authBusy && expires === state.nameOfferExpires && expires < state.setupExpires && Date.now() < state.setupExpires * 1000) {
      discardExpiredName();
      return;
    }
    if (state.setupToken && state.registrationReceipt && !registrationAttempt) {
      authGeneration++;
      state.setupToken = null;
      state.setupExpires = null;
      state.nameOffer = null;
      state.nameOfferExpires = null;
      state.walletError = '';
      renderConsole();
      return;
    }
    // Expiry belongs to this tab. Provider changes and logout still reach all tabs.
    clearSession('Session expired. Sign in again.', true, false);
  }, delay);
  sessionExpiryTimer = timer;
}

async function validateSessionWallet(token = state.session, { passive = false, retrySetupRead = false } = {}) {
  if (state.session !== token || !state.wallet) return false;
  const wallet = token ? state.sessionWallet : state.wallet;
  const provider = state.walletProvider;
  const generation = authGeneration;
  const stillCurrent = () => generation === authGeneration && state.session === token &&
    state.wallet === wallet && state.walletProvider === provider;
  if (!wallet || !provider?.request) {
    await clearSession('Active wallet could not be verified. Sign in again.');
    return false;
  }

  try {
    const busy = Symbol('pending wallet read');
    // A temporary failure can settle Promise.all before its sibling returns.
    // Process definitive evidence on each read, even when the other is pending.
    const read = async method => {
      let value;
      try {
        value = await provider.request({ method });
      } catch (error) {
        const code = Number(error?.code);
        if (stillCurrent() && [4100, 4900, 4901].includes(code)) {
          await clearSession('Active wallet could not be verified. Sign in again.');
        }
        if (retrySetupRead && !token && state.walletKind === 'metamask' &&
            [-32002, -32000].includes(code)) return busy;
        throw error;
      }
      if (!stillCurrent()) return busy;
      const matches = method === 'eth_accounts'
        ? Array.isArray(value) && typeof value[0] === 'string' && value[0].toLowerCase() === wallet.toLowerCase()
        : Number(value) === (state.walletKind === 'phantom' ? PHANTOM_SIGN_IN_CHAIN_ID : 324);
      if (!matches) {
        await clearSession('Wallet changed or disconnected. Sign in again.');
        throw Error('Connected wallet changed');
      }
      return value;
    };
    const [accounts, chainHex] = await Promise.all([read('eth_accounts'), read('eth_chainId')]);
    if (!stillCurrent()) return false;
    const selectedAddress = state.walletKind === 'metamask' ? provider.selectedAddress : undefined;
    if (typeof selectedAddress === 'string' && selectedAddress.toLowerCase() !== wallet.toLowerCase()) {
      await clearSession('Wallet changed or disconnected. Sign in again.');
      return false;
    }
    if (accounts === busy || chainHex === busy) {
      // Repeat the pair once. Never repeat a signature or a state-changing call.
      await new Promise(resolve => setTimeout(resolve, 200));
      return stillCurrent() && validateSessionWallet(token, { passive });
    }
    return true;
  } catch (error) {
    // A temporary read failure cannot authorize an action. Background checks
    // can retry, but revoked permissions and disconnections end access now.
    const retryRead = passive && state.walletKind === 'metamask';
    if (stillCurrent() && ((!token && !retryRead) || [4100, 4900, 4901].includes(Number(error?.code)))) {
      await clearSession('Active wallet could not be verified. Sign in again.');
    }
    return false;
  }
}

function scheduleWalletContextCheck(token) {
  if (walletContextTimer) clearTimeout(walletContextTimer);
  const provider = state.walletProvider;
  const wallet = state.wallet;
  const current = () => state.session === token && state.walletProvider === provider && state.wallet === wallet;
  const check = async () => {
    if (!current()) return;
    const timer = walletContextTimer;
    await validateSessionWallet(token, { passive: true });
    if (walletContextTimer !== timer) return;
    if (current()) walletContextTimer = setTimeout(check, 1000);
  };
  walletContextTimer = setTimeout(check, 1000);
}

// The extension's own picker can move focus outside the document. Only wallet
// evidence can establish that the connected account or chain changed.
function recheckWallet() {
  if (state.wallet) void validateSessionWallet(state.session, { passive: true });
}

window.addEventListener('focus', recheckWallet);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) recheckWallet();
});

async function connectBrowserWallet() {
  if (!state.ageConfirmed || state.authBusy) return;
  const attempt = ++authGeneration;
  state.walletError = '';
  state.needsRegistration = false;
  state.authBusy = true;
  renderConsole();

  try {
    const phantom = state.walletKind === 'phantom';
    let provider = phantom ? await discoverPhantomProvider() : selectProvider(state.walletKind);
    if (attempt !== authGeneration) return;
    if (!provider?.request) {
      throw new Error('Compatible browser wallet not detected');
    }

    let manualMetaMaskSignIn = false;
    if (state.walletKind === 'metamask') {
      try {
        await provider.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] });
      } catch (error) {
        if (![4200, -32601].includes(Number(error?.code))) throw error;
        manualMetaMaskSignIn = true;
      }
      if (attempt !== authGeneration) return;
    }
    const accounts = await provider.request({
      method: state.walletKind === 'metamask' && !manualMetaMaskSignIn ? 'eth_accounts' : 'eth_requestAccounts',
    });
    if (state.walletKind === 'metamask' && accounts?.length > 1) {
      throw new Error('Choose one MetaMask account for nulladit.org, then connect again.');
    }
    const wallet = accounts?.[0];

    if (!/^0x[a-fA-F0-9]{40}$/.test(wallet || '')) {
      throw new Error('Wallet did not provide a valid address');
    }

    if (attempt !== authGeneration) return;
    if (state.phantomSetupAddress && wallet.toLowerCase() !== state.phantomSetupAddress.toLowerCase()) {
      throw new Error('Select the same Ethereum address you used in Phantom. No payment was requested.');
    }
    const {selectMessagingGateway} = await import('./messaging-gateway.js');
    await selectMessagingGateway();
    if (attempt !== authGeneration) return;
    if (!phantom) await ensureEra(provider, wallet);

    const currentAccounts = await provider.request({method:'eth_accounts'});
    const currentChain = await provider.request({method:'eth_chainId'});
    if (phantom && Number(currentChain) !== PHANTOM_SIGN_IN_CHAIN_ID) {
      throw new Error('Select Ethereum Mainnet in Phantom and try again.');
    }
    if (currentAccounts?.[0]?.toLowerCase() !== wallet.toLowerCase() ||
        Number(currentChain) !== (phantom ? PHANTOM_SIGN_IN_CHAIN_ID : 324)) {
      throw new Error('Wallet changed during authentication');
    }
    if (attempt !== authGeneration) return;
    state.wallet = wallet;
    if (state.walletKind === 'metamask') provider = metaMaskAccountReader(provider);
    state.walletProvider = provider;
    state.phantomSetupAddress = null;
    try { localStorage.setItem('nulladit.wallet-kind', state.walletKind); } catch {}
    bindProviderEvents(provider);
    scheduleWalletContextCheck(null);
    state.walletError = '';
    state.resumePaidSetup = false;
    state.signInBeforeSetup = false;
    state.permanentRegistration = false;
    if (phantom) {
      state.authBusy = false;
      await connectNodeSession();
      return;
    }
    // Automatic sign-in performs its own gateway account lookup. The
    // registration read must not spend a login challenge before that attempt.
    await checkRegistrationStatus({
      lookupGateway: manualMetaMaskSignIn || Boolean(savedRegistrationHash(wallet)),
    });
    if (attempt !== authGeneration) return;
    const savedHash = savedRegistrationHash(wallet);
    if (savedHash) {
      if (!await validateSessionWallet(null, {retrySetupRead: true}) || attempt !== authGeneration) return;
      await verifySavedRegistrationWallet(provider, wallet);
      if (attempt !== authGeneration || !await validateSessionWallet(null, {retrySetupRead: true}) || attempt !== authGeneration) return;
      watchRegistrationReceipt(savedHash);
      return;
    }
    if (manualMetaMaskSignIn) return;

    // Continue directly into wallet-bound sign-in. A returning account receives
    // a server challenge and must approve its signature before a session exists.
    // An unregistered wallet gets the explicit registration choice instead.
    state.authBusy = false;
    await connectNodeSession(false);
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
    }
  }
}

async function checkRegistrationStatus({lookupGateway = true} = {}) {
  const wallet = state.wallet, generation = authGeneration;
  state.networkRegistered = null;
  state.registrationReadError = false;
  let chainRegistered = false;
  let chainReadFailed = false;
  try {
    chainRegistered = await hasNetworkRegistration(state.walletProvider, wallet);
  } catch {
    chainReadFailed = true;
  }
  if (wallet !== state.wallet || generation !== authGeneration) return;
  if (chainRegistered) {
    state.networkRegistered = true;
    rememberSignedTransaction();
    return;
  }
  if (!lookupGateway) {
    state.networkRegistered = chainReadFailed ? null : false;
    state.registrationReadError = chainReadFailed;
    return;
  }
  try {
    const gatewayRegistered = await hasGatewayAccount(wallet, {includeWalletOnly: false});
    if (wallet !== state.wallet || generation !== authGeneration) return;
    if (gatewayRegistered) {
      state.networkRegistered = true;
    } else if (chainReadFailed) {
      state.registrationReadError = true;
    } else {
      state.networkRegistered = false;
    }
  } catch {
    if (wallet === state.wallet && generation === authGeneration) {
      state.registrationReadError = true;
    }
  }
}

function messagingAction() {
  if (awaitingRegistrationReceipt()) return `<button type="button" disabled>Use account</button>
    <button id="resume-accepted" type="button">Resume without payment</button>
    <button id="login-existing" type="button">Sign in to an existing account</button>`;
  if (state.walletKind !== 'phantom' && state.networkRegistered == null && !state.registrationReadError &&
      !state.resumePaidSetup && !state.signInBeforeSetup) {
    return '<p role="status">Checking wallet registration…</p>';
  }
  const disabled = state.authBusy ? 'disabled' : '';
  const resumeSetup = state.resumePaidSetup && state.registrationReceipt?.status !== 'failed';
  const sessionAction = state.authBusy
    ? 'Signing in…'
    : state.signInBeforeSetup ? 'Open message session'
    : !state.registrationReceipt && state.walletError.startsWith('Messaging sign-in incomplete:')
      ? 'Retry message sign-in'
      : state.registrationReceipt?.status === 'confirmed' && !resumeSetup ? 'Use account' : 'Open message session';
  const open = `<button id="connect-node" ${disabled}>${sessionAction}</button>`;
  if (state.signInBeforeSetup) {
    return (state.walletError || state.authBusy ? '' :
      '<p>Sign in with the wallet that registered. If you still need a name, you can finish setup without another payment.</p>') + open;
  }
  // An unsuccessful registration read cannot establish account absence.
  if (state.registrationReadError) {
    const recover = state.walletKind === 'phantom' ? '' : `<button id="resume-accepted" ${disabled}>Resume without payment</button>`;
    return open + recover + `<button id="retry-registration" ${disabled}>Retry registration check</button>`;
  }
  if (state.walletKind === 'phantom' && state.phantomSetupAddress) {
    return `<p>Continue with the same Ethereum address in a ZKsync Era wallet. Existing accounts can sign in. New accounts pay Apesoft through the registration contract.</p>
      <p>${registrationFeeNotice}</p><button id="start-phantom-setup" ${disabled}>Create or finish account</button> ${open}`;
  }
  if (state.walletKind === 'phantom' || (state.networkRegistered && !resumeSetup)) return open;
  const label = state.walletError.startsWith('Account creation incomplete: [SETUP-')
    ? 'Retry account setup'
    : resumeSetup ? 'Finish account setup' : 'Register this wallet';
  const create = `<button id="create-messaging-account" ${disabled}>${label}</button>`;
  // Keep signed returning login distinct from explicit setup, even on another device.
  return open + create;
}

async function connectNodeSession(createAccount = false) {
  if (!state.wallet || state.session || state.authBusy || awaitingRegistrationReceipt()) return;
  if (createAccount && state.signInBeforeSetup) return;
  const attempt = ++authGeneration;
  const wallet = state.wallet;
  const provider = state.walletProvider;
  const phantom = state.walletKind === 'phantom';
  const recovering = state.pendingNameCheck;
  if (recovering && (createAccount || !state.setupToken || state.setupExpires * 1000 <= Date.now())) {
    await clearSession('Session expired. Sign in again.', true, false);
    return;
  }
  // Returning login supersedes the setup timer, not its server-side expiry.
  if (!recovering && !createAccount && state.setupToken && sessionExpiryTimer != null) {
    clearTimeout(sessionExpiryTimer);
    sessionExpiryTimer = null;
  }
  state.authBusy = true;
  state.walletError = '';
  state.phantomSetupAddress = null;
  renderConsole();
  let requestingName = false;
  try {
    // MetaMask can change the selected address while leaving the site's
    // permitted account list intact. Check both before a recovery prompt.
    if ((recovering || state.signInBeforeSetup || (createAccount && state.resumePaidSetup)) &&
        (!await verifySetupWallet(attempt) || attempt !== authGeneration)) return;
    const resumeName = createAccount && state.setupToken && !state.nameOffer &&
      state.setupExpires > Math.floor(Date.now() / 1000);
    const result = resumeName
      ? { needsRegistration: true, setupToken: state.setupToken, setupExpires: state.setupExpires }
      : await authenticateWallet(provider, wallet, {
          createAccount, phantom,
          recoverName: recovering ? state.candidate : undefined,
          setupCurrent: () => attempt === authGeneration && state.wallet === wallet && state.walletProvider === provider &&
            (!recovering || (state.pendingNameCheck && state.setupExpires * 1000 > Date.now()))
        });
    if (attempt !== authGeneration) { if (result.token) await revokeSession(result.token); if (result.setupToken) await revokeSetupSession(result.setupToken); return; }

    if (result.needsRegistration) {
      // A sign-in request never authorizes account setup or name selection.
      if (!createAccount) {
        await revokeSetupSession(result.setupToken);
        throw Error('Unexpected setup authorization during messaging sign-in. Retry existing account login.');
      }
      if (!resumeName && (!registrar || result.messagingRegistrar?.toLowerCase() !== registrar.toLowerCase())) {
        await revokeSetupSession(result.setupToken);
        throw Error('Gateway is not ready for this registration contract. No payment requested.');
      }
      if (resumeName) {
        if (!await verifySetupWallet(attempt) || attempt !== authGeneration) return;
      } else if (!await validateSessionWallet(null, {retrySetupRead: true}) || attempt !== authGeneration) {
        await revokeSetupSession(result.setupToken);
        return;
      }
      state.needsRegistration = true;
      state.setupToken = result.setupToken;
      state.setupExpires = result.setupExpires;
      if (result.setupExpires <= Math.floor(Date.now() / 1000)) {
        throw Error('Account-setup authorization expired. Restart account setup.');
      }
      requestingName = true;
      const offer = await generateNameOffer(result.setupToken);
      if (!await verifySetupWallet(attempt) || attempt !== authGeneration) {
        // Never display an unverified offer. A retry can use the already
        // authenticated setup until its original deadline.
        if (attempt === authGeneration && state.setupToken === result.setupToken) {
          scheduleSessionExpiry(result.setupExpires);
        }
        return;
      }
      const now = Math.floor(Date.now() / 1000);
      if (result.setupExpires <= now) {
        throw Error('Account-setup authorization expired. Restart account setup.');
      }
      checkNameAfterWalletRead(offer);
      requestingName = false;
      state.candidate = offer.network_name;
      state.nameOffer = offer.offer_token;
      state.nameOfferExpires = offer.expires_at;
      state.permanentRegistration = offer.messaging_registration === 'era-permanent-v1';
      if (state.permanentRegistration && (offer.registration_accepted === true || state.resumePaidSetup)) {
        // Persist a verified enrollment before the user signs their name.
        const accepted = offer.registration_accepted === true ||
          await checkAcceptedRegistration(result.setupToken, wallet, registrar);
        if (attempt !== authGeneration) return;
        if (accepted) {
          state.networkRegistered = true;
          state.registrationReadError = false;
          state.resumePaidSetup = true;
          stopRegistrationReceiptWatch();
        }
      }
      state.showAccountSetup = true;
      if (!state.resumePaidSetup) watchRegistrationReceipt(savedRegistrationHash(wallet));
      scheduleSessionExpiry(Math.min(result.setupExpires, offer.expires_at));
      state.walletError = '';
      return;
    }

    if (recovering) {
      if (!await verifySetupWallet(attempt) || attempt !== authGeneration) {
        await revokeSession(result.token);
        return;
      }
      if (Date.now() >= state.setupExpires * 1000 || Date.now() >= result.expires * 1000) {
        void revokeSession(result.token);
        await clearSession('Session expired. Sign in again.', true, false);
        return;
      }
      state.pendingNameCheck = false;
      state.showAccountReady = true;
    }
    state.walletOnly = result.walletOnly === true;
    // A successful signed messaging login supersedes tentative registration reads.
    state.networkRegistered = true;
    state.registrationReadError = false;
    state.resumePaidSetup = false;
    state.signInBeforeSetup = false;
    // A completed login supersedes earlier setup authorization and name selection.
    const supersededSetupToken = state.setupToken;
    state.setupToken = null;
    state.setupExpires = null;
    state.nameOffer = null;
    state.nameOfferExpires = null;
    state.needsRegistration = false;
    state.showAccountSetup = false;
    if (supersededSetupToken) void revokeSetupSession(supersededSetupToken);
    clearSavedRegistrationHash(wallet);
    stopRegistrationReceiptWatch();
    if (state.session && state.session !== result.token) resetAccountReads(state);
    state.session = result.token;
    state.sessionWallet = wallet;
    state.identity = result.identity;
    state.sessionExpires = result.expires;
    scheduleSessionExpiry(result.expires);
    scheduleWalletContextCheck(result.token);
    if (usesAurora || state.walletOnly) void loadAccountSnapshot(state).then(updated => {
      if (!updated) return;
      // A late inbox response must not replace a Whitelist form in use.
      if (state.tab === 'contacts') showApprovals();
      else if (state.tab === 'messages') renderConsole();
    });

  } catch (error) {
    if (attempt !== authGeneration) return;
    if ([4100, 4900, 4901].includes(Number(error?.code))) {
      await clearSession('Active wallet could not be verified. Sign in again.');
      return;
    }
    if (recovering) {
      state.walletError = error?.code === 4001 ? 'Sign-in cancelled. You can check this name again.' :
        'Could not confirm this name. Try again later or return to sign-in with the same wallet. Do not pay again.';
      return;
    }
    if (requestingName && retryNameRequest(error) && state.setupExpires > Math.floor(Date.now() / 1000)) {
      if (sessionExpiryTimer == null) scheduleSessionExpiry(state.setupExpires);
      state.walletError = 'Account creation incomplete: ' + error.message + '. Retry registration to load your name.';
      return;
    }
    const setupToken = state.setupToken;
    state.setupToken = null;
    if (state.setupExpires != null && sessionExpiryTimer != null) {
      clearTimeout(sessionExpiryTimer);
      sessionExpiryTimer = null;
    }
    state.setupExpires = null;
    state.nameOffer = null;
    state.nameOfferExpires = null;
    state.needsRegistration = false;
    state.showAccountSetup = false;
    if (setupToken) void revokeSetupSession(setupToken);
    if (requestingName && error?.status === 403) {
      // A bound wallet and an invalid setup session can look identical.
      // Discard setup authority. Never reinterpret its signature as a login.
      if (!await validateSessionWallet() || attempt !== authGeneration) return;
      state.signInBeforeSetup = true;
      state.walletError = 'The gateway declined the name request. You may already have an account, or setup may have expired. Choose Open message session to sign in. Do not pay again.';
      return;
    }
    if (phantom && error?.walletOnlyLoginRejected) {
      if (await validateSessionWallet() && attempt === authGeneration) {
        state.phantomSetupAddress = wallet;
        state.walletError = 'Messaging sign-in incomplete: the gateway could not open a NULLADIT session for this Phantom address. Local wallet access is available.';
      }
      return;
    }
    if (!createAccount && (error?.code === 'ACCOUNT_NOT_SET_UP' ||
        error?.walletOnlyLoginRejected)) {
      // Recover even if another browser submitted the transaction. A wallet-only
      // gateway can report an unmatched account after the login signature.
      let canResume = state.resumePaidSetup || ['accepted', 'confirmed', 'finalized'].includes(state.registrationReceipt?.status);
      if (!canResume && !phantom && state.networkRegistered === true) {
        canResume = await hasNetworkRegistration(provider, wallet, 'latest').catch(() => false);
        if (attempt !== authGeneration || !await validateSessionWallet() || attempt !== authGeneration) return;
      }
      state.resumePaidSetup = canResume;
      state.signInBeforeSetup = false;
      if (canResume) {
        state.walletError = 'Messaging sign-in incomplete: ' +
          (error.code === 'ACCOUNT_NOT_SET_UP' ? error.message + ' ' : 'The gateway could not open a session. ') +
          'If you never locked a name, choose Finish account setup. It asks for a signature only. If you already have a name, check the connected wallet. Do not pay again.';
        return;
      }
    }
    if (!createAccount && error?.status === 429 && state.networkRegistered !== true) {
      state.registrationReadError = true;
    }
    const purpose = state.tab === 'contacts' && !createAccount ? 'Contact check incomplete: ' :
      createAccount ? 'Account creation incomplete: ' : 'Messaging sign-in incomplete: ';
    state.walletError = purpose + (error?.message || 'Connection failed') + '. Local wallet access remains available.';
  } finally {
    if (attempt === authGeneration) { state.authBusy = false; renderConsole(); }
  }
}

// The provider read can outlast a newly returned offer. Never replace a
// still-current choice or extend the setup authorization in that case.
function checkNameAfterWalletRead(offer) {
  if (offer.expires_at <= Math.floor(Date.now() / 1000)) {
    throw Object.assign(new Error('The new name offer expired during wallet verification'), {code: 'NAME_OFFER_EXPIRED'});
  }
}

function retryNameRequest(error) {
  return error?.code === 'NAME_OFFER_EXPIRED' ||
    error?.code === 'NAME_SERVICE_UNREACHABLE' || [408, 429, 502, 503, 504].includes(error?.status) || error?.name === 'TimeoutError';
}

// Only a successful check permits a setup action. A transient MetaMask read
// failure leaves the controls available for a manual retry with a fresh check.
async function verifySetupWallet(attempt) {
  if (attempt !== authGeneration) return false;
  const verified = await validateSessionWallet(null, { passive: true });
  if (attempt !== authGeneration) return false;
  if (!verified) {
    state.walletError = 'Could not verify MetaMask right now. Check your wallet and try again.';
    renderConsole();
    return false;
  }
  return true;
}

// A network transition is not a wallet disconnect. Preserve a short-lived
// chooser in this tab only. Do not interfere with receipt watches or a
// pending payment. The original expiry and wallet checks keep running.
function canPauseSetup() {
  return state.showAccountSetup && state.setupToken && state.wallet && state.walletProvider &&
    state.setupExpires * 1000 > Date.now() && !state.registrationReceipt &&
    (!registrationAttempt || state.resumePaidSetup);
}

function updateSetupConnectivity() {
  const card = document.querySelector('.account-setup-card');
  if (!card) return;
  const note = card.querySelector('#setup-offline');
  if (navigator.onLine === false && canPauseSetup()) {
    // Never rebuild the form here. The pending signature owns its disabled buttons.
    for (const button of card.querySelectorAll('#generate-setup-name:enabled, #lock-setup-name:enabled, #check-paid-name:enabled')) {
      button.dataset.pausedOffline = 'true';
      button.disabled = true;
    }
    if (!note) {
      const status = document.createElement('p');
      status.id = 'setup-offline';
      status.setAttribute('role', 'status');
      status.textContent = 'You’re offline. Reconnect to continue. Your setup and name can still expire.';
      card.querySelector('h1').after(status);
    }
  } else if (note) {
    note.remove();
    for (const button of card.querySelectorAll('[data-paused-offline]')) {
      delete button.dataset.pausedOffline;
      button.disabled = false;
    }
  }
}

window.addEventListener('offline', () => {
  if (state.session) return;
  if (canPauseSetup()) {
    updateSetupConnectivity();
    return;
  }
  registrationAttempt?.abort();
  stopRegistrationReceiptWatch();
  state.pendingNameCheck = false;
  state.showAccountReady = false;
  forgetWalletActivation(state);
  authGeneration++; resetMessenger(); state.session = null; state.walletOnly = false; state.sessionWallet = null; state.identity = null; state.sessionExpires = null; state.setupToken = null; state.showAccountSetup = false; state.needsRegistration = false; state.authBusy = false; state.walletError = 'Internet offline. Local tools remain available.'; if (sessionExpiryTimer) clearTimeout(sessionExpiryTimer); if (walletContextTimer) { clearTimeout(walletContextTimer); walletContextTimer = null; } renderConsole();
});

window.addEventListener('online', recheckWallet);
window.addEventListener('online', updateSetupConnectivity);


let nodeTimer;
function directoryVisible() {
  return state.tab === 'active-nodes' && !document.hidden && document.querySelector('#refresh-active-nodes');
}

function scheduleDirectory() {
  clearTimeout(nodeTimer);
  if (!directoryVisible()) {
    state.gatewayHealth = null;
    return;
  }
  if (state.activeNodesBusy) return;
  const snapshot = state.gatewayHealth;
  if (!snapshot || Date.now() >= snapshot.checked + 30000) {
    void refreshActiveNodes();
    return;
  }
  const sfo3Expiry = snapshot.sfo3?.until * 1000;
  const expiry = Math.min(snapshot.checked + 30000,
    sfo3Expiry > snapshot.checked ? sfo3Expiry : Infinity,
    ...snapshot.nodes.filter(n => n.until).map(n => n.until*1000));
  nodeTimer = setTimeout(() => {
    if (!directoryVisible()) return;
    state.gatewayHealth = null;
    void refreshActiveNodes();
  }, Math.max(0, expiry-Date.now()));
}

document.addEventListener('visibilitychange', scheduleDirectory);

async function refreshActiveNodes() {
  if (state.activeNodesBusy || !directoryVisible()) return;
  state.activeNodesBusy = true;
  state.gatewayHealth = null;
  renderConsole();
  try {
    const result = await checkActiveNodes();
    if (directoryVisible()) state.gatewayHealth = result;
  } finally {
    state.activeNodesBusy = false;
    if (directoryVisible()) renderConsole();
  }
}

async function refreshLocalNodeHealth() {
  if (state.localHealthBusy || !LOCAL_OPERATOR_MODE) return;
  state.localHealthBusy = true;
  state.localHealth = null;
  state.localNodeInfo = null;
  state.localNodeMessage = 'Checking the local runtime…';
  const attempt = authGeneration;
  renderConsole();
  try {
    const response = await fetch('/health', {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3000)
    });
    const data = await response.json();
    if (response.ok && data.service === 'NULLADIT' &&
        ['local','experimental-local-preview'].includes(data.status) &&
        /^nd-[0-9a-f]{64}$/.test(data.node) && attempt === authGeneration) {
      state.localHealth = data.node;
      state.localNodeInfo = data;
      state.localNodeMessage = 'ACTIVE LOCALLY. This confirms the process answered /health; network validity is not verified.';
    } else if (attempt === authGeneration) {
      state.localNodeMessage = 'STATUS UNKNOWN. The local endpoint responded with data that does not identify a valid NULLADIT runtime.';
    }
  } catch {
    if (attempt === authGeneration) {
      state.localNodeMessage = 'STATUS UNKNOWN. The local health endpoint could not be checked.';
    }
  } finally {
    state.localHealthBusy = false;
    renderConsole();
  }
}

async function enrollLocalNode() {
  const info = state.localNodeInfo;
  if (!LOCAL_OPERATOR_MODE || state.walletKind === 'phantom' || !state.wallet || !state.walletProvider ||
      !info?.contract_enforcement ||
      !/^0x[0-9a-fA-F]{40}$/.test(info.peer_registry || '')) return;
  const attempt = authGeneration;
  const { wallet, walletProvider: provider } = state;
  nodeEnrollmentAttempt = attempt;
  try {
    state.localHealthBusy = true;
    state.localNodeMessage = 'Preparing permissionless node enrollment…';
    renderConsole();
    await ensureEra(provider, wallet);
    const raw = Uint8Array.from(
      atob(info.public_key), character => character.charCodeAt(0)
    );
    if (raw.length !== 32) throw Error('Invalid local node public key');
    const { keccak_256 } = await import('@noble/hashes/sha3');
    const selector = [...keccak_256(new TextEncoder().encode('enroll(bytes32)')).slice(0,4)]
      .map(byte => byte.toString(16).padStart(2,'0')).join('');
    const key = [...raw].map(byte => byte.toString(16).padStart(2,'0')).join('');
    if (attempt !== authGeneration || !await validateSessionWallet() || attempt !== authGeneration) return;
    const hash = await provider.request({
      method: 'eth_sendTransaction',
      params: [{
        from: wallet,
        to: info.peer_registry,
        data: '0x' + selector + key,
        value: '0x0',
      }],
    });
    if (attempt !== authGeneration) return;
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash || '')) {
      throw Error('Wallet did not return a transaction hash');
    }
    rememberSignedTransaction();
    state.localNodeMessage = 'Enrollment submitted. The node will announce itself automatically after finalization. Transaction: ' + hash;
  } catch (error) {
    if (attempt !== authGeneration) return;
    state.localNodeMessage = error?.code === 4001
      ? 'Node enrollment cancelled.'
      : error?.message || 'Node enrollment failed.';
  } finally {
    if (nodeEnrollmentAttempt === attempt) nodeEnrollmentAttempt = null;
    state.localHealthBusy = false;
    renderConsole();
  }
}

function bindRegistrationRecovery() {
  document.querySelector('#login-existing')?.addEventListener('click', () => {
    if (state.authBusy) return;
    stopRegistrationReceiptWatch();
    state.resumePaidSetup = true;
    void connectNodeSession(false);
  });
  document.querySelector('#resume-accepted')?.addEventListener('click', async () => {
    const generation = authGeneration;
    if (state.authBusy || !await validateSessionWallet() || generation !== authGeneration ||
        state.signInBeforeSetup || state.authBusy) return;
    stopRegistrationReceiptWatch();
    state.resumePaidSetup = true;
    state.registrationReadError = false;
    if (state.setupToken && state.nameOffer) {
      state.showAccountSetup = true;
      renderConsole();
    } else {
      await connectNodeSession(true);
    }
  });
}

function bind() {
  bindRegistrationRecovery();
  document.querySelector('#check-wallet-node')?.addEventListener('click', checkWalletNode);
  document.querySelector('#local-health')?.addEventListener('click', refreshLocalNodeHealth);
  document.querySelector('#refresh-active-nodes')?.addEventListener('click', refreshActiveNodes);
  scheduleDirectory();
  document.querySelector('#enroll-local-node')?.addEventListener('click', enrollLocalNode);
  bindLocalTools(state, renderConsole);
  if (state.tab === 'contacts' && state.session) {
    document.querySelector('#refresh-approvals')?.addEventListener('click', refreshApprovals);
    if (state.contactApprovals?.token === state.session) showApprovals();
    else void refreshApprovals();
  }
  if (state.session && ((!usesAurora && !state.walletOnly) || state.tab === 'contacts')) {
    bindMessenger(state, renderConsole, validateSessionWallet, refreshApprovals, escapeHTML);
  }
  if (state.session && (usesAurora || state.walletOnly)) bindAccountSnapshot(state, renderConsole, validateSessionWallet);
  if (state.session && ['contacts','messages'].includes(state.tab)) paintNicknames(state, nodeBase().origin);
  if (usesAurora) attachAurora(state, validateSessionWallet);
  const historyStatus = document.querySelector('#chat-history-status');
  if (historyStatus) {
    try {
      void showHistoryTransferAvailability(historyStatus, nodeBase());
    } catch {
      historyStatus.textContent = 'Could not check the connected node for Aurora Passage.';
    }
  }
  document.querySelector('#connect-node')?.addEventListener('click', () => connectNodeSession(false));
  document.querySelector('#start-phantom-setup')?.addEventListener('click', async () => {
    const address = state.phantomSetupAddress;
    const attempt = authGeneration;
    if (!address || state.authBusy || !await validateSessionWallet() || attempt !== authGeneration || state.authBusy) return;
    await clearSession('Choose a ZKsync Era wallet to continue.', false);
    state.phantomSetupAddress = address;
    state.walletKind = 'metamask';
    renderConsole();
  });
  document.querySelector('#check-my-contacts')?.addEventListener('click', () => connectNodeSession(false));
  document.querySelector('#retry-registration')?.addEventListener('click', async () => {
    const pending = checkRegistrationStatus();
    renderConsole();
    await pending;
    renderConsole();
  });
  document.querySelector('#create-messaging-account')?.addEventListener('click', () => {
    if (state.setupToken && state.nameOffer) {
      state.showAccountSetup = true;
      renderConsole();
    } else {
      void connectNodeSession(true);
    }
  });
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

let stopNoticeClock;

export function renderConsole() {
  if (!state.session || state.tab !== 'messages' || !state.wallet || state.showAccountReady || state.showAccountSetup) closeAurora();
  clearTimeout(approvalRetryTimer);
  stopNoticeClock?.();
  stopNoticeClock = undefined;
  stopLoginGridVisualizer?.();
  stopLoginGridVisualizer = null;
  if (new URLSearchParams(location.search).get('view') === 'active-nodes') {
    state.tab = 'active-nodes';
    document.querySelector('#app').innerHTML = '<main class="console-main"><a href="/?client=1">Back to messenger</a>' + activeNodesView() + '</main>';
    document.querySelector('#refresh-active-nodes').addEventListener('click', refreshActiveNodes);
    scheduleDirectory();
    return;
  }
  const accountReady = state.showAccountReady && state.session;
  const authenticationMode = !state.wallet || state.showAccountSetup || accountReady;
  document.body.style.overflowX = 'hidden';
  document.body.style.overflowY = authenticationMode ? 'auto' : '';
  if (accountReady) {
    document.querySelector('#app').innerHTML = `
      <main class="auth-page">
        <canvas id="audio-grid-visualizer" class="audio-grid-visualizer" aria-hidden="true"></canvas>
        <section class="auth-card">
          <h1>Account ready</h1>
          <p>${escapeHTML(state.candidate)} is your permanent NULLADIT name.</p>
          <button id="add-first-contacts" type="button">Add contacts</button>
        </section>
        ${audioGridControl()}
      </main>
    `;
    mountAudioGrid('.auth-page');
    document.querySelector('#add-first-contacts').addEventListener('click', async () => {
      const token = state.session;
      if (!token || !await validateSessionWallet(token) || token !== state.session) return;
      state.showAccountReady = false;
      state.tab = 'contacts';
      renderConsole();
    });
    return;
  }
  if (!state.wallet || state.showAccountSetup) {
    document.querySelector('#app').innerHTML = authenticationGate();
    mountAudioGrid('.auth-page');
    bindRegistrationRecovery();
    if (document.querySelector('#registration-quote')) void showRegistrationPrice(document.querySelector('#registration-quote'));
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
    });
    document.querySelector('#age-confirmation')?.addEventListener('change', event => {
      state.ageConfirmed = event.target.checked === true;
      document.querySelector('#connect-and-authenticate').disabled = !state.ageConfirmed || state.authBusy || state.needsRegistration;
    });
    document.querySelector('#connect-and-authenticate')
      ?.addEventListener('click', connectBrowserWallet);
    document.querySelector('#cancel-phantom-setup')?.addEventListener('click', () => {
      state.walletKind = 'phantom';
      void clearSession('Connect your wallet to continue.', false, false);
    });
    document.querySelector('#open-receipt-whitelist')?.addEventListener('click', async () => {
      const receipt = state.registrationReceipt;
      if (!receipt || !await validateSessionWallet() || receipt !== state.registrationReceipt) return;
      state.showAccountSetup = false;
      state.tab = 'contacts';
      renderConsole();
    });

    if (state.showAccountSetup) updateSetupConnectivity();
    document.querySelector('#check-paid-name')?.addEventListener('click', () => connectNodeSession(false));
    document.querySelector('#exit-name-check')?.addEventListener('click', () =>
      clearSession('Sign in with the same wallet to check your account. Do not pay again.', true, false));
    document.querySelector('#generate-setup-name')
      ?.addEventListener('click', async () => {
        const attempt = authGeneration;
        try {
          const button = document.querySelector('#generate-setup-name');
          button.disabled = true;
          document.querySelector('#lock-setup-name').disabled = true;
          if (!await verifySetupWallet(attempt) || attempt !== authGeneration) return;
          if (!state.setupToken || state.setupExpires * 1000 <= Date.now()) {
            await clearSession('Session expired. Sign in again.', true, false);
            return;
          }
          const offer = await generateNameOffer(state.setupToken);
          if (!await verifySetupWallet(attempt) || attempt !== authGeneration) return;
          if (state.setupExpires * 1000 <= Date.now()) {
            await clearSession('Session expired. Sign in again.', true, false);
            return;
          }
          checkNameAfterWalletRead(offer);
          state.candidate = offer.network_name;
          state.nameOffer = offer.offer_token;
          state.nameOfferExpires = offer.expires_at;
          state.walletError = '';
          scheduleSessionExpiry(Math.min(state.setupExpires, offer.expires_at));
          renderConsole();
        } catch (error) {
          if (attempt !== authGeneration) return;
          state.walletError =
            error?.message || 'Name generation failed.';
          if (retryNameRequest(error) && state.setupExpires > Math.floor(Date.now() / 1000)) {
            renderConsole();
            return;
          }
          await clearSession(state.walletError, true, false);
        }
      });

    document.querySelector('#lock-setup-name')
      ?.addEventListener('click', async () => {
        if (!state.setupToken) {
          await connectNodeSession(true);
          return;
        }
        const button = document.querySelector('#lock-setup-name');
        button.disabled = true;
        button.textContent = 'Check your wallet…';

        document.querySelector('#generate-setup-name').disabled = true;
        const attempt = authGeneration;
        const { walletProvider: provider, wallet, setupToken, nameOffer, candidate, setupExpires, nameOfferExpires, resumePaidSetup } = state;
        const controller = new AbortController();
        registrationAttempt = controller;
        try {
          {
            if (!await verifySetupWallet(attempt) || attempt !== authGeneration) return;
            if (!nameOffer || nameOffer !== state.nameOffer || state.nameOfferExpires * 1000 <= Date.now() ||
                state.setupExpires * 1000 <= Date.now()) {
              discardExpiredName();
              return;
            }
            // Resuming a paid setup must never open the payment flow, even
            // if a wallet RPC temporarily stops reporting the registration.
            const resumeOnly = state.resumePaidSetup || ['accepted', 'confirmed', 'finalized'].includes(state.registrationReceipt?.status);
            const alreadyAccepted = state.permanentRegistration
              ? () => checkAcceptedRegistration(setupToken, wallet, registrar) : undefined;
            if (resumeOnly && !(alreadyAccepted ? await alreadyAccepted() :
                await hasNetworkRegistration(provider, wallet, 'finalized'))) {
              throw Error('This gateway has not confirmed registration yet. Retry setup without paying again.');
            }
            const payment = resumeOnly ? null :
              await registerOnEra(provider, wallet, confirmRegistrationQuote, controller.signal, alreadyAccepted);
            if (attempt !== authGeneration) return;
            if (payment?.hash) {
              state.walletError = '';
              watchRegistrationReceipt(payment.hash);
              renderConsole();
              return;
            }
            rememberSignedTransaction(wallet);
          }
          const result = await registerTesterAccount({
            provider,
            wallet,
            setupToken,
            offerToken: nameOffer,
            offerDeadline: resumePaidSetup ? Math.min(setupExpires, nameOfferExpires) : undefined,
            networkName: candidate,
            signal: controller.signal,
          });

          if (attempt !== authGeneration) { await revokeSession(result.session.token); return; }
          if (resumePaidSetup && Date.now() >= setupExpires * 1000) {
            void revokeSession(result.session.token);
            await clearSession('Session expired. Sign in again.', true, false);
            return;
          }
          if (state.session && state.session !== result.session.token) resetAccountReads(state);
          state.session = result.session.token;
          state.sessionWallet = state.wallet;
          state.identity = result.identity;
          state.sessionExpires = result.session.expires;
          state.needsRegistration = false;
          state.showAccountSetup = false;
          state.resumePaidSetup = false;
          state.networkRegistered = true;
          state.showAccountReady = true;
          clearSavedRegistrationHash(wallet);
          stopRegistrationReceiptWatch();
          state.setupToken = null;
          state.nameOffer = null;
          state.nameOfferExpires = null;
          scheduleSessionExpiry(result.session.expires);
          scheduleWalletContextCheck(result.session.token);
          renderConsole();
        } catch (error) {
          if (attempt !== authGeneration) return;
          if ([4100, 4900, 4901].includes(Number(error?.code))) {
            await clearSession('Active wallet could not be verified. Sign in again.');
            return;
          }
          if (resumePaidSetup && Date.now() >= setupExpires * 1000) {
            await clearSession('Session expired. Sign in again.', true, false);
            return;
          }
          if (resumePaidSetup && error?.code === 'NAME_CONFIRMATION_UNKNOWN') {
            state.pendingNameCheck = true;
            state.nameOffer = null;
            state.nameOfferExpires = null;
            state.walletError = '';
            scheduleSessionExpiry(setupExpires);
            renderConsole();
            return;
          }
          if (resumePaidSetup && Date.now() >= nameOfferExpires * 1000) {
            discardExpiredName();
            return;
          }
          state.walletError =
            error?.code === 4001
              ? 'Wallet request cancelled. Your name is still available for this setup session.'
              : error?.message || 'Account setup failed.';
          renderConsole();
        } finally {
          if (registrationAttempt === controller) registrationAttempt = null;
        }
      });
    return;
  }
  document.querySelector('#app').innerHTML = `
    <div class="console-shell has-audio-grid">
      <canvas id="audio-grid-visualizer" class="audio-grid-visualizer" aria-hidden="true"></canvas>
      ${audioGridControl()}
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
          ${technicalSupportLink()}
        </div>
      </aside>

      <main class="console-main">
        <div class="top-strip">
          <span>${state.session ? 'Network session active' : 'Local wallet mode · network not authenticated'}</span>
          <span>Connected wallet ${escapeHTML(state.wallet)}</span>
          <strong>Do not use for sensitive communications yet</strong>
        </div>
        ${state.registrationReceipt ? `<section class="content-page">${registrationReceiptView()}</section>` : ''}
        ${!state.session && !['my-node', 'contacts'].includes(state.tab) ? `<section class="content-page"><article class="card"><h3>Messaging sign-in</h3><p role="status">${escapeHTML(state.walletError)}</p>${messagingAction()}${state.networkRegistered === false && !state.resumePaidSetup && !state.signInBeforeSetup ? `<p>${registrationFeeNotice}</p>${bridgeGuide}` : ''}</article></section>` : ''}
        ${view()}
      </main>
    </div>
  `;
  const notice = document.getElementById('aurora-notice-countdown');
  if (notice) stopNoticeClock = startNoticeClock(notice);
  mountAudioGrid('.console-shell');
  bind();
  if (LOCAL_OPERATOR_MODE && !localHealthAutoCheckStarted) {
    localHealthAutoCheckStarted = true;
    void refreshLocalNodeHealth();
  }
}

