// A bridge to the web version of Open Geotechniek Studio on this computer, for a program that
// steers it (an assistant, a script). The desktop app has its MCP server; the web version, as it
// runs in a browser or in a web frame of the BIM suite, has none. A page of the web version in
// development connects here and runs what is asked through the same tools as the desktop app.
//
//   node scripts/studio-bridge.mjs            (listens on 127.0.0.1:3021)
//   GET  /status                              the pages connected
//   POST /call   {"tool": "...", "arguments": {...}}   runs a tool in the page connected last
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const PORT = Number(process.env.OGS_BRIDGE_PORT ?? 3021);
const pages = [];
const waiting = new Map();
const body = (request) => new Promise((resolve) => { const parts = []; request.on("data", (p) => parts.push(p)); request.on("end", () => resolve(Buffer.concat(parts).toString("utf8"))); });
const json = (response, status, value) => { response.writeHead(status, { "Content-Type": "application/json" }); response.end(JSON.stringify(value)); };

createServer(async (request, response) => {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (request.method === "OPTIONS") { response.writeHead(204); return response.end(); }
  const path = (request.url ?? "").split("?")[0];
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
