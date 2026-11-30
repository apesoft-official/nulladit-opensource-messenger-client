import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

test('policy authorizes the emitted map and the configured HTTPS origin', () => {
  const html = readFileSync('dist/index.html', 'utf8');
  const headers = readFileSync('dist/_headers', 'utf8');
  const [, body] = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  const hash = createHash('sha256').update(body).digest('base64');
  const origin = new URL(process.env.NULLADIT_NODE_URL || 'https://node.nulladit.org').origin;
  assert.ok(headers.includes("script-src 'self' 'sha256-" + hash + "';"));
  assert.ok(headers.includes("connect-src 'self' " + origin + ";"));
  assert.equal(Object.keys(JSON.parse(body).imports).length > 0, true);
});
