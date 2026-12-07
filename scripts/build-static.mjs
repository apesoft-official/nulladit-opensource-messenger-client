import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "dist");
const sourceHTML = await readFile(path.join(root, "index.html"), "utf8");
const packageFile = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));

function importTarget(value) {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return null;
  for (const key of ["import", "browser", "default"]) {
    const resolved = importTarget(value[key]);
    if (resolved) return resolved;
  }
  return null;
}

const importMap = { imports: {} };
for (const packageName of Object.keys(packageFile.dependencies || {})) {
  const packageRoot = path.join(root, "node_modules", packageName);
  const metadata = JSON.parse(await readFile(path.join(packageRoot, "package.json"), "utf8"));
  if (!metadata.exports || typeof metadata.exports !== "object") {
    throw new Error("Dependency " + packageName + " must declare explicit ESM exports.");
  }

  const exports = packageName === "qrcode-generator" ? { ".": metadata.exports } : metadata.exports;
  for (const [subpath, conditions] of Object.entries(exports)) {
    if (subpath.includes("*")) {
      throw new Error("Wildcard exports are not supported: " + packageName + " " + subpath);
    }
    const target = importTarget(conditions);
    const qrModule = packageName === "qrcode-generator" && target === "./dist/qrcode.mjs";
    if (!qrModule && (!target || !target.startsWith("./esm/") || !target.endsWith(".js"))) continue;
    const key = subpath === "." ? packageName : packageName + subpath.slice(1);
    importMap.imports[key] = "/vendor/" + packageName + "/" + target.slice(2);
  }

  if (!Object.keys(importMap.imports).some((key) =>
    key === packageName || key.startsWith(packageName + "/"))) {
    throw new Error("No importable ESM exports found for " + packageName + ".");
  }
}

const nodeURL = (process.env.NULLADIT_NODE_URL || "https://sfo3.nulladit.org").trim();
const parsedNode = new URL(nodeURL);
if (parsedNode.protocol !== "https:" || parsedNode.username || parsedNode.password ||
    parsedNode.search || parsedNode.hash) {
  throw new Error("NULLADIT_NODE_URL must be a clean HTTPS URL.");
}
const bootstrapOrigins = (process.env.NULLADIT_BOOTSTRAP_ORIGINS || nodeURL)
  .split(',').map(value => value.trim()).filter(Boolean);
if (!bootstrapOrigins.length || bootstrapOrigins.length > 4) {
  throw new Error("Expected one to four bootstrap origins.");
}
for (const origin of bootstrapOrigins) {
  const parsed = new URL(origin);
  if (parsed.protocol !== "https:" || parsed.origin !== origin ||
      parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("Bootstrap origins must be clean HTTPS origins.");
  }
}

const alternateGateways = (process.env.NULLADIT_ALTERNATE_GATEWAYS || '')
  .split(',').map(value => value.trim()).filter(Boolean);
for (const origin of alternateGateways) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || origin !== url.origin)
    throw Error('Alternate gateways must be clean HTTPS origins.');
}
const gatewayOrigins = [...new Set([parsedNode.origin, ...bootstrapOrigins, ...alternateGateways])];
const contactSealPreviewOrigin = (process.env.NULLADIT_CONTACT_SEAL_PREVIEW_ORIGIN || "").trim();
if (contactSealPreviewOrigin) {
  const relay = new URL(contactSealPreviewOrigin);
  if (relay.protocol !== "https:" || relay.origin !== contactSealPreviewOrigin ||
      [...gatewayOrigins, "https://nulladit.org", "https://www.nulladit.org",
        "https://node.nulladit.org", "https://sfo3.nulladit.org"]
        .includes(relay.origin)) {
    throw new Error("Contact Seal preview requires a distinct HTTPS origin.");
  }
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(path.join(root, "src"), path.join(output, "src"), { recursive: true });
await cp(path.join(root, "public"), output, { recursive: true, filter: (source) => !source.endsWith("nulladit-config.js") });
const headersFile = path.join(output, '_headers');
const headers = await readFile(headersFile, 'utf8');
const origins = contactSealPreviewOrigin ? [...gatewayOrigins, contactSealPreviewOrigin] : gatewayOrigins;
for (const origin of origins) {
  if (!/^https:\/\/[a-zA-Z0-9.:[\]-]+$/.test(origin))
    throw Error('Invalid HTTPS origin for the site connection policy.');
}
await writeFile(headersFile, headers.replace("connect-src 'self' https://sfo3.nulladit.org", "connect-src 'self' " + origins.join(' ')));
const musicDirectory = path.join(root, "public", "music", "swc");
const trackNames = (await readdir(musicDirectory, { withFileTypes: true }))
  .filter(entry => entry.isFile() && /\.mp3$/i.test(entry.name))
  .map(entry => entry.name)
  .sort(new Intl.Collator("en", { numeric: true }).compare);
for (const name of trackNames) {
  const { size } = await stat(path.join(musicDirectory, name));
  if (size === 0 || size > 25 * 1024 * 1024) {
    throw new Error("SWC audio must be nonempty and at most 25 MiB: " + name);
  }
}
await writeFile(path.join(output, "music", "swc", "playlist.json"), JSON.stringify(trackNames) + "\n");
for (const packageName of Object.keys(packageFile.dependencies || {})) {
  const packageRoot = path.join(root, "node_modules", packageName);
  const targetRoot = path.join(output, "vendor", packageName);
  if (packageName === "qrcode-generator") {
    // This module ships its MIT notice in the module header.
    await mkdir(path.join(targetRoot, "dist"), { recursive: true });
    await cp(path.join(packageRoot, "dist/qrcode.mjs"), path.join(targetRoot, "dist/qrcode.mjs"));
    continue;
  }
  await cp(path.join(packageRoot, "esm"), path.join(targetRoot, "esm"), { recursive: true });
  await cp(path.join(packageRoot, "LICENSE"), path.join(targetRoot, "LICENSE"));
}
await cp(path.join(root, "nulladit-loon.png"), path.join(output, "nulladit-loon.png"));

const registrar = process.env.NULLADIT_MESSAGING_REGISTRAR ?? '0x18918563bf8876db7951321ee5ef7318d8685706';
if (!/^0x[0-9a-fA-F]{40}$/.test(registrar)) throw Error('Invalid messaging registrar');
const configValue = JSON.stringify(nodeURL).replaceAll("<", "\\u003c");
await writeFile(
  path.join(output, "nulladit-config.js"),
  "window.NULLADIT_CONFIG = Object.freeze({ nodeUrl: " + configValue +
  ", bootstrapOrigins: " + JSON.stringify(bootstrapOrigins) +
  ", fallbackGateways: " + JSON.stringify(alternateGateways) +
  ", messagingRegistrar: " + JSON.stringify(registrar) +
  (contactSealPreviewOrigin ? ", contactSealPreviewOrigin: " + JSON.stringify(contactSealPreviewOrigin) : "") +
  " });\n",
);

if (!sourceHTML.includes("<!-- NULLADIT_IMPORT_MAP -->")) {
  throw new Error("index.html is missing the import map marker.");
}
const importMapTag =
  '<script type="importmap">\n' + JSON.stringify(importMap) + "\n</script>";
const html = sourceHTML.replace("<!-- NULLADIT_IMPORT_MAP -->", importMapTag);
await writeFile(path.join(output, "index.html"), html);
console.log("Built static native ESM site into " + output + " without a bundler.");
