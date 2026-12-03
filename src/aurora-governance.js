const ERA_RPC = 'https://mainnet.era.zksync.io';
export const covenantAddress = '0x738Ebf0d99D2a0c92d7A667b825ae8aa771E9e4e';
const electionAddress = '0x88d086c32e44044fbab3db2a4935adf6d2500881';

// Frozen release reviewed for Frankfurt staging. Bind discovery to this exact
// proposed Covenant record, so elections for other releases never unlock it.
const release = {
  version: 1n,
  source: '86c2c5b4afb7639d17496a785e7f7f3617664bfb87cd6cc9aa699a0ffd6a5719',
  artifact: '2711aa260573155c508cf3f103d6ee81d8002a26f34e010249b7598d2926a6f1',
  manifest: '9177c993c8cc8823c6c57b05d6140150c09a4a2e79d52c4d27cb52ff4b964b97',
  action: 'd33ddf58c0df94fdb2523ec5fd03260147b84026b0c92f71596a92b97442e4ab',
};
const day = 86_400;
const zero = '0'.repeat(64);

function words(raw, count) {
  if (typeof raw !== 'string' || raw.length !== 2 + 64 * count || !/^0x[0-9a-f]+$/i.test(raw)) {
    throw Error('Invalid governance contract response');
  }
  return raw.slice(2).toLowerCase().match(/.{64}/g);
}

function quantity(value) {
  if (typeof value !== 'string' || !/^0x[0-9a-f]+$/i.test(value)) throw Error('Invalid chain quantity');
  return BigInt(value);
}

function timestamp(value) {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0 || result > 8_640_000_000_000) {
    throw Error('Invalid chain timestamp');
  }
  return result;
}

function word(value) {
  return value.toString(16).padStart(64, '0');
}

async function requestEra(method, params, signal) {
  const response = await fetch(ERA_RPC, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit',
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
  });
  if (!response.ok) throw Error('ZKsync Era RPC unavailable');
  const payload = await response.json();
  if (payload.jsonrpc !== '2.0' || payload.id !== 1 || payload.error || !('result' in payload)) {
    throw Error('Invalid ZKsync Era RPC response');
  }
  return payload.result;
}

export async function readAuroraGovernance(signal, rpc = requestEra) {
  const request = (method, params) => rpc(method, params, signal);
  const [chain, head] = await Promise.all([
    request('eth_chainId', []),
    request('eth_getBlockByNumber', ['latest', false]),
  ]);
  if (quantity(chain) !== 324n) throw Error('Unexpected chain');
  const block = quantity(head?.number);
  const chainTime = timestamp(quantity(head?.timestamp));
  const call = (to, data, at = head.number) => request('eth_call', [{ to, data }, at]);
  const [linkedElection, action, count] = await Promise.all([
    call(covenantAddress, '0x4b1d3ede'),
    call(covenantAddress, '0x118caf9b' + word(release.version) + release.source + release.artifact + release.manifest),
    call(electionAddress, '0x997d2830'),
  ]);
  if (words(linkedElection, 1)[0] !== electionAddress.slice(2).padStart(64, '0')
      || words(action, 1)[0] !== release.action) throw Error('Unexpected release registry binding');
  const total = BigInt('0x' + words(count, 1)[0]);
  const latest = { chainTime, block: block.toString() };
  let election;
  // Walk backwards in short batches from the most recent election. Restrict
  // reads to the pinned registry's election contract and its exact action.
  for (let high = total; high > 0n && !election; high -= 8n) {
    const ids = Array.from({ length: Number(high < 8n ? high : 8n) }, (_, offset) => high - BigInt(offset));
    const rows = await Promise.all(ids.map(async id => ({
      id, data: words(await call(electionAddress, '0xa005ec7a' + word(id)), 15),
    })));
    election = rows.find(row => row.data[0] === release.action);
  }
  if (!election) return { ...latest, phase: 'unopened' };

  const [period, delay] = await Promise.all([
    call(electionAddress, '0xb1610d7e'),
    call(electionAddress, '0x37f135d7'),
  ]);
  if (BigInt('0x' + words(period, 1)[0]) !== BigInt(30 * day)
      || BigInt('0x' + words(delay, 1)[0]) !== BigInt(7 * day)) throw Error('Unexpected election periods');

  const closes = timestamp(BigInt('0x' + election.data[4]));
  const opened = closes - 30 * day;
  if (opened <= 0 || opened > chainTime) throw Error('Invalid election timestamps');
  const state = { ...latest, election: election.id.toString(), opened, closes };
  if (chainTime < closes) return { ...state, phase: 'voting' };

  const result = words(await call(electionAddress, '0x3c594059' + word(election.id)), 3);
  if (result[2] !== release.action || (result[0] !== zero && result[0] !== word(1n))) {
    throw Error('Unexpected result for the election');
  }
  if (result[0] === zero) return { ...state, phase: 'not-approved' };
  const executable = timestamp(BigInt('0x' + result[1]));
  if (executable !== closes + 7 * day) throw Error('Unexpected execution time');
  if (chainTime < executable) return { ...state, executable, phase: 'waiting' };

  const tag = 'finalized';
  const [record, approved] = await Promise.all([
    call(covenantAddress, '0x4704bfa5' + word(release.version), tag),
    call(covenantAddress, '0xf34018c5' + word(release.version)),
  ]);
  const [source, artifact, manifest, recorded, revoked] = words(record, 5);
  const recordedAt = timestamp(BigInt('0x' + recorded));
  const exact = source === release.source && artifact === release.artifact && manifest === release.manifest
    && recordedAt >= executable && recordedAt <= chainTime && revoked === zero
    && words(approved, 1)[0] === word(1n);
  return { ...state, executable, phase: exact ? 'recorded' : 'awaiting-record', ...(exact ? { recordedAt } : {}) };
}
