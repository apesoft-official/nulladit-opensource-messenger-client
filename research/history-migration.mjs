// Migration runs on the device holding the legacy, non-exportable key.
// The caller must authenticate the recovery public key before invoking this.
import { decryptMessage, encryptMessage } from '../src/crypto.js';

const archiveType = 'nulladit.private-history.v1';

export async function sealLegacyHistory(identity, legacyPrivateKey, recoveryPublicKey, envelopes) {
  if (!Array.isArray(envelopes) || !identity) throw new Error('Invalid migration input');
  const archive = [];
  for (const envelope of envelopes) {
    if (envelope.recipient !== identity) throw new Error('Archive recipient mismatch');
    const body = await decryptMessage(legacyPrivateKey, envelope);
    const entry = { type: archiveType, sender: envelope.sender, recipient: identity, body };
    archive.push(await encryptMessage(recoveryPublicKey, JSON.stringify(entry), identity, identity));
  }
  return archive;
}
