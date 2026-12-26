import i18next from "i18next";
import type { Cpt, ProjectMeta } from "./cpt";
import type { Bore } from "./bore";
import { migrateCpt } from "./cptMigration";
import { IFC_SCHEMAS, OWN_SCHEMAS, PROJECT_FILE } from "../ifcx/schema";
import { isNodeFile, readNodes, type NodePaths } from "../ifcx/projectNodes";

/**
 * De opbouw van een projectbestand. `nodes`: elk ding een eigen node, zoals een nieuw bestand. Ouder zijn `embedded` en
 * `header`, met het hele project op één plek in een IFCX, en `plain`, het project als gewone JSON.
 */
export type Layout = { kind: "nodes" } | { kind: "header" } | { kind: "plain" } | { kind: "embedded"; path: string };

const m = (key: string, nl: string, vars?: Record<string, unknown>) =>
  i18next.t(`import:${key}`, { defaultValue: nl, ...vars }) as string;

export interface ProjectFile {
  project: Partial<ProjectMeta>;
  cpts?: Cpt[];
  bores?: Bore[];
  tekening?: unknown;
  title_block?: unknown;
  calculations?: unknown[];
  gis?: unknown;
  deliverable?: unknown;
  crs?: unknown;
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function readJson(content: string): unknown {
  return JSON.parse(content.replace(/^\uFEFF/, ""));
}

interface Found {
  data: unknown;
  /** null: a file the app reads but never writes; saving asks for a new one. */
  layout: Layout | null;
  paths?: NodePaths;
}

/** Finds the project in each layout. In older IFCX it is on the project node or in the header; entity order is arbitrary. */
function find(value: unknown): Found {
  const plain: Found = { data: value, layout: { kind: "plain" } };
  if (!object(value)) return plain;
  if (value.schema === "ifcx-cpt-0.1" && Array.isArray(value.objects)) {
    const project = value.objects.find(item => object(item) && item.type === "IfcProject");
    if (!object(project)) throw new Error(m("project.ifcxMissingProject", "IFCX mist projectgegevens."));
    return { layout: null, data: {
      project: { ...project, title: project.name },
      cpts: value.objects.filter(item => object(item) && item.type === "OpenGeoCpt").map(item => ({
        id: item.id, position: item.position ?? undefined, points: item.points,
        metadata: { ...(object(item.metadata) ? item.metadata : {}), source_file: item.source_file, project_name: item.project_name,
          project_number: item.project_number, date: item.date, ground_level_nap: item.ground_level_nap },
      })),
    } };
  }
  if (Array.isArray(value.data)) {
    // In IFCX wint de laatste waarde.
    for (const entry of [...value.data].reverse()) {
      const stored = object(entry) && object(entry.attributes) ? entry.attributes[PROJECT_FILE] : undefined;
      if (object(stored) && stored.content !== undefined) return { data: stored.content, layout: { kind: "embedded", path: String(entry.path) } };
    }
  }
  const header = value.header;
  if (object(header) && object(header.metadata) && header.metadata.openGeoStudio !== undefined) {
    return { data: header.metadata.openGeoStudio, layout: { kind: "header" } };
  }
  if (isNodeFile(value)) {
    const { project, paths } = readNodes(value);
    return { data: project, layout: { kind: "nodes" }, paths };
  }
  return plain;
}

/** Whether an IFCX file holds something this app did not write, such as a node or an attribute of other software. */
export function hasForeignNodes(text: string): boolean {
  const file = readJson(text);
  if (!object(file) || !Array.isArray(file.data)) return true;
  const known = new Set([...Object.keys(OWN_SCHEMAS), ...Object.keys(IFC_SCHEMAS), "bsi::ifc::class", "bsi::ifc::prop::Name", "openaec::project::metadata", "openaec::cpt", "openaec::foundation::bearingAdvice",
    "bsi::ifc::presentation::diffuseColor", "bsi::ifc::presentation::opacity", "usd::usdgeom::mesh", "usd::usdgeom::basiscurves", "usd::xformop"]);
  const parts = new Set(["path", "children", "inherits", "attributes"]);
  return Object.keys(file).some(key => !["header", "imports", "schemas", "data"].includes(key)) || file.data.some(node => {
    if (!object(node)) return true;
    // Files from before the shared names: entities with a type, all written by this app.
    if (typeof node.path !== "string") return typeof node.type !== "string";
    const names = Object.keys(object(node.attributes) ? node.attributes : {});
    const made = /^[0-9a-f]{8}-[0-9a-f]{4}-8/.test(node.path) || names.some(name => name in OWN_SCHEMAS);
    return !made || Object.keys(node).some(key => !parts.has(key)) || names.some(name => !known.has(name));
  });
}

export function isProjectFile(value: unknown): boolean {
  const { data } = find(value);
  return object(data) && (object(data.project) || Array.isArray(data.cpts) || Array.isArray(data.data));
}

export function validateCpt(value: unknown): asserts value is Cpt {
  if (!object(value) || typeof value.id !== "string" || !value.id.trim() ||
      !object(value.metadata) || typeof value.metadata.source_file !== "string" ||
      !Array.isArray(value.points) || value.points.some(p => !object(p) || typeof p.depth !== "number" || !Number.isFinite(p.depth))) {
    throw new Error(m("project.invalidCpt", "Ongeldige sondering: id, metadata of meetpunten ontbreken."));
  }
  const channels = ["depth_nap", "qc", "fs", "rf", "u2", "inclination"];
  if ((value.points as Record<string, unknown>[]).some(point => channels.some(key =>
    point[key] != null && (typeof point[key] !== "number" || !Number.isFinite(point[key]))))) {
    throw new Error(m("project.invalidCptValues", "Ongeldige sondering: meetwaarden moeten eindige getallen zijn."));
  }
  validatePosition(value.position);
}

const isBore = (b: unknown): b is Bore => object(b) && typeof b.id === "string" && !!b.id && object(b.metadata) && Array.isArray(b.layers);

function validateLayers(bore: Bore): void {
  validatePosition(bore.position);
  if (typeof bore.metadata.source_file !== "string" || bore.layers.some(layer =>
    !object(layer) || typeof layer.top_depth !== "number" || !Number.isFinite(layer.top_depth) ||
    typeof layer.base_depth !== "number" || !Number.isFinite(layer.base_depth) ||
    layer.top_depth < 0 || layer.base_depth <= layer.top_depth || typeof layer.soil_name !== "string")) {
    throw new Error(m("project.invalidBoreLayers", "Ongeldige boorlagen."));
  }
}

export function validateBore(value: unknown): asserts value is Bore {
  if (!isBore(value)) throw new Error(m("project.invalidBoreList", "Ongeldige boringenlijst."));
  validateLayers(value);
}

function validatePosition(value: unknown): void {
  if (value == null) return;
  if (!object(value) || ["x_rd", "y_rd"].some(key => typeof value[key] !== "number" || !Number.isFinite(value[key])) ||
      (value.z_nap != null && (typeof value.z_nap !== "number" || !Number.isFinite(value.z_nap)))) {
    throw new Error(m("project.invalidPosition", "Ongeldige locatiecoördinaten.") + " x_rd, y_rd (RD New, EPSG:28992, m), [z_nap (m NAP)].");
  }
}

export function parseCptSnapshot(content: string): Cpt {
  const data = readJson(content);
  validateCpt(data);
  return migrateCpt(data);
}

export const parseProjectFile = (content: string): ProjectFile => readProjectFile(content).project;

export function readProjectFile(content: string): { project: ProjectFile; layout: Layout | null; paths?: NodePaths } {
  const { data, layout, paths } = find(readJson(content));
  if (!object(data) || !object(data.project)) {
    throw new Error(m("project.noProjectData", "Dit projectbestand bevat geen bewerkbare projectgegevens."));
  }
  for (const key of ["title", "client", "location", "project_number", "author", "date"]) {
    if (data.project[key] != null && typeof data.project[key] !== "string") {
      throw new Error(m("project.invalidField", "Ongeldig projectveld: {{field}}.", { field: key }));
    }
  }
  // Alleen de bekende tekstvelden valideren. Nieuwere velden gaan ongewijzigd mee.
  if (data.project.report_texts !== undefined) {
    const texts: Record<string, unknown> = object(data.project.report_texts) ? data.project.report_texts : {};
    const kept = Object.fromEntries(Object.entries(texts).filter(([key, value]) =>
      !["introduction", "levelling", "groundwater"].includes(key) || (typeof value === "string" && value.trim())));
    if (Object.keys(kept).length) data.project.report_texts = kept; else delete data.project.report_texts;
  }
  if (data.cpts !== undefined && !Array.isArray(data.cpts)) throw new Error(m("project.invalidCptList", "Ongeldige sonderingenlijst."));
  for (const cpt of (data.cpts ?? []) as unknown[]) validateCpt(cpt);
  if (data.cpts) data.cpts = (data.cpts as Cpt[]).map(migrateCpt);
  if (data.bores !== undefined && (!Array.isArray(data.bores) || !data.bores.every(isBore))) {
    throw new Error(m("project.invalidBoreList", "Ongeldige boringenlijst."));
  }
  for (const bore of (data.bores ?? []) as Bore[]) validateLayers(bore);
  for (const objects of [data.cpts ?? [], data.bores ?? []] as { id: string }[][]) {
    if (new Set(objects.map(item => item.id)).size !== objects.length) {
      throw new Error(m("project.duplicateId", "Dubbele object-id in projectbestand; import zou gegevens overschrijven."));
    }
  }
  return { project: data as unknown as ProjectFile, layout, paths };
}
