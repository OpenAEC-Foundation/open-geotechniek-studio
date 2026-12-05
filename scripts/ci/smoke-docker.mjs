// Smoke test of a running headless HTTP API (the Docker image, or `ogs serve`):
// auth, module list, default input from a CPT, compute, PDF report and a project report.
//   node scripts/ci/smoke-docker.mjs http://127.0.0.1:8788 <token>
import assert from "node:assert/strict";
import fs from "node:fs";

const [base, token] = process.argv.slice(2);
if (!base) throw new Error("usage: smoke-docker.mjs <base url> [token]");
const auth = token ? { authorization: `Bearer ${token}` } : {};
const post = (p, body) => fetch(new URL(p, base), { method: "POST", headers: { "content-type": "application/json", ...auth }, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) });
const pdf = (bytes) => { const t = Buffer.from(bytes).toString("latin1"); assert.ok(t.startsWith("%PDF-") && t.trimEnd().endsWith("%%EOF"), "PDF"); };
const gef = { content: fs.readFileSync(new URL("../../apps/desktop/src/calc/modules/pile-bearing-capacity/__fixtures__/121882_1.gef", import.meta.url), "latin1"), filename: "S1.gef" };

assert.equal((await fetch(new URL("/health", base))).status, 200);
if (token) assert.equal((await fetch(new URL("/version", base))).status, 401, "token required");
const modules = await (await fetch(new URL("/modules", base), { headers: auth })).json();
assert.ok(modules.length >= 10, "modules");
const input = { ...(await (await post("/modules/pile-bearing-capacity/default", { cpts: [gef] })).json()), nEd: 300, nEk: 230 };
const result = await (await post("/modules/pile-bearing-capacity/compute", { input, cpts: [gef] })).json();
assert.equal(result.ok, true, "compute");
const report = await post("/modules/pile-bearing-capacity/report", { input, cpts: [gef], lang: "en" });
assert.equal(report.status, 200, "report");
pdf(await report.arrayBuffer());
const project = await (await post("/project/save", { meta: { title: "Rooktest" }, cpts: [gef], calculations: [{ id: "paal", moduleId: "pile-bearing-capacity", name: "Paal", input }] })).text();
const reports = await (await post("/project/report", { project })).json();
assert.equal(reports.files.length, 2, "project report");
for (const f of reports.files) pdf(Buffer.from(f.base64, "base64"));
console.log(`HTTP smoke test passed: ${modules.length} modules, compute (governing u.c. ${result.governingUc?.toFixed(2)}), report, project report (${base})`);
