import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium, firefox, webkit } from 'playwright';

const engine = process.env.NULLADIT_TEST_BROWSER ?? 'chromium';
const browser = await { chromium, firefox, webkit }[engine].launch();
const server = createServer(async (request, response) => {
  if (request.url === '/key-storage.js') {
    response.writeHead(200, { 'content-type': 'text/javascript' });
    response.end(await readFile(new URL('../src/key-storage.js', import.meta.url)));
  } else {
    response.end('<!doctype html><title>Disposable identity recovery test</title>');
  }
});
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const context = await browser.newContext();
  const pages = await Promise.all([context.newPage(), context.newPage()]);
  await Promise.all(pages.map(page => page.goto(origin)));
  const wallet = '0x' + 'a'.repeat(40);
  const stored = await Promise.all(pages.map((page, id) => page.evaluate(async ({ id, wallet }) => {
    const { getOrCreateIdentity } = await import('/key-storage.js');
    return getOrCreateIdentity('fresh-user', async () => {
      await new Promise(resolve => setTimeout(resolve, 80));
      return { signing: { privateKey: 'sign-' + id }, encryption: { privateKey: 'encrypt-' + id } };
    }, wallet.toUpperCase().replace('0X', '0x'));
  }, { id, wallet })));
  assert.deepEqual(stored[0], stored[1]);
  assert.equal(stored[0].wallet, wallet);
  await pages[0].reload();
  const recovered = await pages[0].evaluate(async wallet => {
    const { getOrCreateIdentity } = await import('/key-storage.js');
    return getOrCreateIdentity('fresh-user', () => { throw Error('Should not generate'); }, wallet);
  }, wallet);
  assert.deepEqual(recovered, stored[0]);
  await assert.rejects(pages[1].evaluate(async () => {
    const { getOrCreateIdentity } = await import('/key-storage.js');
    return getOrCreateIdentity('fresh-user', () => { throw Error('Should not generate'); }, '0x' + 'b'.repeat(40));
  }), /does not match this setup/);
  assert.deepEqual(await pages[1].evaluate(async () => {
    const { loadIdentity } = await import('/key-storage.js');
    return loadIdentity('fresh-user');
  }), stored[0]);
  const cancelled = await pages[0].evaluate(async wallet => {
    const { getOrCreateIdentity, loadIdentity } = await import('/key-storage.js');
    const controller = new AbortController();
    try {
      await getOrCreateIdentity('cancelled-user', async () => {
        controller.abort();
        return { signing: { privateKey: 'sign' }, encryption: { privateKey: 'encrypt' } };
      }, wallet, controller.signal);
      throw Error('Cancelled setup unexpectedly completed');
    } catch (error) {
      if (error.name !== 'AbortError') throw error;
    }
    return loadIdentity('cancelled-user');
  }, wallet);
  assert.equal(cancelled, null);
  const originalRace = await pages[0].evaluate(async () => {
    const { loadIdentity, saveIdentity } = await import('/key-storage.js');
    const attempts = [1, 2].map(async id => {
      if (!await loadIdentity('legacy-race')) {
        await new Promise(resolve => setTimeout(resolve, 75));
        return saveIdentity('legacy-race', { signing: { privateKey: id }, encryption: { privateKey: id } });
      }
    });
    return (await Promise.allSettled(attempts)).map(x => x.reason?.name ?? x.status).sort();
  });
  assert.deepEqual(originalRace, ['ConstraintError', 'fulfilled']);
  console.log(engine + ': legacy ConstraintError reproduced; concurrent setup and wallet-bound recovery verified');
} finally {
  await browser.close();
  server.close();
}
