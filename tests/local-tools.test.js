import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWallet, formatAmount, whitelistView } from '../src/local-tools.js';
const a='0x'+'a'.repeat(40), b='0x'+'b'.repeat(40);
test('wallet validation and normalization',()=>{assert.equal(normalizeWallet(a.toUpperCase().replace('0X','0x')),a);assert.throws(()=>normalizeWallet('not a wallet'));});
test('exact balances preserve 18 decimals',()=>{assert.equal(formatAmount('0x0'),'0.0');assert.equal(formatAmount(1n),'0.000000000000000001');assert.equal(formatAmount(1234567890123456789n),'1.234567890123456789');});
test('whitelist never claims reciprocal approval',()=>{globalThis.localStorage={getItem:key=>key.endsWith(a)?JSON.stringify([b,b,a]):null};const html=whitelistView({wallet:a},String);assert.match(html,/reciprocal approval unknown/);assert.equal(html.split('data-remove-wallet=').length,2);assert.match(whitelistView({wallet:b},String),/No locally whitelisted wallets/);});

test('outbound message code point limits precede recipient-key and crypto operations', async () => {
  // Only synthetic strings; no wallet, keys, fetch, or gateway access.
  if (!globalThis.crypto) globalThis.crypto = (await import('node:crypto')).webcrypto;
  const { NulladitClient, MAX_MESSAGE_CHARACTERS } = await import('../src/api.js');
  assert.equal(MAX_MESSAGE_CHARACTERS, 500);
  const client = new NulladitClient('https://example.invalid', 'synthetic', {});
  client.post = async () => assert.fail('validation must precede transport');
  const cases = [
    ['a'.repeat(500), /Trusted recipient key required/],
    ['a'.repeat(501), /Messages are limited to 500 characters/],
    ['\u{1F600}'.repeat(500), /Trusted recipient key required/],
    ['\u{1F600}'.repeat(501), /Messages are limited to 500 characters/],
    ['e\u0301'.repeat(250), /Trusted recipient key required/],
    ['e\u0301'.repeat(251), /Messages are limited to 500 characters/],
    [' ', /Message required/],
    [5, /Message required/]
  ];
  for (const [message, expected] of cases) {
    await assert.rejects(client.send('synthetic-recipient', null, message), expected);
  }
});
