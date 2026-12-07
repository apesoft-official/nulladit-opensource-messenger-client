import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const playwright = await import(process.env.NULLADIT_PLAYWRIGHT_MODULE || 'playwright');
const { chromium } = playwright.default ?? playwright;
const dist = new URL('../dist/', import.meta.url);
const relayOrigin = 'https://contact-seal.example.test';
const recorded = [];
const slots = new Map();

const fixture = `<!doctype html>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/src/console.css">
<script type="importmap">{"imports":{"qrcode-generator":"/vendor/qrcode-generator/dist/qrcode.mjs"}}</script>
<section id="contact-seal-preview"></section>
<script type="module">
import { ContactSealPreview } from '/src/contact-seal-preview.js';
import { generateIdentity, exportPublicKeys } from '/src/crypto.js';
const keys = await generateIdentity();
const panel = new ContactSealPreview();
panel.mount(document.querySelector('section'), {
  origin: '${relayOrigin}', messageOrigin: 'https://message.example.test', authorize: async () => keys,
});
window.testPublicKeys = await exportPublicKeys(keys);
window.testSessionReset = () => panel.reset();
</script>`;

const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (pathname === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html' }).end(fixture);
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
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.NULLADIT_CHROMIUM_PATH || undefined });
  const pages = await Promise.all([browser.newPage(), browser.newPage({
    viewport: { width: 390, height: 844 },
  })]);
  const [alice, bob] = pages;
  for (const page of pages) {
    page.setDefaultTimeout(8000);
    await page.route(url => url.origin === relayOrigin, async (route) => {
      const req = route.request();
      const headers = { 'Access-Control-Allow-Origin': site, 'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const item = req.postDataJSON();
      const path = new URL(req.url()).pathname;
      recorded.push({ path, item, cookie: req.headers().cookie, referer: req.headers().referer });
      const key = item.route + item.slot;
      if (path.endsWith('/write')) {
        if (slots.has(key)) assert.deepEqual(slots.get(key), item.envelope);
        slots.set(key, item.envelope);
        return route.fulfill({ status: 200, headers, json: { accepted: true } });
      }
      if (slots.has(key)) return route.fulfill({ status: 200, headers, json: slots.get(key) });
      return route.fulfill({ status: 404, headers });
    });
    await page.goto(site);
    await page.waitForFunction(() => window.testPublicKeys);
  }
  const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
  const status = (page, text) => page.waitForFunction(
    (expected) => document.querySelector('[data-status]').textContent === expected, text,
  );

  await click(alice, 'Create private pairing code');
  const code = await alice.getByLabel('Private pairing code').inputValue();
  await bob.getByLabel('Your role').selectOption('recipient');
  await bob.getByLabel('Private pairing code').fill(code);

  for (const [page, peer] of [[alice, bob], [bob, alice]]) {
    const keys = await peer.evaluate(() => window.testPublicKeys);
    await page.getByLabel("Peer's public signing key").fill(keys.device_public);
    await page.getByLabel("Peer's public encryption key").fill(keys.encryption_public);
    await page.getByLabel('I verified both public keys with my contact.').check();
  }
  await click(alice, 'Verify contact');
  await status(alice, 'Waiting for your contact to verify your keys.');
  await click(alice, 'Check for peer verification');
  await status(alice, 'Waiting for your contact to verify your keys.');
  assert.equal(await alice.getByRole('button', { name: 'Send sealed QR' }).count(), 0);

  await click(bob, 'Verify contact');
  await status(bob, 'Waiting for your contact to verify your keys.');
  for (const page of pages) {
    await click(page, 'Check for peer verification');
    await status(page, 'Both contacts verified. The sealed QR can now be exchanged.');
  }
  await click(alice, 'Send sealed QR');
  await status(alice, 'Sealed QR sent. Waiting for your contact to receive it.');
  await click(bob, 'Receive sealed QR');
  await status(bob, 'Sealed QR opened. Waiting for the sender to confirm the key.');
  await click(alice, 'Check key confirmation');
  await status(alice, 'Both endpoints confirmed the key. Pairing preview complete.');
  await click(bob, 'Check key confirmation');
  await status(bob, 'Both endpoints confirmed the key. Pairing preview complete.');

  assert.deepEqual(recorded.filter(row => row.path.endsWith('/write')).map(row => row.item.slot),
    ['sender-verified', 'recipient-verified', 'sender-qr', 'recipient-receipt', 'sender-confirmed']);
  for (const row of recorded) {
    assert.equal(row.cookie, undefined);
    assert.equal(row.referer, undefined);
    assert.equal(JSON.stringify(row.item).includes(code.split('.')[2]), false);
  }
  await bob.evaluate(() => window.testSessionReset());
  assert.equal(await bob.getByLabel('Private pairing code').inputValue(), '');
  assert.equal(await bob.getByRole('status').textContent(), '');
  console.log('Contact Seal Chromium preview PASS (two synthetic sessions; fixture relay).');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
