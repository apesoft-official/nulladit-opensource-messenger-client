import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "dist");
const sourceHTML = await readFile(path.join(root, "index.html"), "utf8");
const packageFile = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));

function importTarget(value) {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return null;
  for (const key of ["browser", "import", "default"]) {
    const resolved = importTarget(value[key]);
    if (resolved) return resolved;
  }
  return null;
}

const importMap = { imports: {} };
for (const packageName of Object.keys(packageFile.dependencies || {})) {
  const packageRoot = path.join(root, "node_modules", packageName);
  const metadata = JSON.parse(await readFile(path.join(packageRoot, "package.json"), "utf8"));
  const exports = metadata.exports;
  if (!exports || typeof exports !== "object") {
    throw new Error(`Dependency ${packageName} must declare explicit ESM exports.`);
  }
  for (const [subpath, conditions] of Object.entries(exports)) {
    if (subpath.includes("*")) {
      throw new Error(`Wildcard exports are not supported by the static import map: ${packageName} ${subpath}`);
    }
    const target = importTarget(conditions);
    if (!target || !target.startsWith("./") || !target.endsWith(".js")) continue;
    const key = subpath === "." ? packageName : packageName + subpath.slice(1);
    importMap.imports[key] = `/vendor/${packageName}/${target.slice(2)}`;
  }
  if (!importMap.imports[packageName + "/"]) {
    throw new Error(`No explicit ESM export map found for ${packageName}.`);
  }
}

const nodeURL = (process.env.NULLADIT_NODE_URL || "https://node.nulladit.org").trim();
const parsedNode = new URL(nodeURL);
if (parsedNode.protocol !== "https:" || parsedNode.username || parsedNode.password ||
    parsedNode.search || parsedNode.hash) {
  throw new Error("NULLADIT_NODE_URL must be a clean HTTPS origin.");
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(path.join(root, "src"), path.join(output, "src"), { recursive: true });
await cp(path.join(root, "nulladit-loon.png"), path.join(output, "nulladit-loon.png"));
for (const packageName of Object.keys(packageFile.dependencies || {})) {
  const from = path.join(root, "node_modules", packageName);
  const to = path.join(output, "vendor", packageName);
  await cp(from, to, {
    recursive: true,
    filter: (source) => !source.endsWith(".map") &&
      !source.endsWith(".d.ts") && !source.endsWith(".d.ts.map"),
  });
}
const configValue = JSON.stringify(nodeURL).replaceAll("<", "\\u003c");
await writeFile(
  path.join(output, "nulladit-config.js"),
  `window.NULLADIT_CONFIG = Object.freeze({ nodeUrl: ${configValue} });\\n`,
);
const importMapTag = `<script type="importmap">\\n${JSON.stringify(importMap)}\\n</script>`;
if (!sourceHTML.includes("<!-- NULLADIT_IMPORT_MAP -->")) {
  throw new Error("index.html is missing the import map marker.");
}
const html = sourceHTML
  .replace("<!-- NULLADIT_IMPORT_MAP -->", importMapTag)
  .replace("</body>", '<script src="/nulladit-config.js"></script>\\n<script type="module" src="/src/main.js"></script>\\n</body>')
  .replace(/\\s*<script type="module" src="\\/src\\/main\\.js"><\\/script>/, "");
await writeFile(path.join(output, "index.html"), html);
console.log(`Built static native ESM site into ${output} without a bundler.`);
