import { encodeBody } from './message-order.js';
import {
  exportPublicKeys,
  signPayload,
  encryptMessage,
  signMessage,
  decryptMessage,
  registrationDomain,
  contactDomain,
  inboxDomain
} from './crypto.js';

export const MAX_MESSAGE_CHARACTERS = 500;
export const MESSAGING_SECURITY_READY = false;
const MESSAGING_SECURITY_BLOCKED = 'Messaging is disabled until trusted sender authentication and forward-secrecy ratcheting are implemented and reviewed.';
function requireMessagingSecurity() {
  if (!MESSAGING_SECURITY_READY) throw new Error(MESSAGING_SECURITY_BLOCKED);
}


function messageCharacterCount(text) {
  return Array.from(text).length;
}

function nonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes]
    .map(x => x.toString(16).padStart(2, '0'))
    .join('');
}

function expires() {
  return Math.floor(Date.now() / 1000) + 120;
}

function endpoint(base, path) {
  const url = new URL(base);
  const local = url.hostname === 'localhost' ||
    url.hostname === '127.0.0.1';

  if (url.protocol !== 'https:' &&
      !(local && url.protocol === 'http:')) {
    throw new Error('HTTPS required for remote NULLADIT nodes');
  }

  if (url.username || url.password ||
      url.search || url.hash) {
    throw new Error('Invalid node URL');
  }

  url.pathname = path;
  return url.toString();
}

export class NulladitClient {
  constructor(baseURL, identity, keys, sessionToken = null, sessionWalletGuard = null) {
    this.baseURL = baseURL;
    this.identity = identity;
    this.keys = keys;
    this.sessionToken = sessionToken;
    this.sessionWalletGuard = sessionWalletGuard;
  }

  async post(path, data) {
    const walletBound = this.sessionToken && ['/contacts', '/submit', '/inbox'].includes(path);
    const verifyWallet = async () => {
      if (!walletBound || !this.sessionWalletGuard) return true;
      const valid = await this.sessionWalletGuard();
      if (!valid) throw new Error('Wallet changed or disconnected; session ended.');
      return true;
    };
    await verifyWallet();
    const response = await fetch(
      endpoint(this.baseURL, path),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.sessionToken && ['/contacts', '/submit', '/inbox'].includes(path) ? { ...data, session_token: this.sessionToken } : data),
        cache: 'no-store',
        credentials: 'include',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      }
    );

    await verifyWallet();
    if (!response.ok) {
      const error = new Error(`NULLADIT request rejected (${response.status})`);
      error.status = response.status;
      throw error;
    }

    const result = await response.json();
    await verifyWallet();
    return result;
  }

  async register(invitation) {
    const publicKeys = await exportPublicKeys(this.keys);
    const payload = {
      identity: this.identity,
      ...publicKeys,
      nonce: nonce(),
      expires: expires()
    };

    const signed = await signPayload(
      this.keys.signing.privateKey,
      registrationDomain,
      payload
    );

    return this.post('/register', { invitation, signed });
  }

  async setContact(contact, approve = true) {
    const payload = {
      account: this.identity,
      contact,
      action: approve ? 'approve' : 'withdraw',
      nonce: nonce(),
      expires: expires()
    };

    const signed = await signPayload(
      this.keys.signing.privateKey,
      contactDomain,
      payload
    );

    return this.post('/contacts', { signed });
  }

  async send(recipient, trustedEncryptionPublicKey, text, order) {
    requireMessagingSecurity();
    if (typeof text !== 'string' || !text.trim()) {
      throw new Error('Message required');
    }
    if (messageCharacterCount(text) > MAX_MESSAGE_CHARACTERS) {
      throw new Error('Messages are limited to ' + MAX_MESSAGE_CHARACTERS + ' characters');
    }
    if (!trustedEncryptionPublicKey) {
      throw new Error('Trusted recipient key required');
    }

    const envelope = await encryptMessage(
      trustedEncryptionPublicKey,
      order ? encodeBody(text, order) : text,
      this.identity,
      recipient
    );

    const signed = await signMessage(
      this.keys.signing.privateKey,
      envelope
    );

    return this.post('/submit', {
      sender: this.identity,
      signed
    });
  }

  async inbox() {
    requireMessagingSecurity();
    const request = async ordered => {
      const signed = await signPayload(this.keys.signing.privateKey, inboxDomain, {
        account: this.identity, nonce: nonce(), expires: expires()
      });
      return this.post('/inbox', ordered ? {signed, include_sequence:true} : {signed});
    };
    try { return await request(true); }
    catch (error) {
      if (error.status !== 403) throw error;
      // Older gateways reject the optional sequence field. Both requests
      // require the same wallet session and a fresh signed device proof.
      return request(false);
    }
  }

  async decrypt(envelope) {
    requireMessagingSecurity();
    if (envelope.recipient !== this.identity) {
      throw new Error('Incorrect message recipient');
    }

    return decryptMessage(
      this.keys.encryption.privateKey,
      envelope
    );
  }
}
