import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const dist = new URL('../dist/', import.meta.url);
const homepage = 'https://nulladit.org/';
const read = (file) => readFile(new URL(file, dist), 'utf8');

test('public discovery endpoints are built and identify the canonical site', async () => {
  const [html, headers, robots, sitemap] = await Promise.all(
    ['index.html', '_headers', 'robots.txt', 'sitemap.xml'].map(read),
  );
  assert.doesNotMatch(headers, /X-Robots-Tag:.*(?:noindex|nofollow)/i);
  assert.doesNotMatch(robots, /^Disallow:\s*\/\s*$/im);
  assert.ok(robots.includes(`Sitemap: ${homepage}sitemap.xml`));
  assert.ok(html.includes(`<link rel="canonical" href="${homepage}">`));
  assert.equal(html.match(/<title>([^<]*)<\/title>/)?.[1], 'nulladit.');
  assert.match(html, /<meta name="description" content="[^"]+">/);
  const [, structuredData] = html.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/);
  const website = JSON.parse(structuredData);
  assert.equal(website.url, homepage);
  assert.equal(website.name, 'nulladit.');

  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((entry) => new URL(entry[1]));
  assert.ok(urls.some((url) => url.href === homepage));
  for (const url of urls) {
    assert.equal(url.origin, new URL(homepage).origin);
    assert.equal(url.search + url.hash, '');
    await access(new URL(url.pathname.slice(1) || 'index.html', dist));
  }
});

test('the plain-text index lists the public repositories and every homepage research entry', async () => {
  const [html, index] = await Promise.all(['index.html', 'llms.txt'].map(read));
  assert.match(index, /^# NULLADIT\n/);
  assert.match(html, /href="\/llms\.txt"/);
  const [, sourceList] = html.match(/<h2>Public source<\/h2><ul>([\s\S]+?)<\/ul>/);
  const [, researchList] = html.match(/<h2 id="research">Research<\/h2><ul>([\s\S]+?)<\/ul>/);
  for (const [, url] of sourceList.matchAll(/href="(https:\/\/github\.com\/[^\"]+)"/g)) {
    assert.ok(index.includes(`(${url})`), `Missing repository ${url}`);
  }
  for (const [, name, url] of researchList.matchAll(/<strong>([^<]+)<\/strong>[^<]*<a href="([^"]+)"/g)) {
    assert.ok(index.includes(`[${name}](${url})`), `Missing research entry ${name}`);
  }
});

test('public NSELCBA research has a matching source link and bounded status', async () => {
  const [html, index] = await Promise.all(['index.html', 'llms.txt'].map(read));
  const source = 'https://github.com/apesoft-official/nulladit-pelavium/blob/main/docs/NSELCBA-COMPATIBILITY-REVIEW.md';
  const entry = html.match(/<li id="nselcba-research">[\s\S]*?<\/li>/)?.[0];
  assert.ok(entry?.includes('<strong>NSELCBA</strong>'));
  assert.ok(entry.includes(`href="${source}"`));
  assert.ok(entry.includes('production integration remain unverified'));
  assert.ok(index.includes(`[NSELCBA](${source})`));
  assert.ok(index.includes('production integration remain unverified'));
});
