// Human-readable names for owner-designated update families. A release label
// comes from the enrolled operator or the dated deployment record.
const designations = new Map([
  ['Pre-Aurora', '🛡️'], ['Aurora Passage', '🌌'], ['Otter Passage', '🦦'],
  ['Polaris Passage V1', '⚛️1️⃣'], ['Polaris Passage V2', '⚛️2️⃣'],
]);

export const observedAurora = Object.freeze({
  revision: 'e379cd034104f9d9f40fbf09290d02e2cf4ca866',
  checked: '2026-12-13 13:15 UTC',
  profile: 'nulladit-signal-hybrid-v3-kyber1024-spqr-mlkem768',
});

export function updateEmoji(release) {
  const family = release === observedAurora.revision ? 'Aurora Passage' : release;
  const emoji = designations.get(family);
  return emoji ? '<span class="update-emoji" aria-hidden="true" title="' + family + '">' + emoji + '</span> ' : '';
}

export function profileDetails(profile, source) {
  // Only constant copy is rendered. Unknown profiles never inherit these labels.
  if (profile !== observedAurora.profile) return '<p>Encryption profile unreported or unrecognized.</p>';
  const safeSource = String(source).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return `<section class="node-security" aria-label="Encryption profile">
    <h5>Hybrid post-quantum encryption</h5>
    <dl>
      <dt>Initial key agreement</dt><dd>X25519 + Kyber1024 (Round 3, pre-FIPS 203)</dd>
      <dt>Ongoing key updates</dt><dd>X25519 Double Ratchet + SPQR v1 with ML-KEM-768</dd>
    </dl>
    <small>${safeSource}</small>
  </section>`;
}

export function stagingDetails(report, fresh) {
  const revision = report?.aurora_staging_release;
  // A newer signed observation that omits its profile cannot confirm an older one.
  const hasReport = Boolean(report);
  const profile = hasReport ? report.aurora_staging_profile : observedAurora.profile;
  const source = hasReport
    ? (fresh ? 'Node-reported staging configuration.' : 'Expired staging report.')
    : 'Staging endpoint observation · ' + observedAurora.checked;
  const receipt = (!hasReport || report.aurora_receipt_key === true)
    ? '<p>Receipt verification key advertised</p>' : '';
  const rollout = report?.security_profile === observedAurora.profile || report?.mode === 'stopped'
    ? '' : '<p>Aurora Passage is staged and deployment is underway. Production activation remains unconfirmed.</p><small>Operator update · December 14, 2026</small>';
  return rollout + profileDetails(profile, source) + receipt + historyDetails(hasReport ? revision : observedAurora.revision);
}

export function historyDetails(revision) {
  const testedRevision = revision === observedAurora.revision;
  return '<section class="node-security" aria-label="History transfer"><h5>Vorticavium wormholes</h5>' +
    (testedRevision
      ? '<p>December 2 release test passed. Two devices used an authenticated invitation to transfer 16 messages in 180 fixed-size writes. The receiving browser restored the messages after restart.</p><small>Hosted transfer unverified.</small>'
      : '<p>Transfer verification is unavailable for the reported revision.</p>') +
    '</section>';
}

export function walletSecurity(report, fresh = false) {
  const registration = report ? report.registration : 'era-permanent-v1';
  const enrollment = registration === 'era-permanent-v1'
    ? '<p>Permanent ZKsync Era wallet registration</p>' : '<p>Registration mode unreported.</p>';
  const rollout = report && !fresh ? '<p><strong>Live status unknown. Report expired.</strong></p>'
    : report?.mode === 'stopped' ? '<p><strong>Gateway stopped.</strong></p>'
    : !report?.security_profile
    ? '<p><strong>Production messages use classical encryption.</strong></p><small>Operator update · December 14, 2026</small>'
    : '';
  return '<section class="node-security" aria-label="Production encryption">' +
    rollout + (report?.security_profile
      ? profileDetails(report.security_profile, fresh ? 'From the gateway report.' : 'Expired report. Current encryption unverified.')
      : '<small>Signed node report: <span>Message encryption suite unreported.</span></small>') +
    '<h5>Wallet registration</h5>' + enrollment +
    (!report ? '<small>Wallet endpoint observation · ' + observedAurora.checked + '</small>' : '') + '</section>';
}
