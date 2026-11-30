const repository = process.env.GITHUB_REPOSITORY;
const token = process.env.GITHUB_TOKEN;

if (!repository || !token) {
  throw new Error("Missing repository or GitHub token.");
}

const response = await fetch(
  `https://api.github.com/repos/${repository}/releases/latest`,
  {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
  },
);

if (response.status === 404) {
  console.log("No published hard installer release exists yet; homepage was not changed.");
  process.exit(0);
}
if (!response.ok) {
  throw new Error(
    `Could not resolve the latest hard release (${response.status}); homepage was not changed.`,
  );
}

const release = await response.json();
if (release.draft || release.prerelease || !release.published_at) {
  throw new Error("Latest release is not a published hard release; homepage was not changed.");
}

const candidates = (release.assets || []).filter(
  (asset) => asset.name === "nullADIT.exe",
);
if (candidates.length !== 1) {
  throw new Error("Hard release must contain exactly one nullADIT.exe asset; homepage was not changed.");
}

const asset = candidates[0];
const expectedPrefix =
  `https://github.com/${repository}/releases/download/${encodeURIComponent(release.tag_name)}/`;
if (!asset.browser_download_url?.startsWith(expectedPrefix)) {
  throw new Error("Installer asset URL does not match this repository release; homepage was not changed.");
}

const releaseDate = new Date(release.published_at);
if (Number.isNaN(releaseDate.valueOf())) {
  throw new Error("Release publication date is invalid; homepage was not changed.");
}
const readableDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "long",
  day: "numeric",
  year: "numeric",
}).format(releaseDate);

const escapeHTML = (value) =>
  String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);

const integrityNote = typeof asset.digest === "string" &&
  /^sha256:[a-f0-9]{64}$/i.test(asset.digest)
  ? `SHA-256: ${asset.digest.slice(7)}.`
  : "The release does not publish a SHA-256 digest; verify the installer through the official release before running it.";

const section = `<!-- NULLADIT-INSTALLER-RELEASE:START -->
<h2>Installation</h2>
<p><a href="${escapeHTML(asset.browser_download_url)}">Download the NULLADIT Windows installer — released ${escapeHTML(readableDate)} (${escapeHTML(release.tag_name)})</a></p>
<p>Published hard release. ${escapeHTML(integrityNote)}</p>
<!-- NULLADIT-INSTALLER-RELEASE:END -->`;

const file = "index.html";
let html = await (await import("node:fs/promises")).readFile(file, "utf8");
const marker = /<!-- NULLADIT-INSTALLER-RELEASE:START -->[\s\S]*?<!-- NULLADIT-INSTALLER-RELEASE:END -->/g;
const matches = html.match(marker);
if (!matches || matches.length !== 1) {
  throw new Error("Expected exactly one marked installer section in index.html; homepage was not changed.");
}

html = html.replace(marker, section);
await (await import("node:fs/promises")).writeFile(file, html);
console.log(`Prepared homepage installer section for ${release.tag_name}, published ${readableDate} UTC.`);
