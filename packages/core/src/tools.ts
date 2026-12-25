/** The tools of this service, one list for REST (`/v1/tools`) and MCP (stdio and HTTP). They read and calculate; none writes. */
import { analyzeLayers, computePad, computeSettlement, parseDocument, validateCpt, validationOf, version } from "./index";
import { ApiError, bboxOf, broKind, type PublicDataClient } from "./public-data";

interface Schema {
  type?: string; description?: string; enum?: string[]; pattern?: string; properties?: Record<string, Schema>; required?: string[];
  additionalProperties?: boolean; minimum?: number; maximum?: number; exclusiveMinimum?: number; minLength?: number; maxLength?: number;
}
interface Tool { name: string; description: string; inputSchema: Schema; publicData?: boolean; run: (input: any, data: PublicDataClient) => unknown }

const positive: Schema = { type: "number", exclusiveMinimum: 0 };
const nonnegative: Schema = { type: "number", minimum: 0 };
const input = (properties: Record<string, Schema>, optional: string[] = []): Schema =>
  ({ type: "object", properties, required: Object.keys(properties).filter((key) => !optional.includes(key)), additionalProperties: false });
const degrees = (limit: number): Schema => ({ type: "number", minimum: -limit, maximum: limit });
const checkedCpt = (value: unknown) => {
  const { valid, errors } = validateCpt(value);
  if (!valid) throw new Error(errors.slice(0, 5).join("; "));
  return value as Parameters<typeof analyzeLayers>[0];
};
/** A calculation that says no (`ok: false`) is a failed tool. */
function calculated<T extends { ok: boolean }>(result: T): T {
  if (!result.ok) throw new Error((result as { error?: string }).error ?? "Calculation failed");
  return result;
}

export const tools: Tool[] = [
  { name: "parse_gef", description: "Parse GEF or a CPT JSON snapshot; return the CPT and its diagnostics.",
    inputSchema: input({ content: { type: "string" }, filename: { type: "string" } }),
    run: ({ content, filename }) => { const cpt = parseDocument(content, filename); return { cpt, validation: validationOf(cpt) }; } },
  { name: "validate_cpt", description: "Validate a CPT snapshot against the contract.",
    inputSchema: input({ cpt: { type: "object" } }), run: ({ cpt }) => validateCpt(cpt) },
  { name: "analyze_layers", description: "Indicative soil layers from qc and Rf of a CPT snapshot. Not a verified soil description.",
    inputSchema: input({ cpt: { type: "object" } }), run: ({ cpt }) => analyzeLayers(checkedCpt(cpt)) },
  { name: "settlement", description: "Indicative 1D settlement with a constant constrained modulus. No design verification.",
    inputSchema: input({ thicknessM: positive, stressIncreaseKpa: nonnegative, constrainedModulusMpa: positive }), run: (value) => calculated(computeSettlement(value)) },
  { name: "pad_foundation", description: "Concept EC7 Annex D drained bearing resistance. Centric vertical load; caller supplies design values and project resistance factor. Not a complete foundation design.",
    inputSchema: input({ widthM: positive, lengthM: positive, verticalDesignLoadKn: positive, frictionDesignDeg: { type: "number", minimum: 0, maximum: 45 }, cohesionDesignKpa: nonnegative,
      surchargeDesignKpa: nonnegative, effectiveUnitWeightKnM3: nonnegative, resistanceFactor: { type: "number", minimum: 1 } }), run: (value) => calculated(computePad(value)) },
  { name: "bro_search", description: "Search CPTs (cpt) or boreholes (bore) in the Dutch BRO within a WGS84 box. Returns the BRO XML unchanged.", publicData: true,
    inputSchema: input({ kind: { type: "string", enum: ["cpt", "bore"] }, bbox: input({ min_lat: degrees(90), min_lon: degrees(180), max_lat: degrees(90), max_lon: degrees(180) }) }),
    run: async ({ kind, bbox }, data) => ({ xml: await data.broSearch(broKind(kind), bboxOf(bbox)) }) },
  { name: "bro_object", description: "One CPT (CPT000000000000) or borehole (BHR000000000000) from the Dutch BRO, as the BRO XML unchanged.", publicData: true,
    inputSchema: input({ id: { type: "string", pattern: "^(CPT|BHR)[0-9]{12}$" } }),
    run: async ({ id }, data) => ({ xml: await data.broObject(id.startsWith("CPT") ? "cpt" : "bore", id) }) },
  { name: "pdok_search", description: "Find an address or place in the Netherlands with the PDOK Locatieserver.", publicData: true,
    inputSchema: input({ q: { type: "string", minLength: 1, maxLength: 200 }, rows: { type: "integer", minimum: 1, maximum: 50 } }, ["rows"]),
    run: ({ q, rows }, data) => data.pdokSearch(q, rows ?? 10) },
];

export const toolList = tools.map(({ name, description, inputSchema, publicData }) => ({
  name, description, inputSchema, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: !!publicData },
}));

/** What is wrong with the input, or null. Covers the part of JSON Schema the list above uses. */
export function problem(schema: Schema, value: unknown, at = "input"): string | null {
  const type = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  if (schema.type === "integer" ? !Number.isInteger(value) : schema.type !== undefined && type !== schema.type) return `${at} must be ${schema.type}`;
  if (typeof value === "string") {
    if (schema.enum && !schema.enum.includes(value)) return `${at} must be one of: ${schema.enum.join(", ")}`;
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) return `${at} must match ${schema.pattern}`;
    if (value.length < (schema.minLength ?? 0) || value.length > (schema.maxLength ?? Infinity)) return `${at} has an invalid length`;
  }
  if (typeof value === "number" && (!Number.isFinite(value) || value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity) || value <= (schema.exclusiveMinimum ?? -Infinity)))
    return `${at} is outside its allowed range`;
  if (!schema.properties) return null;
  const object = value as Record<string, unknown>;
  const missing = schema.required?.find((key) => object[key] === undefined);
  if (missing) return `${at}.${missing} is required`;
  for (const [key, item] of Object.entries(object)) {
    if (!Object.hasOwn(schema.properties, key)) return `${at}.${key} is unknown; allowed: ${Object.keys(schema.properties).join(", ")}`;
    if (item === undefined) continue;
    const wrong = problem(schema.properties[key], item, `${at}.${key}`);
    if (wrong) return wrong;
  }
  return null;
}

export async function runTool(name: string, value: unknown, data: PublicDataClient): Promise<unknown> {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new ApiError(404, "TOOL_ONBEKEND", `Unknown tool: ${name}`);
  const wrong = problem(tool.inputSchema, value);
  if (wrong) throw new ApiError(422, "ARGUMENT_ONGELDIG", wrong);
  try { return await tool.run(value, data); }
  catch (error) {
    if (error instanceof ApiError && error.status >= 500) throw error;
    throw new ApiError(422, "TOOL_MISLUKT", error instanceof Error ? error.message : "The tool failed");
  }
}

const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];

/** One MCP message; null when it needs no answer. */
export async function answerMcp(message: any, data: PublicDataClient): Promise<object | null> {
  const reply = (body: object) => ({ jsonrpc: "2.0", id: message?.id ?? null, ...body });
  if (!message || typeof message !== "object" || Array.isArray(message) || typeof message.method !== "string") return reply({ error: { code: -32600, message: "Invalid request" } });
  if (message.id === undefined) return null;
  if (message.method === "initialize") return reply({ result: {
    protocolVersion: PROTOCOLS.includes(message.params?.protocolVersion) ? message.params.protocolVersion : PROTOCOLS[0],
    capabilities: { tools: {} }, serverInfo: { name: "openaec-geotechniek-core", version },
  } });
  if (message.method === "ping") return reply({ result: {} });
  if (message.method === "tools/list") return reply({ result: { tools: toolList } });
  if (message.method !== "tools/call") return reply({ error: { code: -32601, message: "Method not found" } });
  try {
    const value = await runTool(String(message.params?.name), message.params?.arguments ?? {}, data);
    return reply({ result: { content: [{ type: "text", text: JSON.stringify(value) }] } });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return reply({ error: { code: -32602, message: error.message } });
    return reply({ result: { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : "The tool failed" }] } });
  }
}
