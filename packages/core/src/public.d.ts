// Public types of @openaec/geotechniek-core. Hand-maintained: test.mjs checks that
// every runtime export of dist/index.mjs is declared here. Module inputs and results
// are typed as plain JSON; their exact shape is the JSON Schema of moduleSchema(id).

export declare const version: string;

// ---------------------------------------------------------------- CPT
export interface CptPoint { depth: number; depth_nap?: number; qc?: number; fs?: number; rf?: number; u2?: number; inclination?: number; pre_excavated?: boolean; parameters?: Record<string, number | null> }
export interface CptMetadata { source_file: string; ground_level_nap?: number; date?: string; project_name?: string; project_number?: string; equipment?: string; predrilled_depth_m?: number; extra?: Record<string, string>; [key: string]: unknown }
/** CPT snapshot: depth in m below the reference level, qc/fs/u2 in MPa, rf in %, position in RD metres. */
export interface Cpt { id: string; metadata: CptMetadata; position?: { x_rd: number; y_rd: number; z_nap?: number }; points: CptPoint[]; [key: string]: unknown }
/** A CPT as the contract accepts it: a snapshot, or GEF, BRO CPT XML or JSON source text with its file name. */
export type CptSource = Cpt | { content: string; filename: string };
export interface Importer { id: string; matches: (content: string, filename: string) => boolean; parse: (content: string, filename: string) => Cpt }

export declare function parseDocument(content: string, filename: string): Cpt;
export declare function parseGef(content: string, filename: string): Cpt;
export declare function parseGefBore(content: string, filename: string): unknown;
export declare function validateCpt(value: unknown): { valid: boolean; errors: string[] };
export declare function toCpt(value: CptSource): Cpt;
export declare function registerImporter(importer: Importer): void;
export declare function validationOf(cpt: Cpt): unknown;
export declare function decodeSource(bytes: Uint8Array): { text: string; diagnostics: unknown[] };
export declare function exportGef(cpt: Cpt): { text: string; warnings: string[] };
export declare function normalizeCpt(cpt: Cpt, ...rest: unknown[]): unknown;
export declare function analyzeLayers(cpt: Cpt, settings?: unknown): { layers: Array<{ depth_top: number; depth_bottom: number; zone_number: number; zone_name: string; zone_color: string }>; provenance: unknown; warnings: string[] };
export declare function withLayerInterpretation(cpt: Cpt, settings?: unknown, manualLayers?: unknown): Cpt;
export declare function detectLayers(cpt: Cpt, ...rest: unknown[]): unknown;
export declare function cptLayers(cpt: CptSource, settings?: unknown): unknown;
export declare function soilModel(cpts: CptSource[], options?: { bearingQcMpa?: number; bearingMinThicknessM?: number }): unknown;

// ---------------------------------------------------------------- v1 calculations
export declare function computeSettlement(input: { thicknessM: number; stressIncreaseKpa: number; constrainedModulusMpa: number }): { ok: true; settlementMm: number; strain: number; warning: string | null } | { ok: false; error: string };
export declare function computePad(input: { widthM: number; lengthM: number; verticalDesignLoadKn: number; frictionDesignDeg: number; cohesionDesignKpa: number; surchargeDesignKpa: number; effectiveUnitWeightKnM3: number; resistanceFactor: number }): ({ ok: true; resistanceKn: number; utilization: number; passes: boolean } & Record<string, unknown>) | { ok: false; error: string };

// ---------------------------------------------------------------- module contract
export declare const LANGUAGES: readonly ["nl", "en", "de", "fr", "es", "it", "pt", "pl", "da", "sv"];
export type Language = (typeof LANGUAGES)[number];
export declare const MODULE_IDS: string[];
export type JsonSchema = Record<string, any>;
export interface SchemaValidation { valid: boolean; errors: string[] }
export type CptUse = "none" | "defaults" | "required" | "project";
export interface ProjectMeta { title: string; client: string; location: string; project_number: string; author: string; date: string; report_texts?: { introduction?: string; levelling?: string; groundwater?: string } }
export interface ReportBrand { organization: string; tagline: string; website: string; accent: [number, number, number]; secondary?: [number, number, number]; dark?: [number, number, number]; logoDataUrl?: string; logoOnDarkDataUrl?: string; coverImage?: string; pageImage?: string; contact?: string; badges: string[] }
export interface CalcCheck { label: string; value: string; uc?: number | null; passes?: boolean }

export interface ModuleInfo {
  id: string;
  name: { nl: string; en: string };
  subtitle: { nl: string; en: string };
  label: string;
  description: string;
  category: string;
  norm: string;
  status: "Beta release";
  version: string;
  inputVersion: number;
  cpts: CptUse;
  report: "module" | "generic";
  inApp: boolean;
}

export interface ContextOptions {
  cpts?: CptSource[];
  cpt?: CptSource | string;
  project?: Partial<ProjectMeta>;
  calculations?: Array<{ id: string; moduleId: string; name?: string; input: unknown }>;
  lang?: string;
}
export interface ComputeOptions extends ContextOptions { strict?: boolean }
export interface ReportOptions extends ContextOptions { result?: unknown; brand?: Partial<ReportBrand> }

export interface ComputeResult {
  moduleId: string;
  moduleVersion: string;
  inputVersion: number;
  ok: boolean;
  error?: string;
  status: { text: string; ok: boolean; pending?: boolean } | null;
  checks: CalcCheck[];
  governingUc: number | null;
  passes: boolean | null;
  result: unknown;
  validation: SchemaValidation;
  messages: string[];
}

export interface ReportSections {
  cover: boolean; coordTable: boolean; map: boolean; perCpt: boolean; sbtLegend: boolean; metadata: boolean;
  texts?: boolean; testReport?: boolean; dissipation?: boolean; magnetometer?: boolean; boreLogs?: boolean;
  basemap?: boolean; chartScale?: number | null; coverTitle?: string; bores?: unknown[];
}
/** Company profile of a CPT contractor (Sondeerbedrijf tab). */
export interface CompanyProfile { name: string; address?: string; postalCity?: string; phone?: string; email?: string; website?: string; kvk?: string; accent?: [number, number, number]; logoDataUrl?: string }
export interface CptReportOptions { project?: Partial<ProjectMeta>; sections?: Partial<ReportSections> | "sondeerrapport"; bores?: BoreSource[]; lang?: string; brand?: Partial<ReportBrand>; company?: Partial<CompanyProfile> }

export interface StoredCalculation { moduleId: string; moduleVersion: string; inputVersion: number; input: unknown; cpts: Cpt[] }

export declare function listModules(options?: { lang?: string }): ModuleInfo[];
export declare function getModule(id: string, options?: { lang?: string }): ModuleInfo;
export declare function moduleSchema(id: string, options?: ContextOptions): JsonSchema;
export declare function defaultInput(id: string, options?: ContextOptions): unknown;
export declare function validateInput(id: string, input: unknown): SchemaValidation;
export declare function migrateInput(id: string, input: unknown, fromVersion?: number, options?: ContextOptions): { input: unknown; inputVersion: number; notes: string[] };
export declare function projectContext(options?: ContextOptions, input?: unknown): unknown;
export declare function compute(id: string, input: unknown, options?: ComputeOptions): ComputeResult;
export declare function computeRaw(id: string, input: unknown, options?: ContextOptions): unknown;
export declare function report(id: string, input: unknown, options?: ReportOptions): Promise<Uint8Array>;
export declare function reportSync(id: string, input: unknown, options?: ReportOptions): Uint8Array;
export declare function reportFileName(id: string, input: unknown): string;
export declare function cptReport(cpts: CptSource[], options?: CptReportOptions): Promise<Uint8Array>;
export declare function newCalculation(id: string, options?: ContextOptions): StoredCalculation;
export declare function validateSchema(schema: JsonSchema, value: unknown, limit?: number): SchemaValidation;
export declare function toJsonSafe(value: unknown): unknown;
export declare function openApi(): Record<string, unknown>;
export declare function capacityTable(input: unknown, options?: ContextOptions & { config?: Record<string, unknown> }): unknown;
export declare function pilePlan(input: unknown, options?: ContextOptions & { config?: Record<string, unknown> }): { files: ExportedFile[]; ids: Array<{ cptId: string; id: number }>; noPosition: string[]; missing: unknown[]; rows: number };

// ---------------------------------------------------------------- files
/** A file as the API takes it: text, or base64 with encoding "base64" (character set detected as in the app). */
export interface FileSource { content: string; filename: string; encoding?: "utf8" | "base64" }
export type SourceKind = "bore" | "gwp" | "project" | "dissipation" | "cpt";
/** A bore (boring): layers with soil description, position, metadata. */
export interface Bore { id: string; metadata: { source_file: string; [key: string]: unknown }; position?: { x_rd: number; y_rd: number; z_nap?: number }; layers: Array<{ top_depth: number; base_depth: number; soil_name: string; [key: string]: unknown }>; [key: string]: unknown }
export type BoreSource = Bore | FileSource;
export interface ReadResult { kind: SourceKind; filename: string; cpts?: Cpt[]; bore?: Bore; gwp?: unknown; dissipation?: unknown; project?: unknown; validation?: Array<{ cptId: string; report: unknown }>; diagnostics?: unknown[] }
export interface ExportedFile { filename: string; mimeType: string; text: string; warnings?: string[] }
export interface EditInput { op: { kind: "remove-range" | "invalidate-range" | "trim-top" | "trim-bottom" | "zero-shift" | "depth-shift" | "set-value" | "remove-outliers"; [key: string]: unknown }; by?: string; reason?: string; at?: string; id?: string }

export declare function readFile(file: FileSource): ReadResult;
export declare function parseCpts(content: string, filename: string): Cpt[];
export declare function parseBore(content: string, filename: string): Bore;
export declare function toBore(value: BoreSource): Bore;
export declare function exportCpt(cpt: CptSource, format: "gef" | "csv" | "json"): ExportedFile;
export declare function cptGeoJson(cpts: CptSource[]): { type: "FeatureCollection"; features: unknown[] };
export declare function broXml(cpts: CptSource[], options?: { supplement?: Record<string, unknown>; today?: string; checkOnly?: boolean }): { files: ExportedFile[]; issues: Array<{ cptId: string; issues: Array<{ field: string; message: string; severity: "error" | "warning" }> }>; supplements: Record<string, Record<string, unknown>> };
export declare function editCpt(cpt: CptSource, edits?: EditInput[], options?: { replace?: boolean; reset?: boolean; by?: string; lang?: string }): { cpt: Cpt; log: Array<{ index: number; time: string; what: string; result: string; by: string; reason: string; at: string; id: string; op: unknown }> };
export declare function applyCoordinates(cpts: CptSource[], coordinates: string): { cpts: Cpt[]; matched: string[]; missing: string[]; unmatched: string[]; skipped: number };
export declare function layerInterpretation(cpt: CptSource, options?: { settings?: { minimumThicknessM?: number; hysteresisM?: number }; layers?: Array<{ depth_top: number; depth_bottom: number; zone_number: number }> }): { cpt: Cpt; layers: unknown[]; provenance: unknown; warnings: string[] };
export declare function dissipation(cpt: CptSource, tests?: FileSource[], changes?: Record<string, Record<string, unknown>>): { cpt: Cpt; tests: Array<{ id: string; depth: number; source_file: string; analysis: unknown }> };
export declare function magnetometer(cpt: CptSource, settings?: Record<string, unknown>): { cpt: Cpt; settings: unknown; analysis: unknown };

// ---------------------------------------------------------------- BRO (network)
export interface BroFeature { id: string; lat: number; lon: number; depth?: number; kind: "cpt" | "bore"; registration_date?: string; extra: Record<string, string> }
export declare function broSearch(area: { min_lat: number; min_lon: number; max_lat: number; max_lon: number } | { x_min: number; y_min: number; x_max: number; y_max: number }, kind?: "cpt" | "bore"): Promise<BroFeature[]>;
export declare function broFetch(broId: string, kind?: "cpt" | "bore" | "gwp", options?: { raw?: boolean }): Promise<{ kind: "cpt" | "bore" | "gwp"; broId: string; cpts?: Cpt[]; bore?: Bore; gwp?: unknown; xml?: string }>;

// ---------------------------------------------------------------- projects
export interface CalculationInstance { id: string; moduleId: string; name: string; input: unknown; createdAt: string; updatedAt: string; cptRefs?: string[]; boreRefs?: string[]; placement?: unknown }
/** The parts of a project file of the app. */
export interface Project { meta: ProjectMeta; cpts: Cpt[]; bores: Bore[]; calculations: CalculationInstance[]; layout: Record<string, unknown>; subsurface?: unknown }
/** A project: the text of the project file (.ifcgeo/.ifcgis/.ifcx), {content}, or the parts (CPTs and bores may be sources). */
export type ProjectSource = string | { content: string; filename?: string } | { meta?: Partial<ProjectMeta>; cpts?: CptSource[]; bores?: BoreSource[]; calculations?: Array<Partial<CalculationInstance> & { moduleId: string }>; layout?: Record<string, unknown>; subsurface?: unknown };
export interface ReportFile { filename: string; mimeType: "application/pdf"; bytes: Uint8Array }

export declare function readProject(content: string): Project;
export declare function loadProject(source: ProjectSource): Project;
/** The project file (.ifcgeo, ifcgis-0.4 JSON) as the app saves it. */
export declare function saveProject(source: ProjectSource): string;
export declare function projectSummary(source: ProjectSource): unknown;
export declare function computeProject(source: ProjectSource, options?: { lang?: string; full?: boolean; only?: string[] }): { project: ProjectMeta; calculations: Array<ComputeResult & { id: string; name: string }> };
export declare function projectReports(source: ProjectSource, options?: { part?: string; sections?: Partial<ReportSections> | "sondeerrapport"; lang?: string; brand?: Partial<ReportBrand> }): Promise<ReportFile[]>;
export declare function projectIfcx(source: ProjectSource, options?: { subsurface?: boolean; timestamp?: string }): { filename: string; text: string };
export declare function projectPlacements(source: ProjectSource): { format: "dxf"; entities: Array<{ layer: string; type: string; points: [number, number][]; text?: string; closed?: boolean; height?: number }>; layer_colors: Record<string, number>; placed: unknown[] };

// ---------------------------------------------------------------- operations (HTTP / MCP / CLI table)
export interface OpFile { filename: string; mimeType: string; text?: string; bytes?: Uint8Array; warnings?: string[] }
export type OpOutput = { json: unknown } | { file: OpFile; meta?: unknown } | { files: OpFile[]; meta?: unknown };
export interface Operation { name: string; path: string; cli: string; summary: string; input: JsonSchema; output: "json" | "file" | "files"; network?: boolean }
export declare const OPERATIONS: Operation[];
export declare const OPERATION_NAMES: string[];
export declare function runOperation(name: string, args?: Record<string, unknown>): Promise<OpOutput>;
