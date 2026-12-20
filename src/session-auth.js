import {
  listIdentities,
  loadIdentity,
  getOrCreateIdentity
} from './key-storage.js';
import {
  exportPublicKeys,
  generateIdentity,
  registrationDomain,
  signPayload
} from './crypto.js';

const NODE_URL = (
  window.NULLADIT_CONFIG?.nodeUrl || 'https://node.nulladit.org'
).trim();

const CHAIN_ID = 324;
export const PHANTOM_SIGN_IN_CHAIN_ID = 1;
const ADDRESS = /^0x[a-fA-F0-9]{40}$/;
// Allow small differences between the device and gateway clocks at issuance.
const MAX_CHALLENGE_TTL = 300;
const ISSUANCE_CLOCK_TOLERANCE = 15;
const NONCE = /^[0-9a-f]{64}$/;

export async function ensureEra(provider, wallet) {
  if (!provider?.request) throw new Error('Wallet provider unavailable');
  const readChain = () => provider.request({method:'eth_chainId'});
  if (Number(await readChain()) !== CHAIN_ID) {
    const chainId = '0x144';
    const switchNetwork = () => provider.request({
      method: 'wallet_switchEthereumChain', params: [{ chainId }]
    });
    try {
      await switchNetwork();
    } catch (error) {
      const unknownChain = Number(error?.code) === 4902 ||
        /chainId\s+0x144\s+not supported/i.test(error?.message || '');
      if (Number(error?.code) === 4001 || !unknownChain) throw error;
      let stage = 'adding';
      try {
        await provider.request({ method: 'wallet_addEthereumChain', params: [{
          chainId, chainName: 'ZKsync Era Mainnet',
          nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
          rpcUrls: ['https://mainnet.era.zksync.io'],
          blockExplorerUrls: ['https://explorer.zksync.io']
        }] });
        stage = 'selecting';
        if (Number(await readChain()) !== CHAIN_ID) await switchNetwork();
      } catch (addError) {
        if (Number(addError?.code) === 4001) throw addError;
        const code = Number.isInteger(addError?.code) ? ' (wallet code ' + addError.code + ')' : '';
        throw new Error('Wallet stopped while ' + stage + ' ZKsync Era' + code +
          '. In Coinbase, open Assets → Settings → Networks. Select ZKsync Era, or tap + to add it: chain ID 324, currency ETH, RPC https://mainnet.era.zksync.io. Then return here and tap Connect.');
      }
    }
  }
  await assertWalletContext(provider, wallet);
}

async function assertWalletContext(provider, wallet, chainId = CHAIN_ID) {
  if (Number(await provider.request({method:'eth_chainId'})) !== chainId)
    throw new Error(chainId === PHANTOM_SIGN_IN_CHAIN_ID
      ? 'Select Ethereum Mainnet in Phantom and try again'
      : 'Switch to ZKsync Era Mainnet and retry');
  if (wallet) {
    const accounts = await provider.request({method:'eth_accounts'});
    if (accounts?.[0]?.toLowerCase() !== wallet.toLowerCase())
      throw new Error('Connected wallet changed');
  }
}

export function signOnEra(provider, wallet, message, expires, signal) {
  return signWalletMessage(provider, wallet, message, expires, CHAIN_ID, signal);
}

// A MetaMask prompt can finish before its read-only RPCs are available.
// Keep the signature in this call only. Never replay the prompt or the POST.
async function checkAfterSignature(provider, wallet, chainId, signal, paidName) {
  if (!paidName || provider.isMetaMask !== true) return assertWalletContext(provider, wallet, chainId);
  const checkSelection = () => {
    signal?.throwIfAborted();
    const selected = provider.selectedAddress;
    if (typeof selected === 'string' && selected.toLowerCase() !== wallet.toLowerCase())
      throw new Error('Connected wallet changed');
  };
  checkSelection();
  try {
    await assertWalletContext(provider, wallet, chainId);
  } catch (error) {
    if (![-32002, -32000].includes(Number(error?.code))) throw error;
    checkSelection();
    await new Promise(resolve => setTimeout(resolve, 200));
    checkSelection();
    await assertWalletContext(provider, wallet, chainId);
  }
  checkSelection();
}

async function signWalletMessage(provider, wallet, message, expires, chainId, signal, beforePrompt, paidName = false) {
  // Never change the signing context after the server issues the challenge.
  const phantom = chainId === PHANTOM_SIGN_IN_CHAIN_ID;
  const payload = phantom
    ? '0x' + Array.from(new TextEncoder().encode(message), byte => byte.toString(16).padStart(2, '0')).join('')
    : message;
  signal?.throwIfAborted();
  await assertWalletContext(provider, wallet, chainId);
  signal?.throwIfAborted();
  if (expires !== undefined && expires <= Math.floor(Date.now()/1000))
    throw new Error('Signing challenge expired; request a fresh challenge');
  beforePrompt?.();
  let signature;
  try {
    signature = await provider.request({method:'personal_sign',params:[payload,wallet]});
  } catch (error) {
    signal?.throwIfAborted();
    const codes = [error?.code, error?.data?.originalError?.code].map(Number);
    const unauthorized = codes.includes(4100) ||
      /requested account and\/or method has not been authorized/i.test(error?.message || '') ||
      /not authorized by the user/i.test(error?.data?.originalError?.message || '');
    if (!unauthorized) throw error;
    const assertRecoveryCurrent = () => {
      signal?.throwIfAborted();
      beforePrompt?.();
      if (expires !== undefined && expires <= Math.floor(Date.now()/1000))
        throw new Error('Signing challenge expired while restoring wallet authorization; request a fresh challenge');
    };
    assertRecoveryCurrent();
    await assertWalletContext(provider, wallet, chainId);
    assertRecoveryCurrent();
    if (!phantom && provider.isMetaMask === true) {
      await provider.request({
        method: 'wallet_requestPermissions',
        params: [{eth_accounts: {}}],
      });
      assertRecoveryCurrent();
      await assertWalletContext(provider, wallet, chainId);
    }
    assertRecoveryCurrent();
    const accounts = await provider.request({method:'eth_requestAccounts'});
    if (accounts?.[0]?.toLowerCase() !== wallet.toLowerCase()) {
      throw new Error('Connected wallet changed while restoring signature authorization');
    }
    await assertWalletContext(provider, wallet, chainId);
    assertRecoveryCurrent();
    signature = await provider.request({method:'personal_sign',params:[payload,wallet]});
  }
  signal?.throwIfAborted();
  await checkAfterSignature(provider, wallet, chainId, signal, paidName);
  signal?.throwIfAborted();
  if (expires !== undefined && expires <= Math.floor(Date.now()/1000))
    throw new Error('Signing challenge expired while awaiting wallet approval; request a fresh challenge');
  return signature;
}

export function nodeBase() {
  const url = new URL(NODE_URL || window.location.origin);

  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Protected HTTPS node required');
  }

  return url;
}

let challengeRetryAt = 0;

function challengeCooldown() {
  const seconds = Math.ceil((challengeRetryAt - Date.now()) / 1000);
  return Object.assign(new Error(`Too many sign-in requests (429). Try again in ${seconds} seconds`), {status: 429});
}

async function post(path, body) {
  const isAuthRequest = path.endsWith('/challenge') ||
    ['/wallet/login', '/setup/authenticate', '/setup/name'].includes(path);
  if (isAuthRequest && Date.now() < challengeRetryAt) throw challengeCooldown();
  const url = nodeBase();
  url.pathname = path;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    credentials: 'include',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  }).catch(error => {
    if (path === '/setup/name' && error?.name === 'TypeError') {
      throw Object.assign(new Error('Name service unreachable. Check your connection and try again.'), {code: 'NAME_SERVICE_UNREACHABLE'});
    }
    throw error;
  });

  if (isAuthRequest && response.status === 429) {
    const retry = response.headers?.get('Retry-After')?.trim();
    const delay = /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
    // An overlapping, late response must not shorten an active cooldown.
    challengeRetryAt = Math.max(challengeRetryAt, Date.now() + (Number.isFinite(delay) && delay > 0 ? delay : 60000));
    throw challengeCooldown();
  }
  if (!response.ok) {
    if (response.status === 503 && ['/wallet/login', '/setup/register', '/setup/name'].includes(path)) {
      const detail = await response.json().catch(() => null);
      if (detail?.error === 'REGISTRATION_CHECK_UNAVAILABLE') {
        throw Object.assign(new Error('The gateway cannot verify your ZKsync registration right now. Retry with the same wallet. Do not pay again.'), { status: 503 });
      }
    }
    const error = new Error(`NULLADIT authentication rejected at ${path} (${response.status})`);
    error.status = response.status;
    throw error;
  }

  return response.json();
}

function signingExpiry(expires) {
  return new Date(expires * 1000).toISOString();
}

function expectedMessage(identity, wallet, nonce, expires) {
  return [
    'NULLADIT — Wallet Access Request',
    'Action: Sign in to an existing NULLADIT messaging account',
    'Purpose: Unlock this browser session so you can use NULLADIT messaging with this existing account.',
    'What this approves: A temporary messaging login session for this account.',
    'What this does not do: It does not send a blockchain transaction, transfer funds, approve tokens, create an account, or decrypt messages by itself.',
    'Review: Approve only if you opened https://nulladit.org and started messaging sign-in.',
    'Origin: https://nulladit.org',
    `Account: ${identity}`,
    `Wallet: ${wallet}`,
    'Network: ZKsync Era Mainnet (Chain ID: 324)',
    `Nonce: ${nonce}`,
    `Expires (UTC): ${signingExpiry(expires)}`,
  ].join('\n');
}

function challengeMatches(message, expected) {
  if (typeof message !== 'string') return false;
  const normalize = value => value.replace(/^Wallet: (0x[0-9a-fA-F]{40})$/m, (_, address) => 'Wallet: ' + address.toLowerCase());
  return normalize(message) === normalize(expected);
}

function validateChallenge(challenge, identity, wallet) {
  const now = Math.floor(Date.now() / 1000);

  if (
    !challenge ||
    typeof challenge.nonce !== 'string' ||
    !NONCE.test(challenge.nonce) ||
    !Number.isInteger(challenge.expires) ||
    challenge.expires <= now ||
    challenge.expires > now + MAX_CHALLENGE_TTL + ISSUANCE_CLOCK_TOLERANCE ||
    !challengeMatches(challenge.message, expectedMessage(
      identity,
      wallet,
      challenge.nonce,
      challenge.expires
    ))
  ) {
    throw new Error('Invalid login challenge');
  }
}

function expectedSetupMessage(wallet, nonce, expires) {
  return [
    'NULLADIT — Wallet Access Request',
    'Action: Start NULLADIT account setup',
    'Purpose: Open a short-lived setup session so you can choose a messaging account name.',
    'What this approves: Temporary authorization to continue account setup for this wallet.',
    'What this does not do: This request alone does not create an account, lock a name, send a blockchain transaction, transfer funds, or approve tokens.',
    'Review: Approve only if you opened https://nulladit.org and chose Create account.',
    'Origin: https://nulladit.org',
    `Wallet: ${wallet}`,
    'Network: ZKsync Era Mainnet (Chain ID: 324)',
    `Nonce: ${nonce}`,
    `Expires (UTC): ${signingExpiry(expires)}`,
  ].join('\n');
}

// Keep diagnostics local and independent of any text returned by the gateway.
function setupError(code, detail) {
  return Object.assign(new Error('[' + code + '] ' + detail), {code});
}

async function authenticateSetupWallet(provider, wallet, setupCurrent) {
  const checkAttempt = () => {
    if (setupCurrent && !setupCurrent()) throw Error('Account setup cancelled');
    if (Date.now() < challengeRetryAt) throw challengeCooldown();
  };
  await ensureEra(provider, wallet);
  checkAttempt();
  const challenge = await post('/setup/challenge', {
    wallet,
    chain_id: CHAIN_ID,
  }).catch(error => {
    if (error?.name === 'SyntaxError')
      throw setupError('SETUP-RESPONSE', 'The gateway returned an unreadable setup request. Retry account setup');
    throw error;
  });
  checkAttempt();
  if (typeof challenge?.nonce !== 'string' || !NONCE.test(challenge.nonce) ||
      !Number.isSafeInteger(challenge.expires) || Math.abs(challenge.expires) > 8640000000000 ||
      typeof challenge.message !== 'string') {
    throw setupError('SETUP-RESPONSE', 'The gateway returned an invalid setup request. Retry account setup');
  }
  if (!challengeMatches(challenge.message, expectedSetupMessage(wallet, challenge.nonce, challenge.expires))) {
    throw setupError('SETUP-MISMATCH', 'The gateway signing request does not match this wallet or client. Check the selected wallet and reload if this repeats');
  }

  // Wait briefly for a near-boundary request to enter the original validity
  // window. Never extend its expiry or use the gateway to set the local clock.
  const earliest = challenge.expires - MAX_CHALLENGE_TTL - ISSUANCE_CLOCK_TOLERANCE;
  const waitMs = earliest * 1000 - Date.now();
  if (waitMs > 0 && waitMs <= 5000) {
    await new Promise(resolve => setTimeout(resolve, waitMs));
  }
  const checkSetup = () => {
    checkAttempt();
    const now = Math.floor(Date.now() / 1000);
    if (now < earliest)
      throw setupError('SETUP-CLOCK', 'The setup expiry is too far ahead. Enable automatic date and time, then retry account setup');
    if (now >= challenge.expires)
      throw setupError('SETUP-EXPIRED', 'The setup request expired. Retry account setup for a fresh request. If this repeats, check automatic date and time');
  };
  checkSetup();
  const signature = await signWalletMessage(provider, wallet, challenge.message, challenge.expires, CHAIN_ID, undefined, checkSetup);
  checkSetup();

  const result = await post('/setup/authenticate', {
    wallet,
    chain_id: CHAIN_ID,
    nonce: challenge.nonce,
    signature,
  });

  if (
    typeof result?.token !== 'string' ||
    !NONCE.test(result.token) ||
    typeof result?.wallet !== 'string' ||
    !ADDRESS.test(result.wallet) ||
    result.wallet.toLowerCase() !== wallet.toLowerCase() ||
    typeof result.messaging_registrar !== 'string' ||
    !ADDRESS.test(result.messaging_registrar) ||
    (!Number.isInteger(result?.expires) || result.expires <= Math.floor(Date.now() / 1000))
  ) {
    if (typeof result?.token === 'string' && NONCE.test(result.token)) {
      await revokeSetupSession(result.token);
    }
    throw new Error('Invalid account-setup session');
  }

  try {
    // MetaMask can still be closing its approval window. Repeat only
    // read-only checks, never the signature or the setup request.
    try {
      await assertWalletContext(provider, wallet);
    } catch (error) {
      if (provider.isMetaMask !== true || ![-32002, -32000].includes(Number(error?.code))) throw error;
      await new Promise(resolve => setTimeout(resolve, 200));
      checkAttempt();
      if (result.expires <= Math.floor(Date.now() / 1000)) throw error;
      await assertWalletContext(provider, wallet);
    }
    if (result.expires <= Math.floor(Date.now() / 1000))
      throw new Error('Account-setup session expired while finalizing authentication');
  } catch (error) {
    await revokeSetupSession(result.token);
    throw error;
  }

  return {
    needsRegistration: true,
    messagingRegistrar: result.messaging_registrar,
    setupToken: result.token,
    setupExpires: result.expires,
  };
}

export async function generateNameOffer(setupToken) {
  if (typeof setupToken !== 'string' || !NONCE.test(setupToken)) {
    throw new Error('Invalid setup token');
  }
  const result = await post('/setup/name', {
    token: setupToken,
  });

  if (
    typeof result?.offer_token !== 'string' ||
    !NONCE.test(result.offer_token) ||
    typeof result?.network_name !== 'string' ||
    !/^[A-Za-z0-9 -]{3,32}$/.test(result.network_name) ||
    !Number.isSafeInteger(result?.expires_at) ||
    result.expires_at <= 0 ||
    result.locked !== false
  ) {
    throw new Error('Invalid network-name offer');
  }
  // Only a well-formed offer can have a retryable deadline failure.
  if (result.expires_at <= Math.floor(Date.now() / 1000)) {
    throw Object.assign(new Error('The new name offer expired before it arrived'), {code: 'NAME_OFFER_EXPIRED'});
  }

  return result;
}

// The wallet is derived from the authenticated setup session by the gateway.
// This request does not consume the selected name or authorize a transaction.
export async function checkAcceptedRegistration(setupToken, wallet, registrar) {
  if (typeof setupToken !== 'string' || !NONCE.test(setupToken) ||
      typeof wallet !== 'string' || !ADDRESS.test(wallet) ||
      typeof registrar !== 'string' || !ADDRESS.test(registrar)) {
    throw Error('Reconnect the original wallet to verify registration.');
  }
  const result = await post('/setup/name', { token: setupToken, registration_only: true });
  if (result?.messaging_registration !== 'era-permanent-v1' ||
      typeof result.accepted !== 'boolean' ||
      typeof result.wallet !== 'string' || result.wallet.toLowerCase() !== wallet.toLowerCase() ||
      typeof result.registrar !== 'string' || result.registrar.toLowerCase() !== registrar.toLowerCase()) {
    throw Error('Registration check did not match this wallet and contract. Do not pay again.');
  }
  return result.accepted;
}

function randomNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes]
    .map(value => value.toString(16).padStart(2, '0'))
    .join('');
}

function identityForName(networkName) {
  const identity = networkName.toLowerCase().replaceAll(' ', '-');
  if (!/^[a-z0-9-]{3,32}$/.test(identity)) {
    throw new Error('Invalid generated identity');
  }
  return identity;
}

function permanentNameMessage(
  wallet, identity, networkName, offerToken
) {
  return [
    'NULLADIT — Permanent Account Name Request',
    'Action: Permanently reserve the displayed NULLADIT name',
    'Purpose: Attach this permanent public network name to your NULLADIT account.',
    'What this approves: The exact account and name shown below become permanently bound to this wallet.',
    'What this does not do: It does not send a blockchain transaction, transfer funds, approve tokens, or reveal message contents.',
    'Review: This name cannot be changed, transferred, or reused. Approve only if you chose this name on https://nulladit.org.',
    'Origin: https://nulladit.org',
    `Wallet: ${wallet.toLowerCase()}`,
    `Account: ${identity}`,
    `Name: ${networkName}`,
    'Network: ZKsync Era Mainnet (Chain ID: 324)',
    `Offer token (one-time request ID; not a payment): ${offerToken}`,
  ].join('\n');
}

// A successful IndexedDB write can still leave an unreadable CryptoKey.
// Check a separate transaction before requesting a permanent name signature.
// Never replace a listed identity if this browser cannot load its keys.
async function confirmedPaidIdentity(identity, wallet, signal) {
  const unavailable = () => new Error(
    'Could not confirm this browser saved your device keys. Keep your browser data and registration receipt. ' +
    'Check browser storage and try again with the same wallet. Do not pay again.'
  );
  const create = async () => {
    if ((await listIdentities()).includes(identity)) throw unavailable();
    signal?.throwIfAborted();
    return generateIdentity();
  };
  const selected = await getOrCreateIdentity(identity, create, wallet, signal);
  signal?.throwIfAborted();
  try {
    const stored = await loadIdentity(identity);
    if (stored?.identity !== identity || stored.wallet !== selected.wallet ||
        !stored.keys?.signing?.privateKey || !stored.keys?.encryption?.privateKey) {
      throw unavailable();
    }
    const first = await exportPublicKeys(selected.keys);
    const second = await exportPublicKeys(stored.keys);
    if (first.device_public !== second.device_public || first.encryption_public !== second.encryption_public) {
      throw unavailable();
    }
    return stored;
  } catch {
    signal?.throwIfAborted();
    throw unavailable();
  }
}

export async function registerTesterAccount({
  provider,
  wallet,
  setupToken,
  offerToken,
  offerDeadline,
  networkName,
  signal,
}) {
  if (!provider?.request || !ADDRESS.test(wallet || '')) {
    throw new Error('Connected wallet required');
  }
  if (!NONCE.test(setupToken || '') ||
      !NONCE.test(offerToken || '')) {
    throw new Error('Valid setup and name offer required');
  }

  signal?.throwIfAborted();
  await assertWalletContext(provider, wallet);
  signal?.throwIfAborted();
  const identity = identityForName(networkName);
  const record = offerDeadline !== undefined
    ? await confirmedPaidIdentity(identity, wallet, signal)
    : await getOrCreateIdentity(identity, generateIdentity, wallet, signal);
  signal?.throwIfAborted();

  if (!record?.keys?.signing?.privateKey) {
    throw new Error('Local device keys unavailable');
  }

  const lockMessage = permanentNameMessage(
    wallet, identity, networkName, offerToken
  );
  const paidName = offerDeadline !== undefined;
  // Do not open a new wallet prompt or submit a name while offline. A
  // prompt already open may finish once online, subject to all normal checks.
  const requireNetwork = () => {
    if (paidName && globalThis.navigator?.onLine === false) {
      throw new Error('Name not submitted. Reconnect and choose Use account again.');
    }
  };
  const walletSignature = await signWalletMessage(
    provider, wallet, lockMessage, offerDeadline, CHAIN_ID, signal, requireNetwork, paidName
  );

  const publicKeys = await exportPublicKeys(record.keys);
  const payload = {
    identity,
    ...publicKeys,
    nonce: randomNonce(),
    expires: Math.floor(Date.now() / 1000) + 120,
  };
  const signedRegistration = await signPayload(
    record.keys.signing.privateKey,
    registrationDomain,
    payload
  );

  await checkAfterSignature(provider, wallet, CHAIN_ID, signal, paidName);
  signal?.throwIfAborted();
  // Never send an expired paid offer, even if the tab's timer was suspended.
  if (offerDeadline !== undefined && Date.now() >= offerDeadline * 1000) {
    throw new Error('Name offer expired before submission.');
  }
  requireNetwork();
  const result = await post('/setup/register', {
    setup_token: setupToken,
    offer_token: offerToken,
    network_name: networkName,
    wallet_signature: walletSignature,
    signed_registration: signedRegistration,
  }).catch(error => {
    // Only the registration POST can leave a signed reservation unconfirmed.
    // No signature, token or request body is retained for another submission.
    if (offerDeadline !== undefined && (!error?.status || [408, 500, 502, 504].includes(error.status))) {
      throw Object.assign(new Error('Name confirmation unavailable.'), {code: 'NAME_CONFIRMATION_UNKNOWN'});
    }
    throw error;
  });

  if (
    result?.registered !== true ||
    result.identity !== identity ||
    result.network_name !== networkName ||
    !ADDRESS.test(result.wallet || '') || result.wallet.toLowerCase() !== wallet.toLowerCase() ||
    (result.fee_waived !== true && !(result.fee_waived === false && result.registration_verified === true)) ||
    !NONCE.test(result?.session?.token || '') ||
    (!Number.isInteger(result?.session?.expires) || result.session.expires <= Math.floor(Date.now()/1000))
  ) {
    throw new Error('Account registration was not confirmed');
  }

  return result;
}

async function validatedSavedIdentities() {
  const identities = await listIdentities();
  if (!Array.isArray(identities)) throw new Error('Local identity storage unavailable');
  for (const identity of identities) {
    if (typeof identity !== 'string' || !/^[A-Za-z0-9_-]{3,32}$/.test(identity)) {
      throw new Error('Local identity storage unavailable');
    }
  }
  return identities;
}

// Some existing messaging accounts predate the on-chain registrar.
export async function hasGatewayAccount(wallet, {includeWalletOnly = true} = {}) {
  const identities = await validatedSavedIdentities();
  const candidates = includeWalletOnly ? [...identities, null] : identities;
  for (const identity of candidates) {
    try {
      const challenge = await post('/wallet/login/challenge', {
        wallet, ...(identity ? {identity} : {})
      });
      validateChallenge(challenge, identity || 'Existing account linked to this wallet', wallet);
      return true;
    } catch (error) {
      if (error.status !== 403) throw error;
    }
  }
  return false;
}

export async function authenticateWallet(provider, wallet, { createAccount = false, phantom = false, setupCurrent, recoverName } = {}) {
  if (!provider?.request) {
    throw new Error('Wallet provider unavailable');
  }
  if (!ADDRESS.test(wallet || '')) {
    throw new Error('Invalid wallet address');
  }

  if (phantom && createAccount) throw new Error('Use a ZKsync Era wallet to register or finish account setup');
  const signingChain = phantom ? PHANTOM_SIGN_IN_CHAIN_ID : CHAIN_ID;
  // EIP-191 proves control of the EVM address. The gateway still validates
  // the existing account and the unchanged ZKsync Era account challenge.
  if (phantom) await assertWalletContext(provider, wallet, signingChain);
  else await ensureEra(provider, wallet);

  const savedIdentities = await validatedSavedIdentities();
  // Local storage can yield while the user switches accounts or networks.
  // Reject stale context before sending any account lookup or setup request.
  await assertWalletContext(provider, wallet, signingChain);
  // A lost reservation response can be confirmed only by an ordinary
  // login for the exact local identity, never by a wallet-only fallback.
  const recovering = recoverName !== undefined;
  const identities = recovering ? [identityForName(recoverName)] : savedIdentities;
  if (recovering && (createAccount || phantom || !savedIdentities.includes(identities[0]))) {
    throw Error('Cannot verify the saved name in this browser.');
  }

  // On a fresh browser, the gateway locates an existing account from the
  // connected wallet. The user never has to type a public account name.
  let byWallet = !createAccount && identities.length === 0;
  let selected = null;
  let challenge = null;

  // Phantom always uses the address-only challenge. The gateway can match
  // the account after the wallet signs, even when this browser has saved keys.
  const candidates = phantom ? [null] : (createAccount || recovering) ? identities : [...identities, null];
  for (const candidate of candidates) {
    byWallet = candidate === null;
    const identity = candidate || 'Existing account linked to this wallet';
    try {
      const result = await post('/wallet/login/challenge', {
        ...(byWallet ? {} : {identity}),
        wallet,
      });
      selected = identity;
      challenge = result;
      break;
    } catch (error) {
      // Do not interpret network, throttling or server failures as a missing account.
      if (phantom || error.status !== 403) throw error;
      // A rejected challenge must not continue under a different wallet or network.
      await assertWalletContext(provider, wallet, signingChain);
    }
  }

  // A successful HTTP response for an identity is not evidence of absence,
  // even if its challenge body is malformed. Never route that case to setup.
  if (!selected) {
    if (createAccount) return authenticateSetupWallet(provider, wallet, setupCurrent);
    // A failed login is not consent to restore or register an account.
    if (byWallet) {
      throw Object.assign(new Error('This wallet was not matched to a messaging account.'), {code: 'ACCOUNT_NOT_SET_UP'});
    }
    if (!identities.length) {
      throw new Error('No messaging account was found for this wallet. Choose Create account only if you want to register a new account.');
    }
    throw new Error('The gateway rejected the saved messaging identities for this wallet. Check the connected wallet and try again. No signing challenge was issued.');
  }

  if (createAccount) throw new Error('This wallet already has a local messaging identity. Use messaging sign-in instead.');
  validateChallenge(challenge, selected, wallet);
  let walletOnly = byWallet || !savedIdentities.includes(selected);
  const record = walletOnly ? null : await loadIdentity(selected);
  if (!walletOnly && (!record?.keys?.signing?.privateKey || !record?.keys?.encryption?.privateKey)) {
    throw new Error('Existing device keys unavailable. Use the original browser profile; account setup cannot recover encrypted history.');
  }

  const signature = await signWalletMessage(provider, wallet, challenge.message, challenge.expires, signingChain, undefined, () => {
    if (recovering && !setupCurrent?.()) throw Error('Name verification cancelled');
    if (Date.now() < challengeRetryAt) throw challengeCooldown();
  });
  if (recovering && !setupCurrent?.()) throw Error('Name verification cancelled');

  const session = await post('/wallet/login', {
    ...(byWallet ? {} : {identity: selected}),
    wallet,
    nonce: challenge.nonce,
    signature,
  }).catch(error => {
    if (byWallet && error.status === 403) error.walletOnlyLoginRejected = true;
    throw error;
  });

  if (
    typeof session?.token !== 'string' ||
    !NONCE.test(session.token) ||
    (byWallet ? typeof session.identity !== 'string' || !/^[A-Za-z0-9_-]{3,32}$/.test(session.identity) : session.identity !== selected) ||
    (!Number.isInteger(session.expires) || session.expires <= Math.floor(Date.now() / 1000))
  ) {
    if (typeof session?.token === 'string' && NONCE.test(session.token)) {
      await revokeSession(session.token);
    }
    throw new Error('Invalid session response');
  }

  try {
    await assertWalletContext(provider, wallet, signingChain);
    if (byWallet && savedIdentities.includes(session.identity)) {
      try {
        const local = await loadIdentity(session.identity);
        walletOnly = !(local?.keys?.signing?.privateKey && local?.keys?.encryption?.privateKey);
      } catch { walletOnly = true; }
      await assertWalletContext(provider, wallet, signingChain);
    }
    if (session.expires <= Math.floor(Date.now() / 1000)) {
      throw new Error('Messaging session expired while finalizing authentication');
    }
  } catch (error) { await revokeSession(session.token); throw error; }

  return {
    needsRegistration: false,
    walletOnly,
    token: session.token,
    identity: session.identity,
    expires: session.expires,
  };
}

export async function revokeSession(token) {
  if (!NONCE.test(token || '')) return false;

  try {
    const result = await post('/wallet/logout', { token });
    return result.revoked === true;
  } catch {
    return false;
  }
}

export async function revokeSetupSession(token) {
  if (!NONCE.test(token || '')) return false;
  try { return (await post('/setup/logout', { token })).revoked === true; }
  catch { return false; }
}
