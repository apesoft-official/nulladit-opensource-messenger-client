import qrGenerator from 'qrcode-generator';
import { decryptMessage, encryptMessage, signPayload } from './crypto.js';

const DOMAIN = 'NULLADIT:contact-seal:browser:v1:';
const enc = new TextEncoder();
const expiryLimit = 24 * 60 * 60 * 1000;
const hex = (bytes) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const hexToken = /^[a-f0-9]{64}$/;
const rawKey = /^[A-Za-z0-9+/]{43}=$/;
const signature = /^[A-Za-z0-9+/]{86}==$/;
const bytes64 = (value) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const bytesHex = (value) => Uint8Array.from(value.match(/../g), byte => parseInt(byte, 16));

export function createContactSealCode(now = Date.now(), { admission = false } = {}) {
  return `cs1.${random()}.${random()}.${now + (admission ? 60 * 60 * 1000 : expiryLimit)}`;
}

export class ContactSealExpiredError extends Error {
  constructor() { super('Contact Seal session expired'); }
}

function readCode(value, now) {
  const [version, route, factor, expiry, ...extra] = String(value).split('.');
  if (extra.length || version !== 'cs1' || !hexToken.test(route) || !hexToken.test(factor) ||
      route === factor || !/^\d{13}$/.test(expiry) ||
      Number(expiry) > now + expiryLimit) throw Error('Invalid or expired private pairing code');
  if (Number(expiry) <= now) throw new ContactSealExpiredError();
  return { route, factor, expiry: Number(expiry) };
}

export function contactSealCodeExpiry(value) {
  return readCode(value, Date.now()).expiry;
}

export function contactSealInvitationQr(value) {
  readCode(value, Date.now());
  return makeQr(value);
}

export async function contactSealAdmissionScope(value) {
  const { route, expiry } = readCode(value, Date.now());
  const digest = await crypto.subtle.digest('SHA-256', bytesHex(route));
  return { routeDigest: hex(new Uint8Array(digest)), expiresAt: expiry };
}

function lane(route, stage, from) {
  return [route, stage, from];
}

function associatedAddress(route, stage, from) {
  return lane(route, stage, from).join('/');
}

async function hash(text) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text))));
}

async function deriveRoot(factor, seed, route) {
  const base = await crypto.subtle.importKey(
    'raw', bytesHex(factor + seed), 'HKDF', false, ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: bytesHex(route), info: enc.encode(DOMAIN + 'root') },
    base, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'],
  );
}

export class ContactSealRelay {
  constructor(origin, { siteOrigin, messageOrigin, request = fetch }) {
    const url = new URL(origin);
    if (url.protocol !== 'https:' || url.origin !== origin || url.origin === siteOrigin ||
        url.origin === messageOrigin) throw Error('A distinct HTTPS contact relay is required');
    this.origin = url.origin;
    this.request = request;
  }

  async call(action, route, slot, envelope = null) {
    const response = await this.request(`${this.origin}/v1/contact-seal/${action}`, {
      method: 'POST',
      body: JSON.stringify({ route, slot, ...(envelope === null ? {} : { envelope }) }),
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404 && action === 'read') return null;
    if (!response.ok) throw Error('Contact relay request failed');
    if (action === 'write') return true;
    const reply = await response.text();
    if (reply.length > 8192) throw Error('Unexpected contact relay response size');
    return JSON.parse(reply);
  }

  put(route, slot, envelope) { return this.call('write', route, slot, envelope); }
  get(route, slot) { return this.call('read', route, slot); }
}

export class ContactSealPairing {
  #code;
  #role;
  #keys;
  #peer;
  #relay;
  #now;
  #verifiedLocally = false;
  #verifiedPeer = false;
  #seed = null;
  #qrSent = false;
  #pendingRoot = null;
  #root = null;
  #completionBinding;
  #completionId = null;
  #expiresAt;
  #busy = false;
  #pendingWrites = new Map();

  constructor({ code, role, keys, peer, relay, now = Date.now, completionBinding = null }) {
    if (!['sender', 'recipient'].includes(role) || !rawKey.test(peer.signing) ||
        !rawKey.test(peer.encryption)) throw Error('Verified peer device keys are required');
    this.#code = readCode(code, now());
    if (completionBinding !== null &&
        (typeof completionBinding !== 'string' || !hexToken.test(completionBinding))) {
      throw Error('Invalid Contact Seal completion binding');
    }
    this.#completionBinding = completionBinding;
    this.#expiresAt = this.#code.expiry;
    this.#role = role;
    this.#keys = keys;
    this.#peer = { ...peer };
    this.#relay = relay;
    this.#now = now;
  }

  get phase() {
    if (this.#root) return 'complete';
    if (!this.#verifiedLocally) return 'verify';
    if (!this.#verifiedPeer) return 'awaiting-peer-verification';
    if (this.#pendingRoot) return 'awaiting-key-confirmation';
    return this.#qrSent ? 'awaiting-qr-receipt' : 'ready-for-qr';
  }

  get root() { return this.#root; }

  get confirmedPairingId() {
    return this.#root && this.#now() < this.#expiresAt ? this.#completionId : null;
  }

  #requireUnexpired() {
    if (this.#now() >= this.#expiresAt) throw new ContactSealExpiredError();
  }

  async #run(work) {
    if (this.#busy) throw Error('Contact Seal action in progress');
    if (!this.#code) throw Error('Contact Seal session expired');
    this.#requireUnexpired();
    this.#busy = true;
    try { return await work(); }
    finally { this.#busy = false; }
  }

  get #other() { return this.#role === 'sender' ? 'recipient' : 'sender'; }
  get #approval() {
    return this.#completionBinding === null ? 'approve' : 'approve/' + this.#completionBinding;
  }

  async #write(stage, value) {
    const { route, expiry } = this.#code;
    let sealed = this.#pendingWrites.get(stage);
    if (!sealed) {
      const data = [route, stage, this.#role, expiry, value];
      const item = await signPayload(this.#keys.signing.privateKey, DOMAIN, data);
      const from = associatedAddress(route, stage, this.#role);
      const to = associatedAddress(route, stage, this.#other);
      sealed = await encryptMessage(this.#peer.encryption, JSON.stringify(item), from, to);
      this.#pendingWrites.set(stage, sealed);
    }
    this.#requireUnexpired();
    await this.#relay.put(route, `${this.#role}-${stage}`, sealed);
    this.#requireUnexpired();
    this.#pendingWrites.delete(stage);
  }

  async #read(stage) {
    const { route, expiry } = this.#code;
    const sealed = await this.#relay.get(route, `${this.#other}-${stage}`);
    this.#requireUnexpired();
    if (sealed === null) return null;
    if (sealed.sender !== associatedAddress(route, stage, this.#other) ||
        sealed.recipient !== associatedAddress(route, stage, this.#role)) {
      throw Error('Contact Seal context mismatch');
    }
    const { payload, signature: proof } = JSON.parse(
      await decryptMessage(this.#keys.encryption.privateKey, sealed),
    );
    if (!Array.isArray(payload) || payload.length !== 5 || payload[0] !== route ||
        payload[1] !== stage || payload[2] !== this.#other || payload[3] !== expiry ||
        typeof payload[4] !== 'string' || !signature.test(proof)) throw Error('Invalid peer approval');
    const peer = await crypto.subtle.importKey('raw', bytes64(this.#peer.signing), 'Ed25519', false, ['verify']);
    if (!await crypto.subtle.verify('Ed25519', peer, bytes64(proof), enc.encode(DOMAIN + JSON.stringify(payload)))) {
      throw Error('Peer signature did not verify');
    }
    this.#requireUnexpired();
    return payload[4];
  }

  async verifyPeer() {
    return this.#run(async () => {
      if (this.#verifiedLocally) return;
      await this.#write('verified', this.#approval);
      this.#verifiedLocally = true;
    });
  }

  async checkPeer() {
    return this.#run(async () => {
      if (!this.#verifiedLocally) throw Error('Verify this peer first');
      this.#verifiedPeer = await this.#read('verified') === this.#approval;
      return this.#verifiedPeer;
    });
  }

  async exchangeQr() {
    return this.#run(async () => {
      if (!this.#verifiedLocally || !this.#verifiedPeer) throw Error('Both people must verify before QR exchange');
      if (this.#root) return null;
      if (this.#role === 'sender') {
        if (this.#qrSent) return null;
        this.#seed ??= random();
        await this.#write('qr', this.#seed);
        this.#qrSent = true;
        return makeQr(this.#seed);
      }
      if (this.#pendingRoot) return null;
      const seed = await this.#read('qr');
      if (seed === null) return null;
      if (!hexToken.test(seed)) throw Error('Invalid QR payload');
      const root = await deriveRoot(this.#code.factor, seed, this.#code.route);
      const receipt = await this.#confirmation(root, seed, 'receipt');
      await this.#write('receipt', receipt);
      this.#pendingRoot = root;
      this.#seed = seed;
      return makeQr(seed);
    });
  }

  async finishSender() {
    return this.#run(async () => {
      if (this.#role !== 'sender' || !this.#qrSent) throw Error('Send the QR first');
      const receipt = await this.#read('receipt');
      if (receipt === null) return false;
      const root = await deriveRoot(this.#code.factor, this.#seed, this.#code.route);
      if (!hexToken.test(receipt) || !await crypto.subtle.verify(
        'HMAC', root, bytesHex(receipt), await this.#confirmationInput(this.#seed, 'receipt')
      )) throw Error('Invalid QR key confirmation');
      if (this.#completionBinding !== null) this.#completionId ??= random();
      const proof = await this.#confirmation(root, this.#seed, 'confirmed', this.#completionId);
      await this.#write('confirmed', this.#completionId === null ? proof : this.#completionId + '/' + proof);
      this.#requireUnexpired();
      this.#root = root;
      this.#seed = null;
      this.#code = null;
      return true;
    });
  }

  async finishRecipient() {
    return this.#run(async () => {
      if (this.#role !== 'recipient' || !this.#pendingRoot) throw Error('Receive the QR first');
      const confirmation = await this.#read('confirmed');
      if (confirmation === null) return false;
      let proof = confirmation;
      let completionId = null;
      if (this.#completionBinding !== null) {
        const fields = confirmation.split('/');
        if (fields.length !== 2 || !hexToken.test(fields[0])) {
          throw Error('Invalid sender key confirmation');
        }
        [completionId, proof] = fields;
      }
      if (!hexToken.test(proof) || !await crypto.subtle.verify(
        'HMAC', this.#pendingRoot, bytesHex(proof),
        await this.#confirmationInput(this.#seed, 'confirmed', completionId)
      )) throw Error('Invalid sender key confirmation');
      this.#requireUnexpired();
      this.#completionId = completionId;
      this.#root = this.#pendingRoot;
      this.#pendingRoot = null;
      this.#seed = null;
      this.#code = null;
      return true;
    });
  }

  async #confirmation(key, seed, kind, completionId = null) {
    const input = await this.#confirmationInput(seed, kind, completionId);
    const proof = await crypto.subtle.sign('HMAC', key, input);
    return hex(new Uint8Array(proof));
  }

  async #confirmationInput(seed, kind, completionId = null) {
    const base = DOMAIN + kind + '/' + this.#code.route + '/' + await hash(seed);
    if (this.#completionBinding === null) return enc.encode(base);
    return enc.encode(base + '/' + this.#completionBinding + '/' + (completionId ?? ''));
  }
}

function makeQr(value) {
  const qr = qrGenerator(0, 'M');
  qr.addData(value);
  qr.make();
  return qr.createDataURL(4, 16);
}
