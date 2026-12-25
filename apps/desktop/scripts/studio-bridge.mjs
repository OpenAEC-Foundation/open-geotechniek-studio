// A bridge to the web version of Open Geotechniek Studio on this computer, for a program that
// steers it (an assistant, a script). The desktop app has geo-cli; the web version, as it
// runs in a browser or in a web frame of the BIM suite, has none. A page of the web version in
// development connects here and runs the commands of src/module/commands.json, as geo-cli does in the desktop app.
//
//   node scripts/studio-bridge.mjs            (listens on 127.0.0.1:3021)
//   GET  /status                              the pages connected
//   POST /call   {"tool": "document.inspect", "arguments": {...}}   gives a command in the page connected last
//
// Only the web version itself may connect: other websites open in the same browser are refused.
// /status and /call are for programs on this computer, not for web pages. Does the web version run
// at another address than port 3020, set OGS_BRIDGE_ORIGINS (addresses separated by commas).
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const PORT = Number(process.env.OGS_BRIDGE_PORT ?? 3021);
const ORIGINS = new Set((process.env.OGS_BRIDGE_ORIGINS ?? "http://localhost:3020,http://127.0.0.1:3020").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean));
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const PAGE_PATHS = new Set(["/events", "/result"]);
const pages = [];
const waiting = new Map();
const body = (request) => new Promise((resolve) => { const parts = []; request.on("data", (p) => parts.push(p)); request.on("end", () => resolve(Buffer.concat(parts).toString("utf8"))); });
const json = (response, status, value) => { response.writeHead(status, { "Content-Type": "application/json" }); response.end(JSON.stringify(value)); };

createServer(async (request, response) => {
  const path = (request.url ?? "").split("?")[0];
  const origin = request.headers.origin;
  // A browser always names the page's origin on these requests. The host check stops a website that
  // lets its own domain name point to this computer.
  const allowed = HOSTS.has(request.headers.host ?? "") && (PAGE_PATHS.has(path) ? ORIGINS.has(origin) : origin === undefined);
  response.setHeader("Vary", "Origin");
  if (!allowed) return json(response, 403, { error: "this address may not use the bridge" });
  if (origin) {
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (request.method === "OPTIONS") { response.writeHead(204); return response.end(); }
  if (request.method === "GET" && path === "/events") {
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    response.write(": connected\n\n");
    const page = { id: randomUUID(), response, since: new Date().toISOString() };
    pages.push(page);
    const beat = setInterval(() => response.write(": beat\n\n"), 20000);
    request.on("close", () => { clearInterval(beat); pages.splice(pages.indexOf(page), 1); });
    return;
  }
  if (request.method === "GET" && path === "/status") return json(response, 200, { pages: pages.map((p) => ({ id: p.id, since: p.since })) });
  if (request.method === "POST" && path === "/result") {
    const answer = JSON.parse(await body(request));
    waiting.get(answer.id)?.(answer);
    waiting.delete(answer.id);
    return json(response, 200, {});
  }
  if (request.method === "POST" && path === "/call") {
    const page = pages.at(-1);
    if (!page) return json(response, 503, { error: "no page of Open Geotechniek Studio is connected" });
    let call;
    try { call = JSON.parse(await body(request)); } catch { return json(response, 400, { error: "the call is not JSON" }); }
    const id = randomUUID();
    const answer = await new Promise((resolve) => {
      waiting.set(id, resolve);
      page.response.write(`data: ${JSON.stringify({ id, tool: call.tool, arguments: call.arguments ?? {} })}\n\n`);
      setTimeout(() => { if (waiting.delete(id)) resolve({ id, error: "the page did not answer in time" }); }, Number(call.timeoutMs ?? 180000));
    });
    return json(response, answer.error ? 500 : 200, answer);
  }
  json(response, 404, { error: "unknown" });
}).listen(PORT, "127.0.0.1", () => console.log(`studio bridge on http://127.0.0.1:${PORT}`));
