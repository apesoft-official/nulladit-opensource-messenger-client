import test from 'node:test';
import assert from 'node:assert/strict';
import { formatAmount, formatCadValue, readEthCadSpotQuote, readWalletBalances } from '../src/local-tools.js';

const wallet = '0x36D65A0c504FF318Be9eE6C04531D2ebc8217906';
const token = '0x332a8e2CeE5398D52616fCABd87966010C5A7a82';
const word = value => BigInt(value).toString(16).padStart(64, '0');
function abiString(value) {
  const bytes = new TextEncoder().encode(value);
  return '0x' + word(32) + word(bytes.length) + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').padEnd(64, '0');
}

test('formats exact ETH values without rounding', () => {
  assert.equal(formatAmount(6470000000000000n), '0.00647');
  assert.equal(formatAmount(0n), '0.0');
  assert.equal(formatAmount(12n, 0), '12');
});

test('shows a CAD ETH estimate and exact zero, without fabricating a NULL22 price', () => {
  assert.equal(formatCadValue(6470000000000000n, { amount: '2500.00' }), 'CA$16.18');
  assert.equal(formatCadValue(0n, null), 'CA$0.00');
  assert.equal(formatCadValue(1000000000000000000n, null), 'Unavailable');
});

test('accepts only a valid Coinbase ETH-CAD spot quote', async () => {
  let request;
  const quote = await readEthCadSpotQuote(async (url, options) => {
    request = { url, options };
    return { ok: true, json: async () => ({ data: { base: 'ETH', currency: 'CAD', amount: '2512.45' } }) };
  });
  assert.equal(request.url, 'https://api.coinbase.com/v2/prices/ETH-CAD/spot');
  assert.equal(request.options.credentials, 'omit');
  assert.equal(quote.amount, '2512.45');
  assert.equal(quote.source, 'Coinbase spot');
  await assert.rejects(readEthCadSpotQuote(async () => ({
    ok: true, json: async () => ({ data: { base: 'ETH', currency: 'USD', amount: '2500' } })
  })), /invalid ETH-CAD quote/);
});

test('reads ETH and verified NULL22 at the same chain snapshot', async () => {
  const calls = [];
  const provider = {
    async request({ method, params = [] }) {
      calls.push({ method, params });
      if (method === 'eth_chainId') return '0x144';
      if (method === 'eth_accounts') return [wallet];
      if (method === 'eth_blockNumber') return '0x1234';
      if (method === 'eth_getCode') return '0x60006000';
      if (method === 'eth_getBalance') return '0x16f4';
      if (method === 'eth_call' && params[0].data === '0x95d89b41') return abiString('NULL22');
      if (method === 'eth_call' && params[0].data === '0x313ce567') return '0x' + word(18);
      if (method === 'eth_call' && params[0].data.startsWith('0x70a08231')) return '0x' + word(1234567890000000000n);
      throw new Error('Unexpected RPC ' + method);
    }
  };
  const result = await readWalletBalances(provider, wallet);
  assert.equal(result.eth, '0.000000000000005876');
  assert.equal(result.token, '1.23456789');
  assert.equal(result.block, '4660');
  assert.equal(result.contract, token);
  const snapshotCalls = calls.filter(call => call.method === 'eth_getBalance' || call.method === 'eth_getCode' || call.method === 'eth_call');
  assert.ok(snapshotCalls.every(call => call.params.at(-1) === '0x1234'));

  for (const malformed of ['0x144invalid', '0x0144', '144', 324]) {
    for (const invalidAt of [1, 2]) {
      let chainReads = 0;
      const invalidChain = {
        async request(args) {
          if (args.method === 'eth_chainId' && ++chainReads === invalidAt) return malformed;
          return provider.request(args);
        },
      };
      await assert.rejects(readWalletBalances(invalidChain, wallet),
        invalidAt === 1 ? /ZKsync Era wallet required/ : /Wallet changed during balance lookup/);
    }
  }
});

test('rejects wrong network and mismatched token metadata', async () => {
  const wrongNetwork = { request: async ({ method }) => method === 'eth_chainId' ? '0x1' : [] };
  await assert.rejects(readWalletBalances(wrongNetwork, wallet), /ZKsync Era/);

  const wrongToken = {
    async request({ method, params = [] }) {
      if (method === 'eth_chainId') return '0x144';
      if (method === 'eth_accounts') return [wallet];
      if (method === 'eth_blockNumber') return '0x1234';
      if (method === 'eth_getCode') return '0x6000';
      if (method === 'eth_getBalance') return '0x0';
      if (method === 'eth_call' && params[0].data === '0x95d89b41') return abiString('NOT-NULL22');
      if (method === 'eth_call' && params[0].data === '0x313ce567') return '0x' + word(18);
      throw new Error('Unexpected RPC ' + method);
    }
  };
  await assert.rejects(readWalletBalances(wrongToken, wallet), /contract identity/);
});
