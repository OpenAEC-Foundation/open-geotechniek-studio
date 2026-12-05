// Operations of the headless API beyond the module contract: files, CPT exports and edits, BRO,
// projects. One table drives the HTTP API (POST <path>), the MCP tools (<name>), the CLI
// (`ogs call <name>` plus the friendly command in `cli`) and the OpenAPI description, so the four
// stay in step (test.mjs checks it). Arguments are plain JSON: files travel as {content, filename}.
import { cptGeoJson, exportCpt, readFile, broXml, editCpt, applyCoordinates, dissipation, magnetometer, layerInterpretation, type ExportedFile } from "./formats";
import { broFetch, broSearch } from "./bro";
import { loadProject, projectIfcx, projectPlacements, projectReports, projectSummary, saveProject, computeProject } from "./project";
import { capacityTable, pilePlan, soilModel } from "./modules";
import type { JsonSchema } from "./schema";
import { withLanguageAsync } from "./i18n";

export interface OpFile { filename: string; mimeType: string; text?: string; bytes?: Uint8Array; warnings?: string[] }
export type OpOutput = { json: unknown } | { file: OpFile; meta?: unknown } | { files: OpFile[]; meta?: unknown };

export interface Operation {
  /** MCP tool name and `ogs call <name>`. */
  name: string;
  /** HTTP path (POST, JSON body = the arguments). */
  path: string;
  /** Friendly CLI form. */
  cli: string;
  summary: string;
  input: JsonSchema;
  /** json: JSON answer; file: one file (HTTP: the file itself); files: several files (HTTP: JSON with the files). */
  output: "json" | "file" | "files";
  /** Uses the network (BRO); everything else is offline. */
  network?: boolean;
  /** Changes nothing anywhere: every operation is stateless; the result is the only effect. */
  run(args: Record<string, any>): Promise<OpOutput> | OpOutput;
}

// ---------------------------------------------------------------- schema pieces
const fileSource: JsonSchema = { type: "object", required: ["content", "filename"], properties: { content: { type: "string", description: "File text, or base64 with encoding: base64" }, filename: { type: "string" }, encoding: { enum: ["utf8", "base64"] } } };
export const cptSchema: JsonSchema = { description: "A CPT: snapshot (from read_file/parse_gef) or {content, filename} with GEF, BRO CPT XML or JSON", anyOf: [{ type: "object", required: ["id", "points"] }, fileSource] };
const cpts: JsonSchema = { type: "array", items: cptSchema, description: "CPTs (snapshots or sources)" };
const projectSchema: JsonSchema = {
  description: "A project: the project file text (.ifcgeo/.ifcgis/.ifcx), {content}, or {meta, cpts, bores, calculations, layout?, subsurface?}; calculations as {id, moduleId, name, input, placement?}",
  anyOf: [{ type: "string" }, { type: "object", required: ["content"], properties: { content: { type: "string" }, filename: { type: "string" } } }, { type: "object", properties: { meta: { type: "object" }, cpts, bores: { type: "array", items: { type: "object" } }, calculations: { type: "array", items: { type: "object" } }, layout: { type: "object" }, subsurface: { type: "object" } } }],
};
const lang: JsonSchema = { type: "string", enum: ["nl", "en", "de", "fr", "es", "it", "pt", "pl", "da", "sv"], default: "nl" };
const obj = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({ type: "object", properties, required, additionalProperties: false });

const asFile = (f: ExportedFile): OpFile => ({ filename: f.filename, mimeType: f.mimeType, text: f.text, ...(f.warnings?.length ? { warnings: f.warnings } : {}) });
const json = (value: unknown): OpOutput => ({ json: value });

export const OPERATIONS: Operation[] = [
  {
    name: "read_file", path: "/files/read", cli: "ogs read <file>", output: "json",
    summary: "Read a file as the app opens it: CPT(s) from GEF, BRO CPT XML or a snapshot; bore (GEF-BORE, BHR-GT XML); groundwater well (GMW XML); dissipation test (GEF); project file. Returns {kind, cpts|bore|gwp|dissipation|project, validation}.",
    input: obj({ content: fileSource.properties.content, filename: { type: "string" }, encoding: { enum: ["utf8", "base64"] } }, ["content", "filename"]),
    run: (a) => json(readFile({ content: a.content, filename: a.filename, encoding: a.encoding })),
  },
  {
    name: "cpt_export", path: "/cpt/export", cli: "ogs export <cpt> --to gef|csv|json -o <file>", output: "file",
    summary: "Write a CPT as GEF (the writer of Save as), CSV (File > Export) or a CPT snapshot (.ifcgeo).",
    input: obj({ cpt: cptSchema, format: { enum: ["gef", "csv", "json"] } }, ["cpt", "format"]),
    run: (a) => { const f = exportCpt(a.cpt, a.format); return { file: asFile(f), meta: { warnings: f.warnings ?? [] } }; },
  },
  {
    name: "cpt_geojson", path: "/cpt/geojson", cli: "ogs geojson <cpt...> [-o locations.geojson]", output: "json",
    summary: "CPT locations as a GeoJSON FeatureCollection (WGS84), as File > Export > GeoJSON. CPTs without RD position are left out.",
    input: obj({ cpts }, ["cpts"]),
    run: (a) => json(cptGeoJson(a.cpts)),
  },
  {
    name: "bro_xml", path: "/cpt/bro-xml", cli: "ogs bro-xml <cpt...> [--supplement s.json] [--check] -o <dir>", output: "files",
    summary: "BRO registration requests (one XML per CPT) with the checks of the BRO export screen. Data the source lacks goes in `supplement` (per CPT id or one set); CPTs with missing required data get no file and are listed in issues.",
    input: obj({ cpts, supplement: { type: "object", description: "Fields of the export screen (BroCptSupplement), per CPT id or one set for all" }, today: { type: "string", description: "yyyy-mm-dd; default today" }, checkOnly: { type: "boolean" } }, ["cpts"]),
    run: (a) => { const r = broXml(a.cpts, { supplement: a.supplement, today: a.today, checkOnly: a.checkOnly }); return { files: r.files.map(asFile), meta: { issues: r.issues, supplements: r.supplements } }; },
  },
  {
    name: "cpt_edit", path: "/cpt/edit", cli: "ogs edit <cpt> <edits.json> [--replace] [--reset] [--by name] [-o cpt.json]", output: "json",
    summary: "Edit measured values with a log, as the Meetwaarden window: remove/invalidate a range, trim, zero or depth shift, set a value, remove outliers. Each edit is logged (time, by, reason) in the CPT; the original stays stored. Returns {cpt, log}.",
    input: obj({
      cpt: cptSchema,
      edits: { type: "array", items: { type: "object", required: ["op"], properties: { op: { type: "object", description: "{kind: remove-range|invalidate-range|trim-top|trim-bottom|zero-shift|depth-shift|set-value|remove-outliers, ...} (depths in m below ground level)" }, by: { type: "string" }, reason: { type: "string" }, at: { type: "string" } } } },
      replace: { type: "boolean", description: "Replace the whole log instead of appending" },
      reset: { type: "boolean", description: "Back to the original values first" },
      by: { type: "string" }, lang,
    }, ["cpt"]),
    run: (a) => json(editCpt(a.cpt, a.edits ?? [], { replace: a.replace, reset: a.reset, by: a.by, lang: a.lang })),
  },
  {
    name: "cpt_coordinates", path: "/cpt/coordinates", cli: "ogs coordinates <coords.csv> <cpt...> -o <dir>", output: "json",
    summary: "Set CPT positions from a coordinates file (name;x;y[;z], also tab or comma), as 'Coördinaten inlezen' of the Sondeerbedrijf tab.",
    input: obj({ cpts, coordinates: { type: "string", description: "Text of the coordinates file" } }, ["cpts", "coordinates"]),
    run: (a) => json(applyCoordinates(a.cpts, a.coordinates)),
  },
  {
    name: "cpt_dissipation", path: "/cpt/dissipation", cli: "ogs dissipation <cpt> [test.gef ...] [--changes c.json] [-o result.json]", output: "json",
    summary: "Attach dissipation tests (GEF) to their CPT and analyse them (t50, ch, u0) as the dissipation panel; without tests the tests already in the CPT (BRO XML).",
    input: obj({ cpt: cptSchema, tests: { type: "array", items: fileSource }, changes: { type: "object", description: "Per test id the choices of the dissipation window: channel (u1|u2|u3), u0Mode (last|manual|groundwater), u0Kpa, groundwaterDepthM, rigidityIndex, coneAreaMm2, depth" } }, ["cpt"]),
    run: (a) => json(dissipation(a.cpt, a.tests ?? [], a.changes ?? {})),
  },
  {
    name: "cpt_layer_interpretation", path: "/cpt/layer-interpretation", cli: "ogs layers <cpt> [--settings s.json] [--manual layers.json] -o <cpt.json>", output: "json",
    summary: "Store a layer interpretation in the CPT as the layer panel does: the indicative qc/Rf layers with settings (minimumThicknessM, hysteresisM), or manual layers [{depth_top, depth_bottom, zone_number}]. Returns {cpt, layers, provenance, warnings}; the CPT carries it into projects and reports.",
    input: obj({ cpt: cptSchema, settings: { type: "object" }, layers: { type: "array", items: { type: "object", required: ["depth_top", "depth_bottom", "zone_number"] } } }, ["cpt"]),
    run: (a) => json(layerInterpretation(a.cpt, { settings: a.settings, layers: a.layers })),
  },
  {
    name: "cpt_magnetometer", path: "/cpt/magnetometer", cli: "ogs magnetometer <cpt> [--settings s.json]", output: "json",
    summary: "Magnetometer analysis of a CPT with magnetometer channels (zones, background field, gradient), with the settings of the CPT or `settings`.",
    input: obj({ cpt: cptSchema, settings: { type: "object" } }, ["cpt"]),
    run: (a) => json(magnetometer(a.cpt, a.settings)),
  },
  {
    name: "soil_model", path: "/cpt/soil-model", cli: "ogs soil-model <cpt...> [--bearing-qc 10] [--bearing-thickness 1]", output: "json",
    summary: "The 3D soil model (soil class per cell, interpolated between CPTs, and the top of the bearing layer), as the 3D view and the foundation advice use it. Needs CPTs with RD coordinates.",
    input: obj({ cpts, bearingQcMpa: { type: "number", default: 10 }, bearingMinThicknessM: { type: "number", default: 1 } }, ["cpts"]),
    run: (a) => json(soilModel(a.cpts, { bearingQcMpa: a.bearingQcMpa, bearingMinThicknessM: a.bearingMinThicknessM })),
  },
  {
    name: "bro_search", path: "/bro/search", cli: "ogs bro search <minLat,minLon,maxLat,maxLon> [--rd] [--kind cpt|bore]", output: "json", network: true,
    summary: "BRO CPTs or bores in an area (WGS84 bbox, or RD with x_min..y_max), as the map shows them. Network: publiek.broservices.nl.",
    input: obj({ bbox: { type: "object", description: "{min_lat, min_lon, max_lat, max_lon} or {x_min, y_min, x_max, y_max} (RD, m)" }, kind: { enum: ["cpt", "bore"], default: "cpt" } }, ["bbox"]),
    run: async (a) => json(await broSearch(a.bbox, a.kind ?? "cpt")),
  },
  {
    name: "bro_fetch", path: "/bro/fetch", cli: "ogs bro get <BRO id> [--kind cpt|bore|gwp] [--raw] [-o out.json]", output: "json", network: true,
    summary: "Fetch a BRO object (CPT, BHR-GT bore or GMW well) and read it as the app does. raw: also the XML. Network: publiek.broservices.nl.",
    input: obj({ broId: { type: "string" }, kind: { enum: ["cpt", "bore", "gwp"] }, raw: { type: "boolean" } }, ["broId"]),
    run: async (a) => json(await broFetch(a.broId, a.kind, { raw: a.raw })),
  },
  {
    name: "capacity_table", path: "/pile/capacity-table", cli: "ogs capacity-table <input.json> --cpt <a.gef> ... [--config c.json]", output: "json",
    summary: "Bearing capacity table of a pile-bearing-capacity input: Rc;net;d per CPT, size and toe level (or why not), and per size the chosen level, as the table view. config overrides input.capacityTable.",
    input: obj({ input: { type: "object" }, cpts, config: { type: "object" }, lang }, ["input", "cpts"]),
    run: (a) => json(capacityTable(a.input, { cpts: a.cpts, config: a.config, lang: a.lang })),
  },
  {
    name: "pile_plan", path: "/pile/pile-plan", cli: "ogs pile-plan <input.json> --cpt <a.gef> ... -o <dir>", output: "files",
    summary: "The two CSV files for a pile plan (sonderingen.csv with RD in mm, funderingsadvies.csv with Rc;net;d per CPT, toe and size) from the capacity table, as the export button of the table.",
    input: obj({ input: { type: "object" }, cpts, config: { type: "object" } }, ["input", "cpts"]),
    run: (a) => { const r = pilePlan(a.input, { cpts: a.cpts, config: a.config }); return { files: r.files, meta: { ids: r.ids, noPosition: r.noPosition, missing: r.missing, rows: r.rows } }; },
  },
  {
    name: "project_read", path: "/project/read", cli: "ogs project info <project.ifcgeo> [--full]", output: "json",
    summary: "Read a project file of the app: summary (CPTs, bores, calculations, placements), or with full: true the complete project {meta, cpts, bores, calculations, layout, subsurface}.",
    input: obj({ project: projectSchema, full: { type: "boolean" } }, ["project"]),
    run: (a) => json(a.full ? loadProject(a.project) : projectSummary(a.project)),
  },
  {
    name: "project_save", path: "/project/save", cli: "ogs project new [--title T] [--cpt a.gef ...] [--bore b.xml ...] [--calc c.json ...] -o <project.ifcgeo>  |  ogs project add <project.ifcgeo> [--cpt ...] [--bore ...] [--calc ...] [-o out]", output: "file",
    summary: "Build or change a project and return the project file (.ifcgeo, the format the app saves and opens). Give the project (text or object) and optionally meta, cpts, bores and calculations to add or replace (same id replaces).",
    input: obj({ project: projectSchema, meta: { type: "object" }, cpts, bores: { type: "array", items: { type: "object" } }, calculations: { type: "array", items: { type: "object" } } }, []),
    run: (a) => {
      const base = a.project ? loadProject(a.project) : loadProject({ meta: {} });
      const merge = <T extends { id: string }>(list: T[], add: T[]) => { const m = new Map(list.map((x) => [x.id, x] as const)); for (const x of add) m.set(x.id, x); return [...m.values()]; };
      const added = loadProject({ cpts: a.cpts ?? [], bores: a.bores ?? [], calculations: a.calculations ?? [] });
      const p = { ...base, meta: { ...base.meta, ...(a.meta ?? {}) }, cpts: merge(base.cpts, added.cpts), bores: merge(base.bores, added.bores), calculations: merge(base.calculations, added.calculations) };
      const name = (p.meta.title || "project").replace(/[\\/:*?"<>|]+/g, "_");
      return { file: { filename: `${name}.ifcgeo`, mimeType: "application/json", text: saveProject(p) } };
    },
  },
  {
    name: "project_compute", path: "/project/compute", cli: "ogs project compute <project.ifcgeo> [<calculation id> ...] [--full] [--lang en]", output: "json",
    summary: "Compute every calculation of a project with its CPTs and the other calculations as context (as the app does): per calculation status, checks, governing unity check; full: also the results.",
    input: obj({ project: projectSchema, only: { type: "array", items: { type: "string" } }, full: { type: "boolean" }, lang }, ["project"]),
    run: (a) => json(computeProject(a.project, { only: a.only, full: a.full, lang: a.lang })),
  },
  {
    name: "project_report", path: "/project/report", cli: "ogs project report <project.ifcgeo> -o <dir|file.pdf> [--part cpts|<calc id>] [--sondeerrapport] [--lang en]", output: "files",
    summary: "PDF reports of a project as the app exports them: the CPT report (with bore logs) and per calculation its report. part: 'cpts', a calculation id, or 'all' (default). sections: parts of the CPT report, or 'sondeerrapport'.",
    input: obj({ project: projectSchema, part: { type: "string" }, sections: { anyOf: [{ type: "object" }, { const: "sondeerrapport" }] }, lang, brand: { type: "object" } }, ["project"]),
    run: async (a) => ({ files: (await projectReports(a.project, { part: a.part, sections: a.sections, lang: a.lang, brand: a.brand })).map((f) => ({ filename: f.filename, mimeType: f.mimeType, bytes: f.bytes })) }),
  },
  {
    name: "project_ifcx", path: "/project/ifcx", cli: "ogs project ifcx <project.ifcgeo> [--subsurface] -o <file.ifcx>", output: "file",
    summary: "The project as IFC5 (IFCX alpha) as IFC > Export: CPTs as IfcBorehole with layers, the 3D soil model, bearing layer, piles and placed calculations; subsurface: the subsurface model (IfcGeomodel, strata, wells).",
    input: obj({ project: projectSchema, subsurface: { type: "boolean" } }, ["project"]),
    run: (a) => { const r = projectIfcx(a.project, { subsurface: a.subsurface }); return { file: { filename: r.filename, mimeType: "application/json", text: r.text } }; },
  },
  {
    name: "project_placements", path: "/project/placements", cli: "ogs project placements <project.ifcgeo> [-o entities.json]", output: "json",
    summary: "Placed calculations (piles, sheet pile walls, footings) as CAD entities in RD metres with layer colours, as in the DWG export of the site drawing; the body of the legacy /api/export/dwg endpoint.",
    input: obj({ project: projectSchema }, ["project"]),
    run: (a) => json(projectPlacements(a.project)),
  },
];

export const OPERATION_NAMES = OPERATIONS.map((o) => o.name);

/** Runs an operation by name (MCP, CLI `ogs call`, HTTP). */
export async function runOperation(name: string, args: Record<string, unknown> = {}): Promise<OpOutput> {
  const op = OPERATIONS.find((o) => o.name === name);
  if (!op) throw new Error(`Unknown operation "${name}". Known: ${OPERATION_NAMES.join(", ")}`);
  for (const key of op.input.required ?? []) if (args[key] === undefined) throw new Error(`${name}: "${key}" is required`);
  // Texts and messages of the app code in the requested language (default Dutch, as in the app).
  return withLanguageAsync(typeof args.lang === "string" ? args.lang : undefined, async () => op.run(args as Record<string, any>));
}
