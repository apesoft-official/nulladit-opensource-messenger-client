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
  const descriptions = [...html.matchAll(/<meta\s+name="description"\s+content="([^"]+)">/gi)];
  assert.equal(descriptions.length, 1, "Canonical homepage must have one description");
  assert.match(descriptions[0][1], /NULLADIT.*Apesoft Canada/);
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

test('known public projects and repositories cannot disappear from both discovery surfaces', async () => {
  const [html, index] = await Promise.all(['index.html', 'llms.txt'].map(read));
  const sourceList = html.match(/<h2>Public source<\/h2><ul>([\s\S]+?)<\/ul>/)?.[1];
  const researchList = html.match(/<h2 id="research">Research<\/h2><ul>([\s\S]+?)<\/ul>/)?.[1];
  assert.ok(sourceList, 'Public source list must exist');
  assert.ok(researchList, 'Research list must exist');
  const repositories = ['nulladit-opensource-messenger-client', 'nulladit-deployed-open-source-encryption-logic', 'nulladit-pelavium'];
  for (const repo of repositories) {
    const url = 'https://github.com/apesoft-official/' + repo;
    assert.ok(sourceList.includes('href="' + url + '"'), 'Homepage missing ' + repo);
    assert.ok(index.includes('(' + url + ')'), 'Text index missing ' + repo);
  }
  // A lower bound, not a closed list: new projects are allowed and the
  // cross-surface consistency test above must cover their public links too.
  const required = ['PELAVIUM', 'VESTIGIUM', 'INVICTAVIUM', 'VORTICAVIUM', 'Nonce Hypothesis'];
  for (const name of required) {
    assert.ok(researchList.includes('<strong>' + name + '</strong>'), 'Homepage missing ' + name);
    assert.ok(index.includes('[' + name + ']('), 'Text index missing ' + name);
  }
  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (/\bname\s*=\s*["'](?:robots|googlebot|bingbot)["']/i.test(tag[0])) {
      assert.doesNotMatch(tag[0], /\b(?:noindex|nofollow|none)\b/i);
    }
  }
});
