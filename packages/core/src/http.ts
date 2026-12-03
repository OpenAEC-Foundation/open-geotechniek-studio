import http from "node:http";
import { timingSafeEqual } from "node:crypto";
import { parseDocument, validateCpt, computeSettlement, computePad, validationOf, version } from "./index";
import { ApiError, PublicDataClient, bboxOf, broKind } from "./public-data";
import { openapi } from "./openapi";

async function jsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const receive = (chunk: Buffer) => {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) {
        req.off("data", receive);
        chunks.length = 0;
        reject(new ApiError(413, "INPUT_TOO_LARGE", "Maximum request size is 8 MiB"));
      } else chunks.push(chunk);
    };
    req.on("data", receive);
    req.once("error", reject);
    req.once("end", () => {
      try { resolve(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)))); }
      catch { reject(new ApiError(400, "INVALID_JSON", "Invalid JSON request body")); }
    });
  });
}

export function createApiServer(options: { token?: string; fetcher?: typeof fetch; upstreamTimeoutMs?: number } = {}) {
  const data = new PublicDataClient(options.fetcher, options.upstreamTimeoutMs);
  const server = http.createServer(async (req, res) => {
    const send = (status: number, value: unknown, xml = false) => {
      if (res.destroyed) return;
      res.writeHead(status, {
        "content-type": xml ? "application/xml; charset=utf-8" : "application/json; charset=utf-8",
        "cache-control": "no-store", "x-content-type-options": "nosniff",
        ...(status === 413 ? { Connection: "close" } : {}),
      });
      res.end(xml ? String(value) : JSON.stringify(value));
    };
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const path = url.pathname;
      if (req.method === "GET" && (path === "/health" || path === "/v1/health")) {
        send(200, { status: "ok", version }); return;
      }
      if (options.token) {
        const a = Buffer.from(req.headers.authorization ?? ""), b = Buffer.from(`Bearer ${options.token}`);
        if (a.length !== b.length || !timingSafeEqual(a, b)) {
          send(401, { error: "Unauthorised", code: "UNAUTHORISED" }); return;
        }
      }
      if (req.method === "GET" && (path === "/version" || path === "/v1/version")) {
        send(200, { version, api: 1 }); return;
      }
      if (req.method === "GET" && path === "/v1/openapi.json") { send(200, openapi); return; }
      if (req.method === "GET" && path === "/v1/pdok/search") {
        send(200, await data.pdokSearch(url.searchParams.get("q") ?? "", Number(url.searchParams.get("rows") ?? 10))); return;
      }
      const object = /^\/v1\/bro\/(cpt|bore)\/([^/]+)$/.exec(path);
      if (req.method === "GET" && object) {
        send(200, await data.broObject(broKind(object[1]), object[2]), true); return;
      }
      const operation = path.startsWith("/v1/") ? path.slice(3) : path;
      if (req.method !== "POST" || !["/parse", "/validate", "/settlement", "/pad-foundation", "/bro/search"].includes(operation)
        || operation === "/bro/search" && path !== "/v1/bro/search") {
        send(404, { error: "Unknown endpoint", code: "NOT_FOUND" }); return;
      }
      const body = await jsonBody(req);
      if (operation === "/validate") { send(200, validateCpt(body)); return; }
      if (operation === "/settlement" || operation === "/pad-foundation") {
        const result = operation === "/settlement"
          ? computeSettlement(body as Parameters<typeof computeSettlement>[0])
          : computePad(body as Parameters<typeof computePad>[0]);
        send(result.ok ? 200 : 422, result); return;
      }
      if (!body || typeof body !== "object" || Array.isArray(body))
        throw new ApiError(400, "INVALID_INPUT", "A JSON object is required");
      const input = body as Record<string, unknown>;
      if (operation === "/bro/search") {
        send(200, await data.broSearch(broKind(input.kind), bboxOf(input.bbox)), true); return;
      }
      const cpt = parseDocument(input.content as string, input.filename as string);
      send(200, { cpt, validation: validationOf(cpt) });
    } catch (error) {
      if (error instanceof ApiError) {
        send(error.status, { error: error.message, code: error.code,
          ...(error.upstreamStatus === undefined ? {} : { upstreamStatus: error.upstreamStatus }) });
      } else send(400, { error: error instanceof Error ? error.message : "Invalid request", code: "INVALID_INPUT" });
    }
  });
  server.requestTimeout = 30000;
  return server;
}
