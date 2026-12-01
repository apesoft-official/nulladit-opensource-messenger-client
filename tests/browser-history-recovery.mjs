import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';

// Run against the locally served static candidate, using isolated browser storage.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const moduleUrl = 'http://127.0.0.1:4173/src/history-recovery.js';
  const source = await browser.newContext();
  const first = await source.newPage();
  await first.goto(moduleUrl);
  const messages = [
    { peer: 'friend', mine: false, sequence: 1, text: 'received on original device' },
    { peer: 'friend', mine: true, sequence: 2, text: 'sent on original device' }
  ];
  const recoverySecret = randomBytes(32).toString('hex');
  const sealed = await first.evaluate(async (input) => {
    const { sealHistoryRecovery } = await import(location.href);
    return sealHistoryRecovery(input);
  }, { account: 'owner', revision: 2, messages, recoverySecret });
  await source.close();

  const destination = await browser.newContext();
  const fresh = await destination.newPage();
  await fresh.goto(moduleUrl);
  const restore = (secret, minimumRevision) => fresh.evaluate(async (input) => {
    const { openHistoryRecovery } = await import(location.href);
    return openHistoryRecovery(input.sealed, input.options);
  }, { sealed, options: { account: 'owner', recoverySecret: secret, minimumRevision } });
  await assert.rejects(restore('wrong independent recovery secret', 2), /integrity/);
  await assert.rejects(restore(recoverySecret, 3), /revision rejected/);
  assert.deepEqual(await restore(recoverySecret, 2), messages);
  await fresh.evaluate(async account => {
    const { recoveryView, bindRecovery } = await import('/src/messenger.js');
    document.body.innerHTML = recoveryView(false);
    document.querySelector('details').open = true;
    bindRecovery({ identity: account, session: 'synthetic', sessionExpires: Date.now()/1000 + 60 }, async () => true);
  }, 'owner');
  await fresh.locator('#history-secret').fill(recoverySecret);
  await fresh.locator('#history-file').setInputFiles({
    name: 'history.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(sealed))
  });
  await fresh.getByText('Opened 2 archived messages for this session.').waitFor();
  assert.deepEqual(await fresh.locator('#history-preview p').allTextContents(),
    messages.map(m => (m.mine ? 'To ' : 'From ') + m.peer + ': ' + m.text));
  assert.equal(await fresh.locator('#history-secret').inputValue(), '');
  console.log('Recovered sent and received history in a separate Chromium context.');
} finally {
  await browser.close();
}
