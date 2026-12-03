import test from 'node:test';
import assert from 'node:assert/strict';
import { generateIdentity, exportPublicKeys, encryptMessage, decryptMessage } from '../src/crypto.js';
import { sealLegacyHistory } from '../research/history-migration.mjs';

test('legacy inbox and sent archive migrate without exporting the original key', async () => {
  const old = await generateIdentity(), recovery = await generateIdentity();
  const oldPublic = (await exportPublicKeys(old)).encryption_public;
  const newPublic = (await exportPublicKeys(recovery)).encryption_public;
  const inbox = await encryptMessage(oldPublic, 'inbound', 'peer', 'owner');
  const sent = await encryptMessage(oldPublic, '{"peer":"peer","text":"outbound","sequence":2}', 'owner', 'owner');
  const originals = [inbox, sent];
  const before = JSON.stringify(originals);
  const archived = await sealLegacyHistory('owner', old.encryption.privateKey, newPublic, originals);
  assert.equal(JSON.stringify(originals), before);
  for (const [i, item] of archived.entries()) {
    const entry = JSON.parse(await decryptMessage(recovery.encryption.privateKey, item));
    assert.equal(entry.type, 'nulladit.private-history.v1');
    assert.equal(entry.sender, originals[i].sender);
    assert.equal(entry.recipient, 'owner');
    assert.equal(entry.body, await decryptMessage(old.encryption.privateKey, originals[i]));
    await assert.rejects(decryptMessage(old.encryption.privateKey, item));
  }
  await assert.rejects(sealLegacyHistory('owner', old.encryption.privateKey, newPublic,
    [inbox, {...sent, recipient: 'other'}]), /recipient mismatch/);
  await assert.rejects(sealLegacyHistory('owner', recovery.encryption.privateKey, newPublic, originals));
});
