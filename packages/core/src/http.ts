import http from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { parseDocument, validateCpt, computeSettlement, computePad, validationOf, version } from "./index";
import { ApiError, PublicDataClient, bboxOf, broKind } from "./public-data";
import { openapi } from "./openapi";
import { answerMcp, runTool, toolList } from "./tools";

/** The shape every OpenAEC service uses for errors; `error` and `code` are the older names of the same. */
const CODES: Record<string, [string, string | null]> = {
  UNAUTHORISED: ["TOEGANG_GEWEIGERD", "Stuur de sleutel mee als Authorization: Bearer <sleutel>."],
  FORBIDDEN_ORIGIN: ["HERKOMST_GEWEIGERD", "Roep de dienst aan vanaf een server, niet vanaf een webpagina."],
  NOT_FOUND: ["ROUTE_ONBEKEND", "Zie /v1/openapi.json voor de adressen."],
  TOOL_ONBEKEND: ["TOOL_ONBEKEND", "Zie /v1/tools voor de tools."],
  METHOD_NOT_ALLOWED: ["METHODE_NIET_TOEGESTAAN", "Zie /v1/openapi.json voor de methode."],
  ARGUMENT_ONGELDIG: ["ARGUMENT_ONGELDIG", "Zie inputSchema van de tool in /v1/tools."],
  INVALID_INPUT: ["ARGUMENT_ONGELDIG", null],
  INVALID_JSON: ["LICHAAM_ONLEESBAAR", "Stuur geldige JSON in UTF-8."],
  INPUT_TOO_LARGE: ["LICHAAM_TE_GROOT", null],
  BUSY: ["DIENST_BEZET", "Probeer het over een paar seconden opnieuw."],
};
const failure = (error: ApiError) => {
  const [error_code, remedie] = CODES[error.code] ?? [error.code, null];
  return { error_code, melding: error.message, remedie, error: error.message, code: error.code, ...(error.upstreamStatus === undefined ? {} : { upstreamStatus: error.upstreamStatus }) };
};
const sha256 = (text: string) => createHash("sha256").update(text).digest();

async function jsonBody(req: http.IncomingMessage, maxBytes: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const receive = (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.off("data", receive);
        chunks.length = 0;
        reject(new ApiError(413, "INPUT_TOO_LARGE", `Maximum request size is ${maxBytes / 1024 / 1024} MiB`));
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

interface ApiOptions {
  token?: string;
  /** SHA-256 of the key in hex, so the service itself does not know the key. */
  tokenSha256?: string;
  fetcher?: typeof fetch;
  upstreamTimeoutMs?: number;
  maxBodyBytes?: number;
  /** Requests at the same time, apart from health; more get a 503. */
  maxConcurrent?: number;
}

export function createApiServer(options: ApiOptions = {}) {
  const data = new PublicDataClient(options.fetcher, options.upstreamTimeoutMs);
  const maxBytes = options.maxBodyBytes ?? 8 * 1024 * 1024;
  const key = options.tokenSha256 ? Buffer.from(options.tokenSha256, "hex") : options.token ? sha256(options.token) : null;
  let running = 0;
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
    let counted = false;
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const path = url.pathname;
      if (req.method === "GET" && (path === "/health" || path === "/v1/health")) {
        send(200, { status: "ok", name: "geotechniek-core", version }); return;
      }
      if (req.method === "GET" && path === "/v1/openapi.json") { send(200, openapi); return; }
      if (key) {
        const given = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "";
        if (!timingSafeEqual(sha256(given), key)) throw new ApiError(401, "UNAUTHORISED", "Unauthorised");
      }
      if (running >= (options.maxConcurrent ?? Infinity)) {
        res.setHeader("retry-after", "2");
        throw new ApiError(503, "BUSY", "Too many requests at the same time");
      }
      running++; counted = true;
      if (path === "/v1/tools" || path.startsWith("/v1/tools/") || path === "/mcp") {
        // Another web page must not be able to use a service on this computer.
        if (req.headers.origin) throw new ApiError(403, "FORBIDDEN_ORIGIN", "Requests from a web page are not accepted");
        if (req.method !== (path === "/v1/tools" ? "GET" : "POST")) throw new ApiError(405, "METHOD_NOT_ALLOWED", `${req.method} is not allowed here`);
        if (path === "/v1/tools") { send(200, { tools: toolList }); return; }
        const body = await jsonBody(req, maxBytes);
        if (path === "/mcp") {
          const answer = await answerMcp(body, data);
          if (answer) send(200, answer); else { res.writeHead(202); res.end(); }
          return;
        }
        send(200, await runTool(path.slice("/v1/tools/".length), body, data)); return;
      }
      if (req.method === "GET" && (path === "/version" || path === "/v1/version")) {
        send(200, { version, api: 1 }); return;
      }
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
        throw new ApiError(404, "NOT_FOUND", "Unknown endpoint");
      }
      const body = await jsonBody(req, maxBytes);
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
      const known = error instanceof ApiError ? error : new ApiError(400, "INVALID_INPUT", error instanceof Error ? error.message : "Invalid request");
      send(known.status, failure(known));
    } finally { if (counted) running--; }
  });
  server.requestTimeout = 30000;
  return server;
}
