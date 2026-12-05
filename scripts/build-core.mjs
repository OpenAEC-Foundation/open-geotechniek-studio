// Builds the headless core (packages/core/dist): library for Node and the browser, HTTP server,
// MCP server, CLI, OpenAPI description and the input schemas. The stand-alone `ogs` program is
// built from the same sources by build-ogs-exe.mjs.
import fs from "node:fs";
import path from "node:path";
import { common, corePath, manifest, requireFromApp, root, writeSchemas } from "./core-build-config.mjs";

const { build } = requireFromApp("esbuild");

// 1. Input schemas from the TypeScript types of the modules.
const schemaFile = writeSchemas();

const src = (entry) => corePath(`src/${entry}.ts`);
const dist = (file) => corePath(`dist/${file}`);

// The server, MCP server and CLI load the library from ./index.mjs instead of bundling it again.
const shared = {
  name: "ogs-shared",
  setup(b) {
    b.onResolve({ filter: /^\.\/(index|server\.mjs|mcp\.mjs)$/ }, (a) =>
      a.importer.includes(`${path.sep}packages${path.sep}core${path.sep}src${path.sep}`) ? { path: a.path === "./index" ? "./index.mjs" : a.path, external: true } : undefined);
  },
};
// 2. Node: library, HTTP server, MCP server and CLI.
const node = common("node");
await build({ ...node, entryPoints: [src("index")], outfile: dist("index.mjs"), platform: "node", target: "node22" });
for (const entry of ["server", "mcp", "cli"])
  await build({ ...node, plugins: [...node.plugins, shared], entryPoints: [src(entry)], outfile: dist(`${entry}.mjs`), platform: "node", target: "node22",
    banner: entry === "cli" ? { js: "#!/usr/bin/env node" } : undefined });
// 3. Browser / webview: the same library without Node built-ins.
const browser = await build({ ...common("browser"), entryPoints: [src("index")], outfile: dist("browser.mjs"), platform: "browser", target: "es2022", metafile: true });
const nodeOnly = Object.values(browser.metafile.outputs).flatMap((o) => o.imports).filter((i) => i.external && /^node:|^(fs|path|http|crypto|child_process)$/.test(i.path));
if (nodeOnly.length) throw new Error(`Browser build imports Node built-ins: ${nodeOnly.map((i) => i.path).join(", ")}`);

// 4. OpenAPI description and JSON schemas next to the code.
const { openApi } = await import(`${new URL("packages/core/dist/index.mjs", root)}?t=${Date.now()}`);
fs.writeFileSync(dist("openapi.json"), JSON.stringify(openApi(), null, 2) + "\n");
fs.copyFileSync(schemaFile, dist("schemas.json"));
fs.copyFileSync(src("public").replace(/\.ts$/, ".d.ts"), dist("index.d.ts"));
console.log(`Built headless core ${manifest.version}`);
