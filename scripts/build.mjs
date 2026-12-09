import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

async function bundleAssets(folder, prefix = "") {
  const definitions = [];
  for (const item of await readdir(folder, { withFileTypes: true })) {
    const file = folder + item.name;
    const route = prefix + "/" + item.name;
    if (item.isDirectory()) {
      definitions.push(...await bundleAssets(file + "/", route));
      continue;
    }
    const extension = item.name.slice(item.name.lastIndexOf("."));
    if (!types[extension]) throw new Error("Unsupported website asset " + file);
    const content = await readFile(file);
    const encoded = types[extension].includes("charset")
      ? JSON.stringify(content.toString("utf8"))
      : `Uint8Array.from(atob(${JSON.stringify(content.toString("base64"))}), (c) => c.charCodeAt(0))`;
    definitions.push(`${JSON.stringify(route)}: [${JSON.stringify(types[extension])}, ${encoded}]`);
  }
  return definitions;
}

await mkdir("dist/server", { recursive: true });
await mkdir("dist/.hosting", { recursive: true });
const assets = await bundleAssets("web/");
const worker = await readFile("server/worker.mjs", "utf8");
const pairing = await readFile("server/pairing.mjs", "utf8");
const arrangements = await readFile("web/arrangements.js", "utf8");
await writeFile("dist/server/index.js", worker.replace(
  'import { assets } from "./assets.mjs";',
  "const assets = {\n" + assets.join(",\n") + "\n};",
).replace(
  'import { ARRANGEMENTS, DEFAULT_SETTINGS, MAX_LAMPS, MIN_LAMPS } from "../web/arrangements.js";',
  arrangements.replace(/^export /gm, ""),
).replace(
  'import "./pairing.mjs";',
  pairing,
));
await cp(".hosting/hosting.json", "dist/.hosting/hosting.json");
const built = await import("../dist/server/index.js");
if (typeof built.default?.fetch !== "function") throw new Error("Worker export missing");
console.log("Built and validated the ceremony Worker");
