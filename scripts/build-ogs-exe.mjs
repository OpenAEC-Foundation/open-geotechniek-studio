// Builds the stand-alone `ogs` program: the headless core (packages/core/src/cli.ts with the HTTP API
// and the MCP server) as one script inside a copy of the Node.js runtime, as a Node single executable
// application (https://nodejs.org/api/single-executable-applications.html). No native addons, no
// Node installation or repository needed to run it.
//
//   node scripts/build-ogs-exe.mjs                 ogs for this machine -> packages/core/dist-bin/
//   node scripts/build-ogs-exe.mjs --tauri         also as the Tauri sidecar apps/desktop/src-tauri/binaries/ogs-<target triple>
//   node scripts/build-ogs-exe.mjs --tauri --target universal-apple-darwin
//                                                  macOS: arm64 + x86_64 in one file (downloads the other Node runtime, checked against SHASUMS256)
//   node scripts/build-ogs-exe.mjs --smoke         run the smoke test on the built program
//
// Signing is left to the release workflow (the program is signed with the application).
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { common, manifest, requireFromApp, root as rootUrl, writeSchemas } from "./core-build-config.mjs";

const root = fileURLToPath(rootUrl);
const app = path.join(root, "apps/desktop");
const { build } = requireFromApp("esbuild");
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

const out = path.join(root, "packages/core/dist-bin");
const work = path.join(out, "work");
fs.mkdirSync(work, { recursive: true });

function hostTriple() {
  const r = spawnSync("rustc", ["-vV"], { encoding: "utf8" });
  const m = /host:\s*(\S+)/.exec(r.stdout ?? "");
  if (m) return m[1];
  const arch = { x64: "x86_64", arm64: "aarch64" }[process.arch];
  return { win32: `${arch}-pc-windows-msvc`, darwin: `${arch}-apple-darwin`, linux: `${arch}-unknown-linux-gnu` }[process.platform];
}
const target = option("--target") ?? hostTriple();
const exe = process.platform === "win32" ? ".exe" : "";

// 1. One CommonJS script with everything (Node SEA runs a single CommonJS file; only built-in modules can be required).
writeSchemas();
const node = common("node");
const script = path.join(work, "ogs.cjs");
await build({
  ...node,
  entryPoints: [path.join(root, "packages/core/src/cli.ts")],
  outfile: script,
  platform: "node",
  target: "node22",
  format: "cjs",
  plugins: [
    ...node.plugins,
    {
      // The CLI loads the server and the MCP server lazily from ./server.mjs and ./mcp.mjs; here they are bundled in.
      name: "ogs-sea-entries",
      setup(b) {
        b.onResolve({ filter: /^\.\/(server|mcp)\.mjs$/ }, (a) => ({ path: path.join(root, "packages/core/src", a.path.replace(/\.mjs$/, ".ts")) }));
      },
    },
  ],
  define: { ...node.define, "import.meta.url": "__ogs_import_meta_url" },
  banner: { js: "const __ogs_import_meta_url = require('url').pathToFileURL(process.execPath).href;" },
});

// 2. The blob, the runtime copy and the injection.
const seaConfig = path.join(work, "sea-config.json");
const blob = path.join(work, "ogs.blob");
fs.writeFileSync(seaConfig, JSON.stringify({ main: script, output: blob, disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false }));
execFileSync(process.execPath, ["--experimental-sea-config", seaConfig], { stdio: "inherit" });

const postject = path.join(app, "node_modules/postject/dist/cli.js");
if (!fs.existsSync(postject)) throw new Error("postject is missing: run npm ci in apps/desktop");
const inject = (binary, macho) => execFileSync(process.execPath, [postject, binary, "NODE_SEA_BLOB", blob, "--sentinel-fuse", "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2", ...(macho ? ["--macho-segment-name", "NODE_SEA"] : [])], { stdio: "inherit" });

async function download(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/** The official Node runtime for another macOS architecture, checked against the published checksums. */
async function nodeRuntime(arch) {
  const v = process.version, name = `node-${v}-darwin-${arch}`;
  const sums = (await download(`https://nodejs.org/dist/${v}/SHASUMS256.txt`)).toString("utf8");
  const tgz = await download(`https://nodejs.org/dist/${v}/${name}.tar.gz`);
  const expected = sums.split("\n").find((l) => l.endsWith(`  ${name}.tar.gz`))?.split(/\s+/)[0];
  const actual = crypto.createHash("sha256").update(tgz).digest("hex");
  if (!expected || expected !== actual) throw new Error(`Checksum of ${name}.tar.gz does not match SHASUMS256.txt`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ogs-node-"));
  fs.writeFileSync(path.join(dir, "node.tgz"), tgz);
  execFileSync("tar", ["-xzf", "node.tgz", `${name}/bin/node`], { cwd: dir });
  return path.join(dir, name, "bin", "node");
}

const binary = path.join(out, `ogs${exe}`);
fs.rmSync(binary, { force: true });
if (target === "universal-apple-darwin") {
  if (process.platform !== "darwin") throw new Error("A universal macOS program can only be built on macOS");
  const parts = [];
  for (const arch of ["arm64", "x64"]) {
    const part = path.join(work, `ogs-${arch}`);
    fs.copyFileSync(arch === process.arch ? process.execPath : await nodeRuntime(arch), part);
    fs.chmodSync(part, 0o755);
    execFileSync("codesign", ["--remove-signature", part]);
    inject(part, true);
    parts.push(part);
  }
  execFileSync("lipo", ["-create", ...parts, "-output", binary]);
  execFileSync("codesign", ["--sign", "-", "--force", binary]);
} else {
  fs.copyFileSync(process.execPath, binary);
  fs.chmodSync(binary, 0o755);
  if (process.platform === "darwin") execFileSync("codesign", ["--remove-signature", binary]);
  // Windows: the signature of node.exe becomes invalid by the injection; the release workflow signs the result.
  inject(binary, process.platform === "darwin");
  if (process.platform === "darwin") execFileSync("codesign", ["--sign", "-", "--force", binary]);
}
console.log(`Built ${path.relative(root, binary)} (${(fs.statSync(binary).size / 1024 / 1024).toFixed(1)} MB, Node ${process.version}, ogs ${manifest.version}, ${target})`);

// 3. As Tauri sidecar: bundle.externalBin "binaries/ogs" needs binaries/ogs-<target triple>[.exe].
if (flag("--tauri")) {
  const dir = path.join(app, "src-tauri/binaries");
  fs.mkdirSync(dir, { recursive: true });
  const sidecar = path.join(dir, `ogs-${target}${exe}`);
  fs.copyFileSync(binary, sidecar);
  fs.chmodSync(sidecar, 0o755);
  console.log(`Sidecar ${path.relative(root, sidecar)}`);
}

// 4. Smoke test: version, modules, compute and a PDF report, in a clean directory without Node on the path.
if (flag("--smoke")) {
  const { smoke } = await import(pathToFileURL(path.join(root, "scripts/smoke-ogs.mjs")).href);
  await smoke(binary);
}
