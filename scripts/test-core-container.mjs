/** Run against a locally loaded image; never publishes or contacts public data services. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const image = process.argv[2];
const platform = process.argv[3] ?? "linux/amd64";
if (!image) throw new Error("Usage: node scripts/test-core-container.mjs IMAGE [PLATFORM]");
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", timeout: 30000 }).trim();
const token = randomUUID();
const id = docker("run", "--detach", "--platform", platform, "--read-only", "--tmpfs", "/tmp", "--memory", "1g", "--cpus", "2",
  "--env", `API_KEY_SHA256=${createHash("sha256").update(token).digest("hex")}`,
  "--publish", "127.0.0.1::8788", image);
try {
  const inspect = () => JSON.parse(docker("inspect", id))[0];
  const config = inspect();
  assert.equal(config.Config.User, "node", "The service must not run as root");
  const port = config.NetworkSettings.Ports["8788/tcp"][0].HostPort;
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 90000;
  while (inspect().State.Health?.Status !== "healthy") {
    if (!inspect().State.Running || Date.now() > deadline) throw new Error("Container did not become healthy");
    await delay(1000);
  }
  assert.equal((await fetch(base + "/health")).status, 200);
  assert.equal((await fetch(base + "/v1/version")).status, 401);
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  assert.equal((await (await fetch(base + "/v1/version", { headers })).json()).api, 1);
  assert.equal((await (await fetch(base + "/v1/openapi.json")).json()).openapi, "3.0.3");
  const result = await fetch(base + "/v1/settlement", { method: "POST", headers, body: JSON.stringify({
    thicknessM: 2, stressIncreaseKpa: 50, constrainedModulusMpa: 5,
  }) });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).settlementMm, 20);
  const tool = await fetch(base + "/v1/tools/settlement", { method: "POST", headers, body: "{}" });
  assert.equal(tool.status, 422);
  assert.equal((await tool.json()).error_code, "ARGUMENT_ONGELDIG");
  const mcp = await fetch(base + "/mcp", { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
  assert.ok((await mcp.json()).result.tools.length);
  console.log(`Container ${platform}: health, non-root read-only runtime, bearer auth, v1/OpenAPI and calculation passed`);
} finally { docker("rm", "--force", id); }
