import { observedAurora } from './node-security.js';

// Only call after local encryption or successful decryption. The v1 envelope
// does not authenticate extra profile fields. Never trust a gateway label.
export function messageProfile(envelope) {
  return envelope.version === 1 ? 'classical-v1' : null;
}

export function messageBadge(profile) {
  const [emoji, label] = profile === 'classical-v1'
    ? ['🛡️', 'Classical v1 · X25519 and AES-256-GCM']
    : profile === observedAurora.profile
      ? ['🌌', 'Aurora Passage · Hybrid post-quantum']
      : ['❔', 'Message encryption unknown'];
  return `<span class="message-encryption" role="img" aria-label="${label}" title="${label}" data-emoji="${emoji}"></span>`;
}
