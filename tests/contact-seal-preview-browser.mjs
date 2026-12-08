import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createHash, randomBytes, X509Certificate } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const playwright = await import(process.env.NULLADIT_PLAYWRIGHT_MODULE || 'playwright');
const { chromium } = playwright.default ?? playwright;
const dist = new URL('../dist/', import.meta.url);
let relayOrigin = 'https://contact-seal.example.test';
const relayProgram = process.env.NULLADIT_CONTACT_SEAL_RELAY_PROGRAM;
const withConsent = process.env.NULLADIT_TEST_CONTACT_SEAL_CONSENT === '1';
const recorded = [];
const slots = new Map();
const submitted = [];

const fixture = () => `<!doctype html>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/src/console.css">
<script type="importmap">{"imports":{"qrcode-generator":"/vendor/qrcode-generator/dist/qrcode.mjs"}}</script>
<section id="contact-seal-preview"></section>
<script type="module">
import { ContactSealPreview } from '/src/contact-seal-preview.js';
import { generateIdentity, exportPublicKeys } from '/src/crypto.js';
const keys = await generateIdentity();
const panel = new ContactSealPreview();
const own = new URL(location.href).searchParams.get('account');
const resolveConsent = ${withConsent} ? async ({ peerIdentity, peer, expiresAt, signal }) => {
  signal.throwIfAborted();
  if (peerIdentity === own || !peer.signing || !peer.encryption || expiresAt <= Date.now()) {
    throw Error('Invalid fixture consent context');
  }
  return {
    binding: '42'.repeat(32),
    async commit({ pairingId, signal }) {
      const response = await fetch('/fixture-consent', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account: own, pairingId }), signal,
      });
      return (await response.json()).status;
    },
  };
} : null;
panel.mount(document.querySelector('section'), {
  origin: '${relayOrigin}', messageOrigin: 'https://message.example.test', authorize: async () => keys,
  resolveConsent,
});
window.testPublicKeys = await exportPublicKeys(keys);
window.testSessionReset = () => panel.reset();
</script>`;

const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (pathname === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html' }).end(fixture());
      return;
    }
    if (withConsent && pathname === '/fixture-consent' && request.method === 'POST') {
      let input = '';
      for await (const chunk of request) input += chunk;
      const body = JSON.parse(input);
      assert.deepEqual(Object.keys(body).sort(), ['account', 'pairingId']);
      assert.match(body.pairingId, /^[a-f0-9]{64}$/);
      assert.ok(['alice', 'bob'].includes(body.account));
      submitted.push(body);
      const samePair = submitted.filter(row => row.pairingId === body.pairingId);
      const status = new Set(samePair.map(row => row.account)).size === 2 ? 'committed' : 'pending';
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ status }));
      return;
    }
    if (!['/src/contact-seal-preview.js', '/src/contact-seal.js', '/src/crypto.js',
      '/src/console.css', '/vendor/qrcode-generator/dist/qrcode.mjs'].includes(pathname)) {
      response.writeHead(404).end();
      return;
    }
    const data = await readFile(fileURLToPath(new URL(pathname.slice(1), dist)));
    response.writeHead(200, {
      'Content-Type': pathname.endsWith('.css') ? 'text/css' : 'text/javascript',
    }).end(data);
  } catch {
    response.writeHead(500).end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const site = `http://127.0.0.1:${server.address().port}`;
let browser, relay, directory, routeToken;
async function runTrial() {
  const args = [];
  if (relayProgram) {
    directory = await mkdtemp(join(tmpdir(), 'contact-seal-https-'));
    const cert = join(directory, 'cert.pem'), key = join(directory, 'key.pem');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
      '-keyout', key, '-out', cert, '-subj', '/CN=127.0.0.1', '-days', '1',
      '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'pipe' });
    const publicKey = new X509Certificate(await readFile(cert)).publicKey;
    const pin = createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
    args.push('--ignore-certificate-errors-spki-list=' + pin);
    routeToken = randomBytes(32);
    relay = spawn('python3', [relayProgram,
      '--cert', cert, '--key', key, '--site-origin', site,
      '--database', join(directory, 'relay.sqlite'),
      '--route-digest', createHash('sha256').update(routeToken).digest('hex'),
      '--expires', String(Math.floor(Date.now() / 1000) + 300)],
    { stdio: ['ignore', 'pipe', 'inherit'] });
    const reader = createInterface({ input: relay.stdout });
    const [line] = await once(reader, 'line', { signal: AbortSignal.timeout(8000) });
    reader.close();
    assert.match(line, /^https:\/\/127\.0\.0\.1:\d+$/);
    relayOrigin = line;
  }
  browser = await chromium.launch({ executablePath: process.env.NULLADIT_CHROMIUM_PATH || undefined, args });
  const pages = await Promise.all([browser.newPage(), browser.newPage({
    viewport: { width: 390, height: 844 },
  })]);
  const [alice, bob] = pages;
  for (const page of pages) {
    page.setDefaultTimeout(8000);
    if (process.argv.includes('--expire-after-send')) await page.clock.install();
    const recordRequest = (req) => {
      const path = new URL(req.url()).pathname;
      const item = req.postDataJSON();
      recorded.push({ path, item, cookie: req.headers().cookie, referer: req.headers().referer });
      return { path, item };
    };
    if (relayProgram) page.on('request', (req) => {
      if (new URL(req.url()).origin === relayOrigin && req.method() === 'POST') recordRequest(req);
    });
    else await page.route(url => url.origin === relayOrigin, async (route) => {
      const req = route.request();
      const headers = { 'Access-Control-Allow-Origin': site, 'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const { path, item } = recordRequest(req);
      const key = item.route + item.slot;
      if (path.endsWith('/write')) {
        if (slots.has(key)) assert.deepEqual(slots.get(key), item.envelope);
        slots.set(key, item.envelope);
        return route.fulfill({ status: 200, headers, json: { accepted: true } });
      }
      if (slots.has(key)) return route.fulfill({ status: 200, headers, json: slots.get(key) });
      return route.fulfill({ status: 404, headers });
    });
    await page.goto(site + '?account=' + (page === alice ? 'alice' : 'bob'));
    await page.waitForFunction(() => window.testPublicKeys);
  }
  const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
  const status = (page, text) => page.waitForFunction(
    (expected) => document.querySelector('[data-status]').textContent === expected, text,
  );
  const turn = async (online, offline) => {
    if (!relayProgram) return;
    await offline.context().setOffline(true);
    await online.context().setOffline(false);
  };

  await click(alice, 'Show my public device keys');
  await alice.locator('[data-keys]').waitFor({ state: 'visible' });
  await click(alice, 'Create private pairing code');
  await click(alice, 'Show private code');
  await click(alice, 'Show private invitation QR');
  await alice.locator('[data-invitation]').evaluate(img => img.decode());
  await alice.getByLabel('Your role').selectOption('recipient');
  await alice.getByLabel("Peer's public signing key").fill('previous-peer-signing-key');
  await alice.getByLabel("Peer's public encryption key").fill('previous-peer-encryption-key');
  await alice.getByLabel('I verified both public keys with my contact.').check();
  await alice.evaluate(() => window.testSessionReset());
  assert.equal(await alice.locator('[data-invitation]').getAttribute('src'), null);
  assert.equal(await alice.locator('[data-invitation]').isVisible(), false);
  assert.equal(await alice.locator('[data-save-invitation]').getAttribute('href'), null);
  assert.equal(await alice.locator('[data-save-invitation]').isVisible(), false);
  assert.equal(await alice.getByLabel('Private pairing code').inputValue(), '');
  assert.equal(await alice.getByLabel('Private pairing code').getAttribute('type'), 'password');
  assert.equal(await alice.getByLabel('Your role').inputValue(), 'sender');
  assert.equal(await alice.getByLabel("Peer's public signing key").inputValue(), '');
  assert.equal(await alice.getByLabel("Peer's public encryption key").inputValue(), '');
  assert.equal(await alice.getByLabel('I verified both public keys with my contact.').isChecked(), false);
  assert.equal(await alice.locator('[data-keys]').textContent(), '');
  assert.equal(await alice.locator('[data-keys]').isVisible(), false);

  await click(alice, 'Create private pairing code');
  const generated = await alice.getByLabel('Private pairing code').inputValue();
  const fields = generated.split('.');
  if (routeToken) fields[1] = routeToken.toString('hex');
  const code = fields.join('.');
  if (routeToken) await alice.getByLabel('Private pairing code').fill(code);
  await bob.getByLabel('Your role').selectOption('recipient');
  await bob.getByLabel('Private pairing code').fill(code);

  for (const [page, peer] of [[alice, bob], [bob, alice]]) {
    const keys = await peer.evaluate(() => window.testPublicKeys);
    await page.getByLabel("Peer's public signing key").fill(keys.device_public);
    await page.getByLabel("Peer's public encryption key").fill(keys.encryption_public);
    const identity = page.getByLabel("Peer's verified identity");
    if (withConsent) await identity.fill(peer === alice ? 'alice' : 'bob');
    else assert.equal(await identity.isVisible(), false);
    await page.getByLabel('I verified both public keys with my contact.').check();
  }
  await turn(alice, bob);
  await click(alice, 'Verify contact');
  await status(alice, 'Waiting for your contact to verify your keys.');
  await click(alice, 'Check for peer verification');
  await status(alice, 'Waiting for your contact to verify your keys.');
  await alice.waitForFunction(() => !document.querySelector('[data-action="next"]').disabled);
  assert.equal(await alice.getByRole('button', { name: 'Send sealed QR' }).count(), 0);

  await turn(bob, alice);
  await click(bob, 'Verify contact');
  await status(bob, 'Waiting for your contact to verify your keys.');
  await click(bob, 'Check for peer verification');
  await status(bob, 'Both contacts verified. The sealed QR can now be exchanged.');
  await turn(alice, bob);
  await click(alice, 'Check for peer verification');
  await status(alice, 'Both contacts verified. The sealed QR can now be exchanged.');
  await click(alice, 'Send sealed QR');
  await status(alice, 'Sealed QR sent. Waiting for your contact to receive it.');
  if (process.argv.includes('--expire-after-send')) {
    const atExpiry = new Date(Number(fields[3]));
    const before = recorded.length;
    for (const [online, offline, label] of [
      [bob, alice, 'Receive sealed QR'], [alice, bob, 'Check key confirmation'],
    ]) {
      await turn(online, offline);
      await online.clock.setFixedTime(atExpiry);
      await click(online, label);
      await status(online, 'This invitation expired. Create a new private pairing code and verify each other again.');
      assert.equal(await online.getByLabel('Private pairing code').inputValue(), '');
      assert.equal(await online.getByLabel('I verified both public keys with my contact.').isChecked(), false);
      assert.equal(await online.getByRole('button', { name: 'Verify contact' }).isVisible(), true);
      await click(online, 'Create private pairing code');
      const fresh = await online.getByLabel('Private pairing code').inputValue();
      assert.ok(fresh !== code && Number(fresh.split('.')[3]) > atExpiry.getTime());
    }
    assert.equal(recorded.length, before);
    assert.equal(submitted.length, 0);
    console.log('PASS: both browsers discarded expired invitations and generated fresh codes without relay or save requests');
    return;
  }
  await turn(bob, alice);
  await click(bob, 'Receive sealed QR');
  await status(bob, 'Sealed QR opened. Waiting for the sender to confirm the key.');
  assert.equal(submitted.length, 0);
  assert.equal(await bob.getByRole('button', { name: 'Save verified contact' }).count(), 0);
  const completionMessage = withConsent ? 'Key confirmed. Save the verified contact when ready.'
    : 'Both endpoints confirmed the key. Pairing preview complete.';
  await turn(alice, bob);
  await click(alice, 'Check key confirmation');
  await status(alice, completionMessage);
  if (withConsent) {
    await click(alice, 'Save verified contact');
    await status(alice, 'Waiting for your contact to save the verified pairing.');
    assert.equal(submitted.length, 1);
  }
  await turn(bob, alice);
  await click(bob, 'Check key confirmation');
  await status(bob, completionMessage);
  if (withConsent) {
    await click(bob, 'Save verified contact');
    await status(bob, 'Both approvals recorded. Contact saved.');
    await turn(alice, bob);
    await click(alice, 'Check contact approval');
    await status(alice, 'Both approvals recorded. Contact saved.');
    assert.deepEqual(submitted.map(row => row.account), ['alice', 'bob', 'alice']);
    assert.equal(new Set(submitted.map(row => row.pairingId)).size, 1);
    assert.ok(!code.split('.').includes(submitted[0].pairingId));
  }

  assert.deepEqual(recorded.filter(row => row.path.endsWith('/write')).map(row => row.item.slot),
    ['sender-verified', 'recipient-verified', 'sender-qr', 'recipient-receipt', 'sender-confirmed']);
  for (const row of recorded) {
    assert.equal(row.cookie, undefined);
    assert.equal(row.referer || '', '');
    assert.equal(JSON.stringify(row.item).includes(code.split('.')[2]), false);
  }
  await bob.evaluate(() => window.testSessionReset());
  assert.equal(await bob.getByLabel('Private pairing code').inputValue(), '');
  assert.equal(await bob.getByRole('status').textContent(), '');
  console.log('Contact Seal Chromium preview PASS (two synthetic sessions; ' +
    (relayProgram ? 'separate HTTPS relay process' : 'fixture relay') +
    (withConsent ? '; consent UI fixture' : '') + ').');
}

try {
  await runTrial();
} finally {
  await browser?.close();
  if (relay && relay.exitCode === null && relay.signalCode === null) {
    const stopped = once(relay, 'exit');
    relay.kill();
    await stopped;
  }
  if (directory) await rm(directory, { recursive: true, force: true });
  await new Promise(resolve => server.close(resolve));
}
