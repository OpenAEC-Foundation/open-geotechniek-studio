// The DWG and DXF export for the browser: packages/dwg as WebAssembly, next to the code that loads it.
// `node scripts/build-dwg-wasm.mjs` builds it (needs the Rust target wasm32-unknown-unknown);
// `node scripts/build-dwg-wasm.mjs --check` says whether the file in the repository was built from these sources.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const crate = path.join(root, "packages/dwg");
const wasm = path.join(root, "apps/desktop/src/dwg/ogs-dwg.wasm");
const note = `${wasm}.sources`;

// Line endings differ per checkout; the sources are the same.
const hash = createHash("sha256");
for (const file of ["Cargo.toml", "Cargo.lock", ...readdirSync(path.join(crate, "src")).sort().map((name) => `src/${name}`)])
  hash.update(file).update(readFileSync(path.join(crate, file), "utf8").replace(/\r\n/g, "\n"));
const sources = hash.digest("hex");

if (process.argv.includes("--check")) {
  if (readFileSync(note, "utf8").trim() !== sources) {
    console.error("apps/desktop/src/dwg/ogs-dwg.wasm is older than packages/dwg: run node scripts/build-dwg-wasm.mjs");
    process.exit(1);
  }
  console.log("ogs-dwg.wasm was built from these sources");
} else {
  const built = spawnSync("cargo", ["build", "--release", "--locked", "--target", "wasm32-unknown-unknown"], { cwd: crate, stdio: "inherit" });
  if (built.status !== 0) process.exit(built.status ?? 1);
  const target = process.env.CARGO_TARGET_DIR ?? path.join(crate, "target");
  copyFileSync(path.join(target, "wasm32-unknown-unknown/release/ogs_dwg.wasm"), wasm);
  writeFileSync(note, `${sources}\n`);
  console.log(`ogs-dwg.wasm: ${readFileSync(wasm).length} bytes`);
}
