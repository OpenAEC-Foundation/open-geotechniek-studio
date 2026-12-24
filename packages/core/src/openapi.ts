import { version } from "./index";
import { tools } from "./tools";

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: object) => ({ "application/json": { schema } });
const body = (schema: object) => ({ required: true, content: json(schema) });
const response = (description: string, schema: object) => ({ description, content: json(schema) });
const errors = {
  "400": response("Invalid JSON or input", ref("Error")),
  "401": response("Missing or invalid bearer token", ref("Error")),
  "413": response("Request body exceeds the limit of this service", ref("Error")),
};
const upstreamErrors = {
  "502": response("Upstream HTTP, network, format or size error; upstreamStatus is present for HTTP errors", ref("Error")),
  "504": response("Upstream request or response body timed out", ref("Error")),
};
const xmlResponse = { description: "Unmodified BRO dispatch XML, including source metadata and any BRO rejection/limit information. No automatic pagination or interpretation.",
  content: { "application/xml": { schema: { type: "string" } } } };
const numberObject = (properties: Record<string, object>) => ({ type: "object", required: Object.keys(properties), properties });
const positive = { type: "number", exclusiveMinimum: true, minimum: 0 };
const nonnegative = { type: "number", minimum: 0 };

/** JSON Schema 2020-12 has a number for exclusiveMinimum, OpenAPI 3.0 a boolean. */
const asOpenApi = (schema: object): object => JSON.parse(JSON.stringify(schema), (_key, value) =>
  value && typeof value === "object" && typeof value.exclusiveMinimum === "number" ? { ...value, minimum: value.exclusiveMinimum, exclusiveMinimum: true } : value);

export const openapi = {
  openapi: "3.0.3",
  info: { title: "Open Geotechniek Core API", version, description:
    "Stateless API v1. All calculations are concept calculations using explicit inputs; no normative approval is implied. Reads public data and performs calculations only: no Docs writes or persistent storage. Root calculation/version paths remain compatibility aliases. Bearer authentication is optional on loopback and mandatory when the CLI binds outside loopback." },
  servers: [{ url: "/" }],
  security: [{ bearerAuth: [] }],
  paths: {
    "/health": { get: { operationId: "health", security: [], responses: { "200": response("Process is running", ref("Health")) } } },
    "/v1/health": { get: { operationId: "healthV1", security: [], responses: { "200": response("Process is running", ref("Health")) } } },
    "/v1/version": { get: { operationId: "version", responses: { "200": response("Release and API version", { type: "object", required: ["version", "api"], properties: { version: { type: "string" }, api: { type: "integer", enum: [1] } } }), "401": errors[401] } } },
    "/v1/openapi.json": { get: { operationId: "openapi", security: [], responses: { "200": response("This OpenAPI document", { type: "object" }), "401": errors[401] } } },
    "/v1/parse": { post: { operationId: "parse", requestBody: body({ type: "object", required: ["content", "filename"], properties: { content: { type: "string" }, filename: { type: "string" } } }),
      responses: { "200": response("Parsed GEF or CPT JSON snapshot; validation preserves recovery diagnostics", { type: "object", required: ["cpt", "validation"], properties: { cpt: ref("Cpt"), validation: { type: "object" } } }), ...errors } } },
    "/v1/validate": { post: { operationId: "validate", requestBody: body({ description: "Any JSON value to validate against the CPT snapshot contract." }), responses: {
      "200": response("Structural validation; invalid snapshots return valid:false", { type: "object", required: ["valid", "errors"], properties: { valid: { type: "boolean" }, errors: { type: "array", items: { type: "string" } } } }), ...errors } } },
    "/v1/settlement": { post: { operationId: "settlement", requestBody: body(ref("SettlementInput")), responses: {
      "200": response("Concept constant-modulus settlement", { type: "object", required: ["ok", "settlementMm", "strain", "warning"], properties: { ok: { type: "boolean", enum: [true] }, settlementMm: { type: "number" }, strain: { type: "number" }, warning: { type: "string", nullable: true } } }),
      "422": response("Input outside the calculation model", ref("CalculationError")), ...errors } } },
    "/v1/pad-foundation": { post: { operationId: "padFoundation", requestBody: body(ref("PadInput")), responses: {
      "200": response("Concept drained Annex D resistance, explicit design values; full intermediate results retained", { type: "object", required: ["ok", "resistanceKn", "utilization", "passes"], properties: { ok: { type: "boolean", enum: [true] }, resistanceKn: { type: "number" }, utilization: { type: "number" }, passes: { type: "boolean" } }, additionalProperties: true }),
      "422": response("Input outside the calculation model", ref("CalculationError")), ...errors } } },
    "/v1/bro/search": { post: { operationId: "broSearch", requestBody: body({ type: "object", required: ["kind", "bbox"], properties: { kind: { type: "string", enum: ["cpt", "bore"] }, bbox: ref("Bbox") } }),
      responses: { "200": xmlResponse, ...errors, ...upstreamErrors } } },
    ...Object.fromEntries((["cpt", "bore"] as const).map(kind => [`/v1/bro/${kind}/{id}`, { get: {
      operationId: kind === "cpt" ? "broCpt" : "broBore",
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", pattern: kind === "cpt" ? "^CPT[0-9]{12}$" : "^BHR[0-9]{12}$" } }],
      responses: { "200": xmlResponse, "400": errors[400], "401": errors[401], ...upstreamErrors },
    } }])),
    "/v1/pdok/search": { get: { operationId: "pdokSearch", description: "PDOK Locatieserver free search, using a fixed server-side endpoint.", parameters: [
      { name: "q", in: "query", required: true, schema: { type: "string", minLength: 1, maxLength: 200 } },
      { name: "rows", in: "query", schema: { type: "integer", default: 10, minimum: 1, maximum: 50 } },
    ], responses: { "200": response("PDOK JSON response, unchanged", { type: "object" }), "400": errors[400], "401": errors[401], ...upstreamErrors } } },
    "/v1/tools": { get: { operationId: "tools", responses: { "200": response("Every tool with its input", { type: "object", required: ["tools"], properties: { tools: { type: "array", items: { type: "object" } } } }), "401": errors[401] } } },
    ...Object.fromEntries(tools.map((tool) => [`/v1/tools/${tool.name}`, { post: {
      operationId: `tool_${tool.name}`, description: tool.description, requestBody: body(asOpenApi(tool.inputSchema)),
      responses: { "200": response("The result", { type: "object" }), "422": response("Incomplete or invalid input, or the tool failed", ref("Error")), "503": response("Too many requests at the same time", ref("Error")),
        ...errors, ...(tool.publicData ? upstreamErrors : {}) },
    } }])),
    "/mcp": { post: { operationId: "mcp", description: "MCP over HTTP (Streamable HTTP, one JSON message per request, no session) with the same tools.", requestBody: body({ type: "object" }),
      responses: { "200": response("JSON-RPC response", { type: "object" }), "202": { description: "Notification accepted" }, ...errors } } },
  },
  components: {
    securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } },
    schemas: {
      Health: { type: "object", required: ["status", "name", "version"], properties: { status: { type: "string", enum: ["ok"] }, name: { type: "string" }, version: { type: "string" } } },
      Error: { type: "object", required: ["error_code", "melding", "remedie", "error", "code"], properties: { error_code: { type: "string" }, melding: { type: "string" }, remedie: { type: "string", nullable: true }, error: { type: "string" }, code: { type: "string" }, upstreamStatus: { type: "integer" } } },
      CalculationError: { type: "object", required: ["ok", "error"], properties: { ok: { type: "boolean", enum: [false] }, error: { type: "string" } } },
      Cpt: { type: "object", required: ["id", "metadata", "points"], properties: {
        id: { type: "string", minLength: 1 }, metadata: { type: "object", required: ["source_file"], properties: { source_file: { type: "string" } }, additionalProperties: true },
        points: { type: "array", minItems: 1, items: { type: "object", required: ["depth"], properties: { depth: nonnegative }, additionalProperties: true } },
      }, additionalProperties: true },
      Bbox: { ...numberObject({ min_lat: { type: "number", minimum: -90, maximum: 90 }, max_lat: { type: "number", minimum: -90, maximum: 90 }, min_lon: { type: "number", minimum: -180, maximum: 180 }, max_lon: { type: "number", minimum: -180, maximum: 180 } }), description: "WGS84 degrees. Both minimum coordinates must be strictly smaller than their maximum." },
      SettlementInput: numberObject({ thicknessM: positive, stressIncreaseKpa: nonnegative, constrainedModulusMpa: positive }),
      PadInput: numberObject({ widthM: positive, lengthM: positive, verticalDesignLoadKn: positive,
        frictionDesignDeg: { type: "number", minimum: 0, maximum: 45 }, cohesionDesignKpa: nonnegative, surchargeDesignKpa: nonnegative,
        effectiveUnitWeightKnM3: nonnegative, resistanceFactor: { type: "number", minimum: 1 } }),
    },
  },
};
