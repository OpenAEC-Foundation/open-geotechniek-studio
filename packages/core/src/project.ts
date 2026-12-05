// Het projectbestand van de app (.ifcgeo; ook .ifcgis/.ifcx) headless: lezen, opbouwen en opslaan,
// alle berekeningen doorrekenen, de rapporten maken, het IFC5-model (IFCX) en de plaatsingen.
// Lezen en schrijven gaan via de code van de app (types/projectFile.ts, store/projectPayload.ts,
// calc/framework/persistence.ts, ifcx/documentIfcx.ts, placement/*); niets wordt opnieuw geïmplementeerd.
import type { Cpt, ProjectMeta } from "../../../apps/desktop/src/types/cpt";
import type { Bore } from "../../../apps/desktop/src/types/bore";
import type { CalculationInstance } from "../../../apps/desktop/src/calc/framework/types";
import { parseProjectFile } from "../../../apps/desktop/src/types/projectFile";
import { buildProjectPayload, projectMetaFrom, type ProjectLayout } from "../../../apps/desktop/src/store/projectPayload";
import { fromIfcxArray } from "../../../apps/desktop/src/calc/framework/persistence";
import { parsePlacement } from "../../../apps/desktop/src/placement/types";
import { buildDocumentIfcx, stringifyIfcx } from "../../../apps/desktop/src/ifcx/documentIfcx";
import { ifcxFileName } from "../../../apps/desktop/src/ifcx/fileName";
import { buildSubsurfaceIfcx } from "../../../apps/desktop/src/components/soil3d/subsurface/ifcx";
import { parseSubsurface } from "../../../apps/desktop/src/components/soil3d/subsurface/store";
import { placementEntities, PLACEMENT_DWG_COLORS } from "../../../apps/desktop/src/placement/dwg";
import { placementKindFor } from "../../../apps/desktop/src/placement/types";
import { CPT_REPORT_SECTIONS } from "../../../apps/desktop/src/sondeerbedrijf/profileBrand";
import type { ReportSections } from "../../../apps/desktop/src/store/reportSectionsState";
import type { ReportBrand } from "../../../apps/desktop/src/report/reportBrand";
import { toCpt, type CptSource } from "./cpt";
import { toBore, type BoreSource } from "./formats";
import { compute, cptReport, getModule, newCalculation, reportFileName, reportSync, MODULE_IDS, type ComputeResult } from "./modules";

declare const __OGS_VERSION__: string;

/** Een project zoals de kern het gebruikt: de onderdelen van het projectbestand. */
export interface Project {
  meta: ProjectMeta;
  cpts: Cpt[];
  bores: Bore[];
  calculations: CalculationInstance[];
  /** Wat het bestand verder bevat (tekening, titelblok, kaartlagen, oplevering): ongewijzigd terug bij opslaan. */
  layout: ProjectLayout;
  /** Ondergrondmodel (REGIS, GeoTOP, peilbuizen, grondwaterstanden), als het project dat heeft. */
  subsurface?: unknown;
}

/** Een project als de API het aanneemt: de tekst van het projectbestand, {content}, of een Project-object. */
export interface ProjectParts {
  meta?: Partial<ProjectMeta>;
  cpts?: CptSource[];
  bores?: BoreSource[];
  calculations?: unknown[];
  layout?: ProjectLayout;
  subsurface?: unknown;
}
export type ProjectSource = string | { content: string; filename?: string } | ProjectParts | Project;

/** Leest een projectbestand (.ifcgeo/.ifcgis/.ifcx, ook de IFCX-vorm van de desktop-app). */
export function readProject(content: string): Project {
  const file = parseProjectFile(content);
  const raw = file as unknown as Record<string, unknown>;
  const { project: _p, cpts: _c, bores: _b, calculations: _k, header: _h, crs: _crs, subsurface, ...layout } = raw;
  void _p; void _c; void _b; void _k; void _h; void _crs;
  return {
    meta: projectMetaFrom(file.project),
    cpts: file.cpts ?? [],
    bores: file.bores ?? [],
    calculations: fromIfcxArray(file.calculations),
    layout: layout as ProjectLayout,
    ...(subsurface ? { subsurface } : {}),
  };
}

function isProjectObject(v: unknown): v is ProjectParts {
  return !!v && typeof v === "object" && ("meta" in v || "cpts" in v || "calculations" in v || "bores" in v);
}

/** Calculations zoals de API ze aanneemt: {id, moduleId, name, input, placement?} (camelCase) of zoals in het bestand (module_id). */
function calculationsOf(list: unknown): CalculationInstance[] {
  if (!Array.isArray(list)) return [];
  const now = new Date().toISOString();
  return list.map((c: Record<string, unknown>, i) => {
    if (typeof c.module_id === "string") return fromIfcxArray([c])[0];
    const moduleId = c.moduleId;
    if (typeof moduleId !== "string" || !MODULE_IDS.includes(moduleId)) throw new Error(`calculations[${i}].moduleId must be one of ${MODULE_IDS.join(", ")}`);
    const placement = c.placement === undefined ? undefined : parsePlacement(c.placement);
    if (c.placement !== undefined && !placement) throw new Error(`calculations[${i}].placement is not a valid placement`);
    return {
      // A new calculation gets its own id, as in the app (adding never replaces an existing one by accident).
      id: typeof c.id === "string" && c.id ? c.id : globalThis.crypto?.randomUUID?.() ?? `calc-${Date.now().toString(36)}-${i + 1}`,
      moduleId,
      name: typeof c.name === "string" && c.name ? c.name : getModule(moduleId).name.nl,
      input: c.input ?? newCalculation(moduleId).input,
      createdAt: typeof c.createdAt === "string" ? c.createdAt : now,
      updatedAt: typeof c.updatedAt === "string" ? c.updatedAt : now,
      ...(Array.isArray(c.cptRefs) ? { cptRefs: c.cptRefs as string[] } : {}),
      ...(Array.isArray(c.boreRefs) ? { boreRefs: c.boreRefs as string[] } : {}),
      ...(placement ? { placement } : {}),
    };
  });
}

/** Normaliseert een project uit tekst of object; sonderingen en boringen mogen ook als bron ({content, filename}). */
export function loadProject(source: ProjectSource): Project {
  if (typeof source === "string") return readProject(source);
  if (source && typeof source === "object" && typeof (source as { content?: unknown }).content === "string") return readProject((source as { content: string }).content);
  if (!isProjectObject(source)) throw new Error("project must be the project file text, {content}, or {meta, cpts, bores, calculations}");
  const s = source as ProjectParts;
  const cpts = (s.cpts ?? []).map(toCpt);
  const bores = (s.bores ?? []).map(toBore);
  for (const [name, list] of [["CPT", cpts], ["bore", bores]] as const)
    if (new Set(list.map((x) => x.id)).size !== list.length) throw new Error(`Duplicate ${name} id in the project`);
  return {
    meta: projectMetaFrom({ date: new Date().toISOString().slice(0, 10), ...(s.meta ?? {}) }),
    cpts, bores,
    calculations: calculationsOf(s.calculations),
    layout: (s.layout ?? {}) as ProjectLayout,
    ...(s.subsurface ? { subsurface: s.subsurface } : {}),
  };
}

/** Het projectbestand als tekst (.ifcgeo, schema ifcgis-0.4): dezelfde inhoud als de app opslaat; de app opent het. */
export function saveProject(source: ProjectSource): string {
  const p = loadProject(source);
  const payload = buildProjectPayload({
    meta: p.meta, cpts: p.cpts, bores: p.bores, calculations: p.calculations, layout: p.layout,
    ...(p.subsurface ? { subsurface: p.subsurface } : {}),
  });
  (payload.header as Record<string, unknown>).originating_system = `Open Geotechniek Studio ${__OGS_VERSION__} (headless)`;
  return JSON.stringify(payload, null, 2);
}

/** Korte inhoud van een project: wat erin zit, zonder meetreeksen. */
export function projectSummary(source: ProjectSource) {
  const p = loadProject(source);
  return {
    meta: p.meta,
    cpts: p.cpts.map((c) => ({ id: c.id, source_file: c.metadata.source_file, points: c.points.length, position: c.position ?? null, depth: c.points.reduce((m, x) => Math.max(m, x.depth), 0), dissipationTests: c.dissipation_tests?.length ?? 0 })),
    bores: p.bores.map((b) => ({ id: b.id, source_file: b.metadata.source_file, layers: b.layers.length, position: b.position ?? null })),
    calculations: p.calculations.map((c) => ({ id: c.id, moduleId: c.moduleId, name: c.name, placement: c.placement?.kind ?? null, placeable: placementKindFor(c.moduleId) })),
    layout: Object.keys(p.layout).filter((k) => p.layout[k] !== undefined),
    subsurface: !!p.subsurface,
  };
}

const contextOf = (p: Project, lang?: string) => ({
  cpts: p.cpts,
  project: p.meta,
  calculations: p.calculations.map((c) => ({ id: c.id, moduleId: c.moduleId, name: c.name, input: c.input })),
  lang,
});

export interface ProjectCalculationResult extends ComputeResult { id: string; name: string }

/** Rekent alle berekeningen van het project door, met de sonderingen en de andere berekeningen van het project als context. */
export function computeProject(source: ProjectSource, options: { lang?: string; full?: boolean; only?: string[] } = {}): { project: ProjectMeta; calculations: ProjectCalculationResult[] } {
  const p = loadProject(source);
  const ctx = contextOf(p, options.lang);
  const calcs = p.calculations.filter((c) => !options.only?.length || options.only.includes(c.id));
  return {
    project: p.meta,
    calculations: calcs.map((c) => {
      if (!MODULE_IDS.includes(c.moduleId)) return { id: c.id, name: c.name, moduleId: c.moduleId, moduleVersion: __OGS_VERSION__, inputVersion: 1, ok: false, error: `Unknown module "${c.moduleId}"`, status: null, checks: [], governingUc: null, passes: null, result: null, validation: { valid: false, errors: [] }, messages: [] };
      const r = compute(c.moduleId, c.input, ctx);
      return { id: c.id, name: c.name, ...r, ...(options.full ? {} : { result: undefined }) };
    }),
  };
}

export interface ProjectReportOptions {
  /** "cpts": het sonderingsrapport (met boorstaten); een berekening-id: het rapport van die berekening; "all" (standaard): alles. */
  part?: string;
  /** Onderdelen van het sonderingsrapport; "sondeerrapport" = de vaste opbouw van het lint Sondeerbedrijf. */
  sections?: Partial<ReportSections> | "sondeerrapport";
  lang?: string;
  brand?: Partial<ReportBrand>;
}

export interface ReportFile { filename: string; mimeType: "application/pdf"; bytes: Uint8Array }

const safe = (name: string) => name.replace(/[\\/:*?"<>|]+/g, "_").trim() || "rapport";

/** De PDF-rapporten van het project: het sonderingsrapport en per berekening het rapport, zoals de app ze exporteert. */
export async function projectReports(source: ProjectSource, options: ProjectReportOptions = {}): Promise<ReportFile[]> {
  const p = loadProject(source);
  const part = options.part ?? "all";
  const out: ReportFile[] = [];
  if ((part === "all" || part === "cpts") && (p.cpts.length || p.bores.length)) {
    const sections = options.sections === "sondeerrapport" ? { ...CPT_REPORT_SECTIONS } : (options.sections ?? {});
    const bytes = await cptReport(p.cpts, { project: p.meta, sections, bores: p.bores, lang: options.lang, brand: options.brand });
    out.push({ filename: `${safe(p.meta.title || "sonderingsrapport")}.pdf`, mimeType: "application/pdf", bytes });
  }
  const ctx = contextOf(p, options.lang);
  for (const c of p.calculations) {
    if (part !== "all" && part !== c.id) continue;
    if (!MODULE_IDS.includes(c.moduleId)) continue;
    const bytes = reportSync(c.moduleId, c.input, { ...ctx, brand: options.brand });
    out.push({ filename: `${safe(c.name || reportFileName(c.moduleId, c.input))}.pdf`, mimeType: "application/pdf", bytes });
  }
  if (!out.length) throw new Error(part === "all" ? "The project has no CPTs, bores or calculations" : part === "cpts" ? "The project has no CPTs or bores" : `No calculation "${part}" in the project`);
  return out;
}

/**
 * Het project als IFC5-bestand (IFCX alpha), zoals IFC > IFCX exporteren: sonderingen als IfcBorehole met
 * laagindeling, het 3D-grondmodel, de draagkrachtige laag, palen en geplaatste berekeningen. Met
 * `subsurface: true` het ondergrondmodel (IfcGeomodel met strata, peilbuizen) zoals IFC > Ondergrondmodel.
 */
export function projectIfcx(source: ProjectSource, options: { subsurface?: boolean; timestamp?: string } = {}): { filename: string; text: string } {
  const p = loadProject(source);
  if (!p.cpts.length) throw new Error("The project has no CPTs; IFCX needs at least one CPT with RD coordinates");
  const { doc, model } = buildDocumentIfcx({ meta: p.meta, cpts: p.cpts }, p.calculations, options.timestamp);
  if (!options.subsurface) return { filename: ifcxFileName(p.meta.title), text: stringifyIfcx(doc) };
  if (!model) throw new Error("No 3D soil model could be built from these CPTs (RD coordinates needed)");
  const ifcx = buildSubsurfaceIfcx({
    model, subsurface: parseSubsurface(p.subsurface),
    project: { title: p.meta.title || "Project", number: p.meta.project_number, author: p.meta.author },
    timestamp: options.timestamp,
  });
  return { filename: `ondergrond-${(p.meta.project_number || p.meta.title || "project").replace(/[^\w-]+/g, "-")}.ifcx`, text: JSON.stringify(ifcx) };
}

/**
 * De geplaatste berekeningen (palen, damwanden, funderingen) als CAD-objecten in RD [m], op de lagen en
 * met de kleuren van de DWG-export van de situatietekening. Het formaat is dat van de legacy `--serve`
 * endpoint `/api/export/dwg`, die er DXF/DWG van maakt.
 */
export function projectPlacements(source: ProjectSource) {
  const p = loadProject(source);
  return {
    format: "dxf",
    entities: placementEntities(p.calculations),
    layer_colors: { ...PLACEMENT_DWG_COLORS },
    placed: p.calculations.filter((c) => c.placement).map((c) => ({ id: c.id, name: c.name, moduleId: c.moduleId, placement: c.placement })),
  };
}
