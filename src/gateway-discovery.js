import { ed25519 } from '@noble/curves/ed25519';

const DOMAIN = 'NULLADIT:bootstrap:v1:';
const CACHE = 'nulladit:bootstrap:v1:';
const ASCII = /^[\x20-\x7e]+$/;

function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(
      key => JSON.stringify(key) + ':' + stable(value[key])
    ).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function canonicalCatalogPayload(payload) {
  return new TextEncoder().encode(DOMAIN + stable(payload));
}

function bytes64(value) {
  if (typeof value !== 'string') throw Error('Invalid bootstrap signature');
  const raw = Uint8Array.from(atob(value), character => character.charCodeAt(0));
  if (raw.length !== 64) throw Error('Invalid bootstrap signature');
  return raw;
}

function bytes32(value) {
  if (typeof value !== 'string') throw Error('Invalid bootstrap key');
  const raw = Uint8Array.from(atob(value), character => character.charCodeAt(0));
  if (raw.length !== 32) throw Error('Invalid bootstrap key');
  return raw;
}

function cleanOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== value ||
      url.username || url.password || url.search || url.hash) {
    throw Error('Invalid gateway origin');
  }
  return url.origin;
}

export function verifyCatalog(document, publicKey, now = Math.floor(Date.now() / 1000), options = {}) {
  if (!document || Object.keys(document).sort().join(',') !== 'payload,signature')
    throw Error('Invalid bootstrap catalog');
  const payload = document.payload;
  if (!payload || Object.keys(payload).sort().join(',') !==
      'expires_at,issued_at,peers,sequence,version' || payload.version !== 1)
    throw Error('Invalid bootstrap payload');
  if (![payload.sequence,payload.issued_at,payload.expires_at].every(Number.isSafeInteger) ||
      payload.sequence <= 0 || payload.issued_at > now || now >= payload.expires_at ||
      payload.expires_at - payload.issued_at > 86400)
    throw Error('Expired bootstrap catalog');
  if (!Array.isArray(payload.peers) || payload.peers.length < 1 || payload.peers.length > 64)
    throw Error('Invalid peer count');
  const encoded = canonicalCatalogPayload(payload);
  if (!ed25519.verify(bytes64(document.signature), encoded, bytes32(publicKey)))
    throw Error('Invalid bootstrap signature');
  const seen = new Set();
  return payload.peers.map(peer => {
    if (!peer || Object.keys(peer).sort().join(',') !==
        (options.directory && peer.directory ? 'directory,endpoint,identity' : 'endpoint,identity') ||
        !peer.identity?.payload?.node_id || !ASCII.test(peer.identity.payload.node_id))
      throw Error('Invalid peer entry');
    const endpoint = cleanOrigin(peer.endpoint);
    if (seen.has(peer.identity.payload.node_id)) throw Error('Duplicate peer');
    seen.add(peer.identity.payload.node_id);
    const entry = { endpoint, nodeId: peer.identity.payload.node_id };
    if (options.directory && peer.directory) {
      entry.directory = peer.directory;
      entry.expiresAt = payload.expires_at;
    }
    return entry;
  });
}

async function fetchJSON(url) {
  const response = await fetch(url, {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
    cache: 'no-store', signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw Error('Bootstrap unavailable');
  return response.json();
}

async function fromBootstrap(origin, options) {
  const keyName = CACHE + origin;
  let cached;
  try { cached = JSON.parse(localStorage.getItem(keyName) || 'null'); } catch {}
  try {
    const [keyResponse, catalog] = await Promise.all([
      fetchJSON(new URL('/bootstrap/v1/key', origin)),
      fetchJSON(new URL(options.directory ? '/bootstrap/v1/catalog?directory=1' : '/bootstrap/v1/catalog', origin)),
    ]);
    if (keyResponse?.algorithm !== 'Ed25519') throw Error('Invalid bootstrap key');
    if (cached?.publicKey && cached.publicKey !== keyResponse.public_key)
      throw Error('Bootstrap key changed');
    const peers = verifyCatalog(catalog, keyResponse.public_key, undefined, options);
    if (options.directory) return peers;
    localStorage.setItem(keyName, JSON.stringify({
      publicKey: keyResponse.public_key, catalog,
    }));
    return peers;
  } catch (error) {
    if (options.directory || !cached?.publicKey || !cached?.catalog) throw error;
    return verifyCatalog(cached.catalog, cached.publicKey);
  }
}

export async function discoverGateways(config, options = {}) {
  const origins = Array.isArray(config?.bootstrapOrigins)
    ? config.bootstrapOrigins : [config?.nodeUrl].filter(Boolean);
  const discovered = [];
  for (const raw of origins.slice(0, 4)) {
    try {
      const origin = cleanOrigin(raw);
      discovered.push(...await fromBootstrap(origin, options));
    } catch {
      // One unavailable bootstrap origin must not suppress another.
    }
  }
  const unique = new Map();
  for (const peer of discovered) unique.set(peer.endpoint, peer);
  return [...unique.values()];
}
