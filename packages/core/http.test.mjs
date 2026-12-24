import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createApiServer } from "./dist/http.mjs";
import { PublicDataClient } from "./dist/public-data.mjs";

const headers = { authorization: "Bearer fixture-token", "content-type": "application/json" };
const xml = '<?xml version="1.0"?><dispatchResponse><source>fixture</source></dispatchResponse>';
const bbox = { min_lat: 51.9, min_lon: 4.6, max_lat: 52, max_lon: 4.7 };
async function listen(t, server) {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return `http://127.0.0.1:${server.address().port}`;
}
async function fixture(t, fetcher, upstreamTimeoutMs) {
  const base = await listen(t, createApiServer({ token: "fixture-token", fetcher, upstreamTimeoutMs }));
  return {
    get: path => fetch(base + path, { headers }),
    post: (path, body) => fetch(base + path, { method: "POST", headers, body: JSON.stringify(body) }),
    base,
  };
}
test("v1 retains legacy results, public health, auth and an internally resolvable OpenAPI contract", async t => {
  const api = await fixture(t, () => { throw new Error("Unexpected network request"); });
  for (const path of ["/health", "/v1/health"]) assert.equal((await fetch(api.base + path)).status, 200);
  for (const path of ["/v1/version", "/v1/tools", "/v1/pdok/search?q=test", "/v1/bro/cpt/CPT000000036564"])
    assert.equal((await fetch(api.base + path)).status, 401);
  assert.deepEqual(await (await api.get("/version")).json(), await (await api.get("/v1/version")).json());
  const input = { thicknessM: 2, stressIncreaseKpa: 50, constrainedModulusMpa: 5 };
  assert.deepEqual(await (await api.post("/v1/settlement", input)).json(), await (await api.post("/settlement", input)).json());
  const content = "#GEFID=1,0,0\n#TESTID=API\n#COLUMN=2\n#COLUMNINFO=1,m,length,1\n#COLUMNINFO=2,MPa,qc,2\n#EOH=\n1 2";
  const parsed = await (await api.post("/v1/parse", { content, filename: "test.gef" })).json();
  assert.equal(parsed.cpt.id, "API");
  assert.deepEqual(await (await api.post("/parse", { content, filename: "test.gef" })).json(), parsed);
  assert.equal((await (await api.post("/v1/validate", parsed.cpt)).json()).valid, true);
  assert.equal((await api.get("/v2/version")).status, 404);
  assert.equal((await api.post("/v1/settlement", { ...input, constrainedModulusMpa: 0 })).status, 422);
  const spec = await (await api.get("/v1/openapi.json")).json();
  assert.equal(spec.openapi, "3.0.3");
  assert.deepEqual(spec.paths["/health"].get.security, []);
  for (const path of ["/v1/parse", "/v1/validate", "/v1/pad-foundation", "/v1/settlement", "/v1/bro/search", "/v1/bro/cpt/{id}", "/v1/bro/bore/{id}", "/v1/pdok/search"])
    assert.ok(spec.paths[path], path);
  const ids = [];
  function walk(value) {
    if (!value || typeof value !== "object") return;
    if (value.$ref) {
      assert.match(value.$ref, /^#\//);
      assert.ok(value.$ref.slice(2).split("/").reduce((v, k) => v?.[k], spec), value.$ref);
    }
    if (value.operationId) ids.push(value.operationId);
    Object.values(value).forEach(walk);
  }
  walk(spec);
  assert.equal(new Set(ids).size, ids.length);
});

test("tools and MCP share one list, check their input and use the common error shape", async t => {
  const key = "service-key";
  const base = await listen(t, createApiServer({ tokenSha256: createHash("sha256").update(key).digest("hex"), maxConcurrent: 2, maxBodyBytes: 2 * 1024 * 1024,
    fetcher: async () => { await new Promise((resolve) => setTimeout(resolve, 150)); return Response.json({ response: { docs: [] } }); } }));
  const auth = { authorization: `Bearer ${key}`, "content-type": "application/json" };
  const post = (path, body, extra = {}) => fetch(base + path, { method: "POST", headers: { ...auth, ...extra }, body: JSON.stringify(body) });
  assert.equal((await fetch(base + "/v1/openapi.json")).status, 200);
  assert.equal((await fetch(base + "/v1/tools", { headers: { authorization: "Bearer other" } })).status, 401);
  const { tools } = await (await fetch(base + "/v1/tools", { headers: auth })).json();
  assert.deepEqual(tools.map((tool) => tool.name), ["parse_gef", "validate_cpt", "analyze_layers", "settlement", "pad_foundation", "bro_search", "bro_object", "pdok_search"]);
  assert.ok(tools.every((tool) => tool.annotations.readOnlyHint));
  const input = { thicknessM: 2, stressIncreaseKpa: 50, constrainedModulusMpa: 5 };
  assert.equal((await (await post("/v1/tools/settlement", input)).json()).settlementMm, 20);
  for (const [path, body, status, code] of [
    ["/v1/tools/settlement", { thicknessM: 2 }, 422, "ARGUMENT_ONGELDIG"], ["/v1/tools/settlement", { ...input, thicknessM: "2" }, 422, "ARGUMENT_ONGELDIG"],
    ["/v1/tools/settlement", { ...input, extra: 1 }, 422, "ARGUMENT_ONGELDIG"], ["/v1/tools/bro_object", { id: "https://example.com" }, 422, "ARGUMENT_ONGELDIG"],
    ["/v1/tools/parse_gef", { content: "?", filename: "a.txt" }, 422, "TOOL_MISLUKT"], ["/v1/tools/unknown", {}, 404, "TOOL_ONBEKEND"], ["/v1/nothing", {}, 404, "ROUTE_ONBEKEND"],
    ["/v1/tools/parse_gef", { content: "x".repeat(2 * 1024 * 1024), filename: "a" }, 413, "LICHAAM_TE_GROOT"],
  ]) {
    const reply = await post(path, body);
    assert.equal(reply.status, status, path);
    const error = await reply.json();
    assert.equal(error.error_code, code);
    assert.ok(error.melding && "remedie" in error);
  }
  assert.equal((await post("/mcp", {}, { origin: "https://example.com" })).status, 403);
  assert.equal((await fetch(base + "/mcp", { headers: auth })).status, 405);
  const rpc = async (method, params, id = 1) => (await post("/mcp", { jsonrpc: "2.0", id, method, params })).json();
  assert.equal((await rpc("initialize", { protocolVersion: "2025-06-18" })).result.protocolVersion, "2025-06-18");
  assert.equal((await post("/mcp", { jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  assert.deepEqual((await rpc("tools/list")).result.tools, tools);
  assert.equal(JSON.parse((await rpc("tools/call", { name: "settlement", arguments: input })).result.content[0].text).settlementMm, 20);
  assert.equal((await rpc("tools/call", { name: "settlement", arguments: {} })).result.isError, true);
  const replies = await Promise.all([1, 2, 3].map(() => post("/v1/tools/pdok_search", { q: "Rotterdam" })));
  assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 200, 503]);
  assert.equal((await post("/v1/tools/pdok_search", { q: "Rotterdam" })).status, 200, "a finished request makes room");
});

test("BRO object/search requests and PDOK search use fixed services and preserve source responses", async t => {
  const calls = [];
  const api = await fixture(t, async (url, init) => {
    calls.push({ url: new URL(url), init });
    if (url.hostname === "api.pdok.nl") return Response.json({ response: { docs: [{ id: "location" }] } });
    return new Response(xml, { headers: { "content-type": "application/xml;charset=UTF-8" } });
  });
  assert.equal(await (await api.get("/v1/bro/cpt/CPT000000036564")).text(), xml);
  assert.equal(calls[0].url.href, "https://publiek.broservices.nl/sr/cpt/v1/objects/CPT000000036564");
  assert.equal(calls[0].init.redirect, "error");
  assert.equal(calls[0].init.headers.authorization, undefined);
  assert.equal(await (await api.get("/v1/bro/bore/BHR000000123456")).text(), xml);
  assert.equal(calls[1].url.pathname, "/sr/bhrgt/v2/objects/BHR000000123456");
  for (const kind of ["cpt", "bore"]) {
    assert.equal(await (await api.post("/v1/bro/search", { kind, bbox })).text(), xml);
    const request = calls.at(-1);
    assert.equal(request.init.method, "POST");
    assert.deepEqual(JSON.parse(request.init.body).area.boundingBox, { lowerCorner: { lat: 51.9, lon: 4.6 }, upperCorner: { lat: 52, lon: 4.7 } });
    assert.equal(JSON.parse(request.init.body).registrationPeriod.endDate, new Date().toISOString().slice(0, 10));
  }
  assert.deepEqual(await (await api.get("/v1/pdok/search?q=Rotterdam%26rows%3D999&rows=2")).json(), { response: { docs: [{ id: "location" }] } });
  assert.equal(calls.at(-1).url.searchParams.get("q"), "Rotterdam&rows=999");
  assert.equal(calls.at(-1).url.searchParams.get("rows"), "2");
});

test("invalid identifiers, coordinates and query limits fail before any upstream request", async t => {
  const api = await fixture(t, () => assert.fail("Invalid input must not reach an upstream service"));
  for (const path of ["/v1/bro/cpt/BHR000000123456", "/v1/bro/cpt/https%3A%2F%2Fexample.com", "/v1/bro/bore/..%2Fprivate", "/v1/pdok/search?q=", "/v1/pdok/search?q=x&rows=51", "/v1/pdok/search?q=x&rows=1.5"])
    assert.equal((await api.get(path)).status, 400, path);
  for (const body of [null, [], { kind: "unknown", bbox }, { kind: "cpt", bbox: { ...bbox, min_lat: 100 } }, { kind: "bore", bbox: { ...bbox, min_lon: 6 } }, { kind: "cpt", bbox: { ...bbox, min_lat: "51.9" } }])
    assert.equal((await api.post("/v1/bro/search", body)).status, 400);
  const response = await fetch(api.base + "/v1/parse", { method: "POST", headers, body: "not JSON" });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "INVALID_JSON");
  const invalidUtf8 = await fetch(api.base + "/v1/parse", { method: "POST", headers, body: Buffer.from([0x22, 0xff, 0x22]) });
  assert.equal(invalidUtf8.status, 400, "Invalid UTF-8 must not silently alter source content");
  const big = await api.post("/v1/parse", { content: "x".repeat(8 * 1024 * 1024), filename: "big.gef" });
  assert.equal(big.status, 413);
  assert.equal((await big.json()).code, "INPUT_TOO_LARGE");
});

test("upstream HTTP/network/format errors are bounded and do not disclose the upstream body", async t => {
  for (const [fetcher, path, code] of [
    [async () => new Response("secret upstream details", { status: 503 }), "/v1/bro/cpt/CPT000000036564", "UPSTREAM_HTTP"],
    [async () => { throw new Error("sensitive proxy address"); }, "/v1/bro/cpt/CPT000000036564", "UPSTREAM_NETWORK"],
    [async () => new Response("<html>not XML</html>", { headers: { "content-type": "text/html" } }), "/v1/bro/cpt/CPT000000036564", "UPSTREAM_FORMAT"],
    [async () => new Response("invalid JSON", { headers: { "content-type": "application/json" } }), "/v1/pdok/search?q=x", "UPSTREAM_FORMAT"],
  ]) {
    const api = await fixture(t, fetcher);
    const reply = await api.get(path);
    assert.equal(reply.status, 502);
    const body = await reply.json();
    assert.equal(body.code, code);
    assert.doesNotMatch(body.error, /secret|sensitive/);
    if (code === "UPSTREAM_HTTP") assert.equal(body.upstreamStatus, 503);
  }
  const data = new PublicDataClient(async () => new Response(xml, { headers: { "content-type": "application/xml" } }), 1000, 8);
  await assert.rejects(() => data.broObject("cpt", "CPT000000036564"), { code: "UPSTREAM_TOO_LARGE", status: 502 });
});

test("timeouts cover both response headers and a stalled response body", async t => {
  for (const bodyStarted of [false, true]) {
    const upstream = await listen(t, http.createServer((_req, res) => {
      if (bodyStarted) { res.writeHead(200, { "content-type": "application/xml" }); res.write("<xml>"); }
    }));
    const api = await fixture(t, (_url, init) => fetch(upstream, init), 50);
    const reply = await api.get("/v1/bro/cpt/CPT000000036564");
    assert.equal(reply.status, 504);
    assert.equal((await reply.json()).code, "UPSTREAM_TIMEOUT");
  }
});

test("CLI refuses remote unauthenticated binds and invalid upstream timeouts", () => {
  for (const env of [{ OGS_HOST: "0.0.0.0", OGS_API_TOKEN: "" }, { OGS_UPSTREAM_TIMEOUT_MS: "0" }, { OGS_UPSTREAM_TIMEOUT_MS: "NaN" }, { API_KEY_SHA256: "not-a-hash" }, { OGS_MAX_CONCURRENT: "0" }]) {
    const child = spawnSync(process.execPath, ["dist/server.mjs"], { cwd: new URL(".", import.meta.url), env: { ...process.env, ...env }, timeout: 5000 });
    assert.notEqual(child.status, 0);
    assert.match(child.stderr.toString(), /OGS_API_TOKEN|OGS_UPSTREAM_TIMEOUT_MS|API_KEY_SHA256|OGS_MAX_CONCURRENT/);
  }
});
