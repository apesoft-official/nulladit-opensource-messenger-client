// Public staging reference only. Never use it as a destination for chat data.
const release = 'e379cd034104f9d9f40fbf09290d02e2cf4ca866';
const receipt = '656bd7de39883cb747ed1c174d783acb4a5995ced1517f803c120f6bc216b8ac';
const gateway = 'https://staging-node.nulladit.org';
export const preflightURL = 'https://staging.nulladit.org/mobile-staging/?gateway=' + gateway + '&release=' + release;

export const preflightLink = '<a target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" href="' +
  preflightURL.replace('&', '&amp;') + '">Test this browser on staging ↗</a>';

export async function describeRatchet(config) {
  const profile = config?.crypto_profile;
  // Display only. Matching a dated reference cannot authorize a device or message.
  const ordinary = profile?.id === 'nulladit-ordinary-mlkem768-x25519-signal-spqr-v1' &&
    profile.handshake_post_quantum === 'ML-KEM-768';
  const staging = profile?.id === 'nulladit-signal-hybrid-v3-kyber1024-spqr-mlkem768' &&
    profile.handshake_post_quantum === 'Kyber1024-round3-pre-FIPS-203';
  if (config?.service !== 'NULLADIT' || config.suite !== 'nulladit-ratchet-multidevice-v3' ||
      !/^[a-f0-9]{40}$/.test(config.release) ||
      (!ordinary && !staging) ||
      profile.handshake_classical !== 'X25519' ||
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
  if (ordinary) {
    if (config.production !== true || profile.production_approved !== true ||
        config.release !== '4b696f5e967b0f8307cfc74e0b375d43e8700153' ||
        fingerprint !== 'e51037166e511a3690fd75632fae0e30b14ebb8ef095f8acd6e38fee5fbf4573') {
      return 'The gateway differs from the December 19 production reference. Protection unconfirmed.';
    }
    return 'The gateway advertises X25519 + ML-KEM-768 and SPQR v1. Its profile, release and receipt key match the December 19 production reference.';
  }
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
