// Public staging reference only. Never use it as a destination for chat data.
const release = 'e379cd034104f9d9f40fbf09290d02e2cf4ca866';
const receipt = '656bd7de39883cb747ed1c174d783acb4a5995ced1517f803c120f6bc216b8ac';
const gateway = 'https://staging-node.nulladit.org';
export const preflightURL = 'https://staging.nulladit.org/mobile-staging/?gateway=' + gateway + '&release=' + release;

export const preflightLink = '<a target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" href="' +
  preflightURL.replace('&', '&amp;') + '">Test this browser on staging ↗</a>';

export async function describeRatchet(config) {
  const profile = config?.crypto_profile;
  if (config?.service !== 'NULLADIT' || config.suite !== 'nulladit-ratchet-multidevice-v3' ||
      !/^[a-f0-9]{40}$/.test(config.release) ||
      profile?.id !== 'nulladit-signal-hybrid-v3-kyber1024-spqr-mlkem768' ||
      profile.handshake_classical !== 'X25519' ||
      profile.handshake_post_quantum !== 'Kyber1024-round3-pre-FIPS-203' ||
      profile.continuous_classical !== 'X25519-Double-Ratchet' ||
      profile.continuous_post_quantum !== 'SPQR-v1-ML-KEM-768' ||
      typeof config.receipt_public !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(config.receipt_public)) {
    return 'Unrecognized ratchet profile.';
  }
  const raw = atob(config.receipt_public);
  if (btoa(raw) !== config.receipt_public) return 'Invalid receipt key.';
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const fingerprint = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
  if (config.production === false && profile.production_approved === false) {
    return config.release === release && fingerprint === receipt
      ? 'Staging profile and receipt key match. Testing only.'
      : 'Staging release or receipt key differs from the expected value.';
  }
  return config.production === true && profile.production_approved === true
    ? 'Node advertises SPQR. This client has no verified production integration.'
    : 'No verified production ratchet profile.';
}

export async function checkRatchet(node) {
  try {
    const base = new URL(node);
    if (base.protocol !== 'https:' || base.username || base.password) throw Error();
    const response = await fetch(new URL('/ratchet/v3/config', base), {
      cache: 'no-store', redirect: 'error', credentials: 'omit',
      referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404) return 'This node does not offer a v3 ratchet configuration.';
    if (response.status !== 200) throw Error();
    return await describeRatchet(await response.json());
  } catch {
    return 'Could not verify the node’s ratchet configuration. Try again.';
  }
}
