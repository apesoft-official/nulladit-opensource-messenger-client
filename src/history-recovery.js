// Client-side encrypted history recovery package.
//
// This module never persists a recovery secret or plaintext. A gateway may
// store only the returned opaque package after authenticating the account.

const FORMAT = 'nulladit.encrypted-history.v1';
const KDF_ITERATIONS = 600_000;
const MAX_MESSAGES = 5_000;
const MAX_PLAINTEXT_BYTES = 8 * 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function canonical(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    requireValue(Number.isSafeInteger(value), 'Unsafe recovery number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  requireValue(value && Object.getPrototypeOf(value) === Object.prototype,
    'Invalid recovery value');
  return `{${Object.keys(value).sort().map(
    key => `${JSON.stringify(key)}:${canonical(value[key])}`
  ).join(',')}}`;
}

function base64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function unbase64(value, expectedLength) {
  requireValue(typeof value === 'string' && value.length > 0,
    'Invalid recovery encoding');
  let bytes;
  try { bytes = Uint8Array.from(atob(value), character => character.charCodeAt(0)); }
  catch { throw new Error('Invalid recovery encoding'); }
  requireValue(base64(bytes) === value, 'Non-canonical recovery encoding');
  if (expectedLength !== undefined) {
    requireValue(bytes.length === expectedLength, 'Invalid recovery field length');
  }
  return bytes;
}

export function base64DecodedLength(value) {
  requireValue(typeof value === 'string' && value.length > 0 && value.length % 4 === 0 &&
    /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value),
  'Invalid recovery encoding');
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  return value.length / 4 * 3 - padding;
}

function validateAccount(account) {
  requireValue(typeof account === 'string' && /^[A-Za-z0-9_-]{3,32}$/.test(account),
    'Invalid recovery account');
}

function validateMessages(messages) {
  requireValue(Array.isArray(messages) && messages.length <= MAX_MESSAGES,
    'Invalid recovery history');
  for (const message of messages) {
    requireValue(message && Object.getPrototypeOf(message) === Object.prototype,
      'Invalid recovery message');
    requireValue(typeof message.peer === 'string' &&
      /^[A-Za-z0-9_-]{3,32}$/.test(message.peer), 'Invalid recovery peer');
    requireValue(typeof message.mine === 'boolean' && typeof message.text === 'string' &&
      Array.from(message.text).length <= 500, 'Invalid recovery message body');
    requireValue(message.sequence === null ||
      (Number.isSafeInteger(message.sequence) && message.sequence >= 0),
    'Invalid recovery sequence');
  }
}

function secretBytes(secret) {
  requireValue(typeof secret === 'string', 'Recovery secret required');
  const normalized = secret.normalize('NFKC');
  requireValue(Array.from(normalized).length >= 16 && normalized.length <= 512,
    'Recovery secret must be at least 16 characters');
  return encoder.encode(normalized);
}

async function recoveryKey(secret, salt) {
  const bytes = secretBytes(secret);
  try {
    const material = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false,
      ['deriveKey']);
    return crypto.subtle.deriveKey({
      name: 'PBKDF2', hash: 'SHA-256', salt, iterations: KDF_ITERATIONS
    }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  } finally {
    bytes.fill(0);
  }
}

function aad(account, revision) {
  return encoder.encode(canonical({ format: FORMAT, account, revision }));
}

export async function sealHistoryRecovery({
  account, revision, messages, recoverySecret
}) {
  validateAccount(account);
  requireValue(Number.isSafeInteger(revision) && revision >= 1,
    'Invalid recovery revision');
  validateMessages(messages);
  const plaintext = encoder.encode(canonical({
    format: FORMAT, account, revision, messages
  }));
  requireValue(plaintext.length <= MAX_PLAINTEXT_BYTES, 'Recovery history too large');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const key = await recoveryKey(recoverySecret, salt);
  try {
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt({
      name: 'AES-GCM', iv: nonce, additionalData: aad(account, revision), tagLength: 128
    }, key, plaintext));
    return Object.freeze({
      format: FORMAT,
      account,
      revision,
      kdf: `PBKDF2-SHA256-${KDF_ITERATIONS}`,
      salt: base64(salt),
      nonce: base64(nonce),
      ciphertext: base64(ciphertext)
    });
  } finally {
    plaintext.fill(0);
    salt.fill(0);
    nonce.fill(0);
  }
}

export async function openHistoryRecovery(packageValue, {
  account, recoverySecret, minimumRevision = 1
}) {
  validateAccount(account);
  requireValue(Number.isSafeInteger(minimumRevision) && minimumRevision >= 1,
    'Invalid minimum recovery revision');
  requireValue(packageValue && Object.getPrototypeOf(packageValue) === Object.prototype,
    'Invalid recovery package');
  const fields = Object.keys(packageValue).sort().join(',');
  requireValue(fields === 'account,ciphertext,format,kdf,nonce,revision,salt',
    'Malformed recovery package');
  requireValue(packageValue.format === FORMAT && packageValue.account === account &&
    packageValue.kdf === `PBKDF2-SHA256-${KDF_ITERATIONS}` &&
    Number.isSafeInteger(packageValue.revision) &&
    packageValue.revision >= minimumRevision,
  'Recovery package account, version, or revision rejected');
  const salt = unbase64(packageValue.salt, 16);
  const nonce = unbase64(packageValue.nonce, 12);
  requireValue(typeof packageValue.ciphertext === 'string' &&
    packageValue.ciphertext.length <= Math.ceil((MAX_PLAINTEXT_BYTES + 16) * 4 / 3),
  'Invalid recovery package size');
  const ciphertext = unbase64(packageValue.ciphertext);
  requireValue(ciphertext.length >= 16 && ciphertext.length <= MAX_PLAINTEXT_BYTES + 16,
    'Invalid recovery package size');
  const key = await recoveryKey(recoverySecret, salt);
  let plaintext;
  try {
    plaintext = new Uint8Array(await crypto.subtle.decrypt({
      name: 'AES-GCM', iv: nonce,
      additionalData: aad(account, packageValue.revision), tagLength: 128
    }, key, ciphertext));
    const payload = JSON.parse(decoder.decode(plaintext));
    requireValue(payload && Object.getPrototypeOf(payload) === Object.prototype &&
      Object.keys(payload).sort().join(',') === 'account,format,messages,revision' &&
      payload.format === FORMAT && payload.account === account &&
      payload.revision === packageValue.revision,
    'Recovery payload binding rejected');
    validateMessages(payload.messages);
    return payload.messages;
  } catch {
    throw new Error('Recovery secret incorrect or package integrity check failed');
  } finally {
    plaintext?.fill(0);
    salt.fill(0);
    nonce.fill(0);
    ciphertext.fill(0);
  }
}

export const historyRecoveryPolicy = Object.freeze({
  format: FORMAT,
  kdf: `PBKDF2-SHA256-${KDF_ITERATIONS}`,
  maximumMessages: MAX_MESSAGES,
  serverStoresCiphertextOnly: true,
  recoverySecretPersistenceAllowed: false
});
