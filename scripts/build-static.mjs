import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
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

  for (const [subpath, conditions] of Object.entries(metadata.exports)) {
    if (subpath.includes("*")) {
      throw new Error("Wildcard exports are not supported: " + packageName + " " + subpath);
    }
    const target = importTarget(conditions);
    if (!target || !target.startsWith("./esm/") || !target.endsWith(".js")) continue;
    const key = subpath === "." ? packageName : packageName + subpath.slice(1);
    importMap.imports[key] = "/vendor/" + packageName + "/" + target.slice(2);
  }

  if (!Object.keys(importMap.imports).some((key) =>
    key === packageName || key.startsWith(packageName + "/"))) {
    throw new Error("No importable ESM exports found for " + packageName + ".");
  }
}

const nodeURL = (process.env.NULLADIT_NODE_URL || "https://node.nulladit.org").trim();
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

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(path.join(root, "src"), path.join(output, "src"), { recursive: true });
await cp(path.join(root, "public"), output, { recursive: true, filter: (source) => !source.endsWith("nulladit-config.js") });
for (const packageName of Object.keys(packageFile.dependencies || {})) {
  const packageRoot = path.join(root, "node_modules", packageName);
  const targetRoot = path.join(output, "vendor", packageName);
  await cp(path.join(packageRoot, "esm"), path.join(targetRoot, "esm"), { recursive: true });
  await cp(path.join(packageRoot, "LICENSE"), path.join(targetRoot, "LICENSE"));
}
await cp(path.join(root, "nulladit-loon.png"), path.join(output, "nulladit-loon.png"));

const installerParts = (await readdir(path.join(root, "release-assets")))
  .filter(name => /^windows-0\.1\.15\.part\d+$/.test(name))
  .sort();
if (installerParts.length < 2) throw Error("Windows preview installer parts are missing.");
const installer = Buffer.concat(await Promise.all(installerParts.map(part =>
  readFile(path.join(root, "release-assets", part))
)));
const installerSHA256 = "b0af9ec1fc1e46674b3e73d696323f1d88a6aff0f28caecc76c2fcf6999e4e43";
if (createHash("sha256").update(installer).digest("hex") !== installerSHA256) {
  throw Error("Windows preview installer checksum mismatch.");
}
await mkdir(path.join(output, "downloads"), { recursive: true });
const installerPath = path.join(output, "downloads", "NULLADIT-0.1.15.exe");
await writeFile(installerPath, installer);
await writeFile(installerPath + ".sha256", installerSHA256 + "  NULLADIT-0.1.15.exe\n");

const registrar = process.env.NULLADIT_MESSAGING_REGISTRAR ?? '0x18918563bf8876db7951321ee5ef7318d8685706';
if (!/^0x[0-9a-fA-F]{40}$/.test(registrar)) throw Error('Invalid messaging registrar');
const configValue = JSON.stringify(nodeURL).replaceAll("<", "\\u003c");
await writeFile(
  path.join(output, "nulladit-config.js"),
  "window.NULLADIT_CONFIG = Object.freeze({ nodeUrl: " + configValue +
  ", bootstrapOrigins: " + JSON.stringify(bootstrapOrigins) +
  ", messagingRegistrar: " + JSON.stringify(registrar) + " });\n",
);

if (!sourceHTML.includes("<!-- NULLADIT_IMPORT_MAP -->")) {
  throw new Error("index.html is missing the import map marker.");
}
const importMapTag =
  '<script type="importmap">\n' + JSON.stringify(importMap) + "\n</script>";
const html = sourceHTML.replace("<!-- NULLADIT_IMPORT_MAP -->", importMapTag);
await writeFile(path.join(output, "index.html"), html);
const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  .filter(([, attributes]) => !/\bsrc\s*=/i.test(attributes));
const scriptHashes = inlineScripts.map(([, , body]) => {
  const digest = createHash("sha256").update(body.replace(/\r\n?/g, "\n")).digest("base64");
  return "'sha256-" + digest + "'";
});
const headersPath = path.join(output, "_headers");
const headersTemplate = await readFile(headersPath, "utf8");
if (!headersTemplate.includes("__SCRIPT_HASHES__")) {
  throw new Error("Static headers are missing the inline-script CSP hash placeholder.");
}
await writeFile(headersPath, headersTemplate.replace("__SCRIPT_HASHES__", scriptHashes.join(" ")));
console.log("Built static native ESM site into " + output + " without a bundler.");
