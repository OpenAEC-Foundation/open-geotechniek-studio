// Smoke test of a built `ogs` program (stand-alone, or through `open-geo-studio --headless`):
// version, module list, compute, a PDF report, a project, and the MCP server. It runs the program
// in an empty directory with an empty PATH, so it cannot lean on a Node installation or the repository.
//
//   node scripts/smoke-ogs.mjs <path to ogs[.exe]> [extra args before each command, e.g. --headless]
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const fixture = path.join(root, "apps/desktop/src/calc/modules/pile-bearing-capacity/__fixtures__/121882_1.gef");

export async function smoke(binary, prefix = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ogs-smoke-"));
  const env = { PATH: "", SystemRoot: process.env.SystemRoot ?? "", TEMP: dir, TMP: dir, HOME: dir };
  const ogs = (...args) => {
    const r = spawnSync(binary, [...prefix, ...args], { cwd: dir, env, encoding: "utf8", timeout: 180000 });
    if (r.error) throw r.error;
    return r;
  };
  const must = (r, what) => { if (r.status !== 0) throw new Error(`${what} failed (${r.status}): ${r.stderr || r.stdout}`); return r; };
  const pdf = (file) => { const t = fs.readFileSync(file).toString("latin1"); if (!t.startsWith("%PDF-") || !t.trimEnd().endsWith("%%EOF")) throw new Error(`${file} is not a PDF`); return (t.match(/\/Type \/Page\b/g) ?? []).length; };
  fs.copyFileSync(fixture, path.join(dir, "S1.gef"));

  const version = must(ogs("--version"), "version").stdout.trim();
  const modules = JSON.parse(must(ogs("modules", "--json"), "modules").stdout);
  if (modules.length < 10) throw new Error(`only ${modules.length} modules`);
  must(ogs("default", "pile-bearing-capacity", "--cpt", "S1.gef", "-o", "input.json"), "default");
  const input = JSON.parse(fs.readFileSync(path.join(dir, "input.json"), "utf8"));
  fs.writeFileSync(path.join(dir, "input.json"), JSON.stringify({ ...input, nEd: 300, nEk: 230 }));
  const result = JSON.parse(must(ogs("compute", "pile-bearing-capacity", "input.json", "--cpt", "S1.gef"), "compute").stdout);
  if (!result.ok || !result.checks.length) throw new Error("compute gave no result");
  must(ogs("report", "pile-bearing-capacity", "input.json", "--cpt", "S1.gef", "-o", "paal.pdf", "--lang", "en"), "report");
  const pages = pdf(path.join(dir, "paal.pdf"));
  must(ogs("cpt-report", "S1.gef", "-o", "sondering.pdf"), "cpt-report");
  pdf(path.join(dir, "sondering.pdf"));
  fs.writeFileSync(path.join(dir, "calc.json"), JSON.stringify({ id: "paal", moduleId: "pile-bearing-capacity", name: "Paal", input: { ...input, nEd: 300, nEk: 230 } }));
  must(ogs("project", "new", "--title", "Rooktest", "--cpt", "S1.gef", "--calc", "calc.json", "-o", "p.ifcgeo"), "project new");
  must(ogs("project", "report", "p.ifcgeo", "-o", "rapporten"), "project report");
  const reports = fs.readdirSync(path.join(dir, "rapporten"));
  if (reports.length !== 2) throw new Error(`project report gave ${reports.join(", ")}`);

  // MCP over stdio: initialize, list the tools, compute.
  const child = spawn(binary, [...prefix, "mcp"], { cwd: dir, env, stdio: ["pipe", "pipe", "pipe"] });
  const replies = new Map();
  let buffer = "";
  child.stdout.on("data", (b) => { buffer += b; let at; while ((at = buffer.indexOf("\n")) >= 0) { const v = JSON.parse(buffer.slice(0, at)); buffer = buffer.slice(at + 1); replies.get(v.id)?.(v); } });
  const call = (id, method, params) => new Promise((resolve, reject) => { const t = setTimeout(() => reject(new Error(`MCP ${method}: no answer`)), 60000); replies.set(id, (v) => { clearTimeout(t); resolve(v); }); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
  try {
    await call(1, "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "smoke", version: "1" } });
    const tools = (await call(2, "tools/list", {})).result.tools.map((t) => t.name);
    for (const name of ["compute_module", "module_report", "project_compute", "read_file"]) if (!tools.includes(name)) throw new Error(`MCP tool ${name} missing`);
    const r = (await call(3, "tools/call", { name: "compute_module", arguments: { moduleId: "settlement", input: { thicknessM: 2, stressIncreaseKpa: 50, constrainedModulusMpa: 5 } } })).result;
    if (r.isError) throw new Error(`MCP compute: ${r.content[0].text}`);
  } finally {
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.stdin.end();
    child.kill();
    await exited;
  }

  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a virus scanner may still hold a file; the directory is temporary */ }
  console.log(`Smoke test passed: ogs ${version}, ${modules.length} modules, compute, report (${pages} pages), CPT report, project, MCP (${binary}${prefix.length ? " " + prefix.join(" ") : ""})`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [binary, ...prefix] = process.argv.slice(2);
  if (!binary) { console.error("usage: node scripts/smoke-ogs.mjs <ogs[.exe]> [prefix args]"); process.exit(2); }
  smoke(path.resolve(binary), prefix).catch((e) => { console.error(e.message); process.exit(1); });
}
