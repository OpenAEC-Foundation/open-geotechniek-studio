// The module of the tool: its document, and what every command does to it. The screen, the command line, an assistant and the
// API all come here (openaec/GIDS.md). It runs in the window and without one, so nothing here or in what it imports
// touches window, document, React, a store of the screen or @tauri-apps.
import "./surroundings";
import "../i18n/headless";
import i18next from "i18next";
import proj4 from "proj4";
import { boreFacts, cptFacts, previewHtml } from "./preview";
import { host } from "../openaec-kit/host";
import { newId } from "../openaec-kit/ids";
import type { Params } from "../openaec-kit/session";
import { nodesText, SEPARATE, writeNodes, type NodePaths } from "../ifcx/projectNodes";
import { PROJECT_FILE } from "../ifcx/schema";
import { bearingCriterion, documentIfcxText } from "../ifcx/documentIfcx";
import { hasForeignNodes, parseCptSnapshot, readJson, readProjectFile, validateBore, validateCpt, type Layout } from "../types/projectFile";
import { withDrawing } from "./drawing";
import type { Cpt, ProjectMeta, ReportTexts } from "../types/cpt";
import { looksLikeBoringXml, parseBhrgtXml, type Bore } from "../types/bore";
import { looksLikeGef, parseGef } from "../types/gefParser";
import { calendarDate } from "../types/calendarDate";
import { looksLikeGefBore, parseGefBore } from "../types/gefBoreParser";
import { looksLikeBroCptXml, parseBroCptXmlMany } from "../types/broCptParser";
import { exportGef } from "../types/gefWriter";
import { decodeSource } from "../utils/sourceEncoding";
import { analyzeLayers } from "../utils/layerAnalysis";
import { generateBrowserReport } from "../utils/browserReport";
import { DEFAULT_SECTIONS, type ReportSections } from "../store/reportSectionsState";
import { attachValidation, diagnosticsCsv, validationOf, type Diagnostic } from "../validation/report";
import { analyseDissipation } from "../dissipatie/analysis";
import { belongsToCpt, coneAreaFromFile, withDissipationTest, withoutDissipationTest, withTestChange } from "../dissipatie/cptDissipation";
import { looksLikeGefDissipation, parseGefDissipation } from "../dissipatie/gefDissipation";
import { CALC_CORES, getCalcCore } from "../calc/framework/cores";
import { calculationPatch } from "../calc/framework/inputPatch";
import { fromIfcxArray, toIfcxArray, unreadCalculations } from "../calc/framework/persistence";
import type { CalculationInstance, ProjectContext } from "../calc/framework/types";
import { parsePlacement, placementKindFor, type Placement } from "../placement/types";
import { chooseLevels, computeCapacityMatrix, defaultCapacityConfig, invalidReason } from "../calc/modules/pile-bearing-capacity/capacity-table";
import { buildSoilModel } from "../components/soil3d/soilModel";
import { buildSubsurfaceIfcx } from "../components/soil3d/subsurface/ifcx";
import { emptySubsurface, parseSubsurface, readsSubsurface } from "../components/soil3d/subsurface/data";
import { tensionSource } from "../calc/modules/pile-bearing-capacity/pile-advice";
import { buildPilePlanExport } from "../calc/modules/pile-bearing-capacity/pile-plan-export";
import type { PileInput } from "../calc/modules/pile-bearing-capacity/types";
import { projectAdvice } from "../calc/modules/pile-bearing-capacity/pile-advice";
import type { LateralInput } from "../calc/modules/laterally-loaded-pile/compute";
import { optimizerSummary, runOptimizer, settingsFor, withOptimized, withoutOutcomes, type OptimizerSettings } from "../calc/modules/laterally-loaded-pile/optimizer";
import { foundationAdvice } from "../calc/modules/foundation-advice/pile-options";
import { prefillSupplement } from "../broExport/broCptSupplement";
import { writeBroCptXml } from "../broExport/broCptWriter";
import { catalogToIfcgisLayers, withMapLayer, type ProjectMap } from "../utils/gisLayerCatalog";
import { RD_PROJ } from "../utils/rd";

type Json = Record<string, unknown>;

/** Het project zoals het in het bestand staat, met de delen die de opdrachten wijzigen apart. */
export interface Project {
  meta: ProjectMeta;
  /** Projectvelden die deze versie niet kent. */
  otherMeta: Json;
  cpts: Map<string, Cpt>;
  bores: Map<string, Bore>;
  calculations: CalculationInstance[];
  unread: unknown[];
  /** De tekening, het titelblok, de ondergrond en wat er verder in het bestand stond. */
  rest: Json;
}

/** Velden die elk voor zich iets zeggen: twee mensen mogen er ieder een wijzigen. */
export const separate = SEPARATE;

const empty = (author = ""): Project => ({
  meta: { title: i18next.t("common:newProjectTitle", { defaultValue: "Nieuw project" }), client: "", location: "", project_number: "", author, date: new Date().toISOString().slice(0, 10) },
  otherMeta: {}, cpts: new Map(), bores: new Map(), calculations: [], unread: [], rest: {},
});
let project = empty();
let paths: NodePaths = new Map();
/** Waar een project uit komt. */
interface Origin {
  /** De opbouw waarin het bestand van dit formaat stond. Een ouder formaat wordt alleen in zijn eigen bestand geschreven. */
  layouts: Map<string, Layout>;
  /** Een ouder bestand met het project op één plek, als er ook iets van een ander in staat: dat gaat mee naar elk formaat. */
  whole: Json | null;
}
const newOrigin = (): Origin => ({ layouts: new Map(), whole: null });
let origin = newOrigin();
/** Bij ongedaan maken en bij een ander tabblad komt alleen de tekst terug die deze module schreef. Hier staat waar die bij hoort. */
const origins = new Map<string, Origin>();
const wholeKey = (layout: Layout, file: Json) => `whole ${layout.kind === "embedded" ? layout.path : String((file.header as Json).id)}`;

/** The document, for the screen: read it again when `subscribe` of the session calls. */
export const getProject = () => project;

export function create(): void {
  // Wie verder werkt in een nieuw project, is meestal dezelfde persoon.
  project = empty(project.meta.author);
  // De kaartlagen gaan mee voor andere tools die het bestand openen.
  project.rest = { gis: { epsg: 28992, name: "Amersfoort / RD New", center: null, layers: catalogToIfcgisLayers() } };
  paths = new Map();
  origin = newOrigin();
}

export function open(text: string, kind: string): void {
  // Een losse sondering of boring in een eigen tabblad.
  if (kind === "cpt" || kind === "bore") {
    const one: unknown = JSON.parse(text);
    if (kind === "cpt") validateCpt(one);
    else validateBore(one);
    create();
    if (kind === "cpt") project.cpts.set((one as Cpt).id, one as Cpt);
    else project.bores.set((one as Bore).id, one as Bore);
    project.meta.title = (one as Cpt | Bore).id;
    return;
  }
  const read = readProjectFile(text);
  const { project: header, cpts, bores, calculations, ...rest } = read.project as unknown as Json & { project: Json; cpts?: Cpt[]; bores?: Bore[] };
  const { title, client, location, project_number, author, date, report_texts, ...otherMeta } = header;
  const word = (value: unknown) => (typeof value === "string" ? value : "");
  // Vanaf hier kan er niets meer misgaan: het vorige document maakt plaats.
  project = {
    meta: {
      title: word(title), client: word(client), location: word(location), project_number: word(project_number), author: word(author), date: word(date),
      ...(report_texts ? { report_texts: report_texts as ReportTexts } : {}),
    },
    otherMeta,
    cpts: new Map((cpts ?? []).map((cpt) => [cpt.id, cpt])),
    bores: new Map((bores ?? []).map((bore) => [bore.id, bore])),
    calculations: fromIfcxArray(calculations),
    unread: unreadCalculations(calculations),
    rest,
  };
  paths = read.paths ?? new Map();
  const layout: Layout = read.layout ?? { kind: "nodes" };
  const file = layout.kind === "embedded" || layout.kind === "header" ? readJson(text) as Json : null;
  const whole = file && hasForeignNodes(text) ? file : null;
  // Een bestand met nodes van een ander past niet in een ouder formaat.
  const key = whole ? wholeKey(layout, whole) : layout.kind === "nodes" && !hasForeignNodes(text) ? paths.get("project") : undefined;
  origin = (kind === "ifcx" && key !== undefined && origins.get(key)) || newOrigin();
  origin.layouts.set(kind, layout);
  origin.whole = whole;
  if (whole) {
    origin.layouts.set("ifcx", layout);
    origins.set(key!, origin);
  }
}

function payload(nodes = false): Json {
  const { meta, otherMeta, cpts, bores, calculations, unread, rest } = project;
  return {
    ...(!nodes && { header: { schema: "ifcgis-0.4", originating_system: "Open Geotechniek Studio", timestamp: "" } }),
    crs: { epsg: 28992, name: "Amersfoort / RD New" },
    ...rest,
    project: { type: "OpenGeoProject", ...otherMeta, ...meta, date: meta.date.slice(0, 10) },
    cpts: [...cpts.values()],
    bores: [...bores.values()],
    calculations: [...toIfcxArray(calculations), ...unread],
  };
}

export function write(kind: string): string {
  // Een nieuw .ifcgeo heeft dezelfde inhoud als .ifcx, zodat een ander programma er het funderingsadvies uit leest.
  const layout = origin.layouts.get(kind) ?? (kind === "ifcx" || kind === "ifcgeo" ? { kind: "nodes" as const } : null);
  if (!layout) throw new Error(`Een nieuw bestand gaat in .ifcx of .ifcgeo; .${kind} wordt alleen bijgewerkt als het project eruit komt.`);
  // Het berekende advies gaat mee voor andere tools; bij het openen rekent deze module het zelf weer uit.
  if (layout.kind === "nodes") {
    const text = nodesText(writeNodes({ ...payload(true), advice: projectAdvice(project.calculations, project.cpts) }, paths));
    origins.set(paths.get("project")!, origin);
    return text;
  }
  if (layout.kind === "plain") return JSON.stringify(payload(), null, 2);
  if (origin.whole) {
    const { whole } = origin, header = whole.header as { metadata?: Json };
    if (layout.kind === "header") return JSON.stringify({ ...whole, header: { ...header, metadata: { ...header.metadata, openGeoStudio: payload() } } });
    return JSON.stringify({ ...whole, data: (whole.data as { path: string; attributes: Json }[]).map((node) => (node.path !== layout.path ? node : {
      ...node, attributes: { ...node.attributes, [PROJECT_FILE]: { ...node.attributes[PROJECT_FILE] as Json, content: payload() } },
    })) });
  }
  // Een ouder bestand met het hele project op één plek; openaec-file zet dit terug zonder de rest te wijzigen.
  return JSON.stringify(layout.kind === "header"
    ? { header: { metadata: { openGeoStudio: payload() } }, imports: [], schemas: {}, data: [] }
    : { header: {}, imports: [], schemas: {}, data: [{ path: layout.path, attributes: { "bsi::ifc::prop::Name": project.meta.title || "Project", [PROJECT_FILE]: { content: payload() } } }] });
}

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;
const context = (selected?: string | null): ProjectContext => ({
  cpts: project.cpts, activeCptId: selected && project.cpts.has(selected) ? selected : project.cpts.keys().next().value ?? null, projectMeta: project.meta, calculations: project.calculations,
});
function cptOf(id: unknown): Cpt {
  const cpt = project.cpts.get(String(id));
  if (!cpt) throw new Error(`Sondering ${id} zit niet in dit project.`);
  return cpt;
}
function boreOf(id: unknown): Bore {
  const bore = project.bores.get(String(id));
  if (!bore) throw new Error(`Boring ${id} zit niet in dit project.`);
  return bore;
}
function calculationOf(id: unknown) {
  const instance = project.calculations.find((one) => one.id === id);
  if (!instance) throw new Error(`Berekening ${id} zit niet in dit project.`);
  const core = getCalcCore(instance.moduleId);
  if (!core) throw new Error(`Rekenmodule ${instance.moduleId} zit niet in deze versie.`);
  return { instance, core };
}
function pileCalculation(id: unknown): PileInput {
  const { instance } = calculationOf(id);
  if (instance.moduleId !== "pile-bearing-capacity") throw new Error("Dit kan alleen met een berekening van het paaldraagvermogen.");
  return instance.input as PileInput;
}
/** De uitkomst in het kort, zoals onder het invoerscherm. */
function outcome(instance: CalculationInstance) {
  const core = getCalcCore(instance.moduleId);
  if (!core) return { module: instance.moduleId, unknown: true };
  try {
    const result = core.compute(instance.input, context());
    return { module: instance.moduleId, status: core.statusLine?.(result), checks: core.checks?.(instance.input, result) ?? [] };
  } catch (error) {
    return { module: instance.moduleId, status: { text: error instanceof Error ? error.message : String(error), ok: false } };
  }
}
const changed = <T,>(before: T, after: T) => JSON.stringify(before) !== JSON.stringify(after);
const withDiagnostics = (cpt: Cpt, diagnostics: Diagnostic[]): Cpt => {
  const report = validationOf(cpt);
  return report && diagnostics.length ? attachValidation(cpt, { ...report, diagnostics: [...diagnostics, ...report.diagnostics] }) : cpt;
};

async function importCpt({ path, replace }: Params) {
  const name = fileName(String(path));
  const { text, diagnostics } = decodeSource(await host.readBytes(String(path)));
  if (looksLikeGefDissipation(text)) {
    const test = parseGefDissipation(text, name);
    const cpt = [...project.cpts.values()].find((one) => belongsToCpt(test, one));
    if (!cpt) throw new Error(`${name} is een dissipatietest bij sondering ${test.parent_file ?? test.test_id ?? "?"}. Voeg eerst die sondering toe.`);
    project.cpts.set(cpt.id, withDissipationTest(cpt, test));
    return { ids: [cpt.id], dissipationTest: test.id };
  }
  const cpts = looksLikeGefBore(text) ? [] : looksLikeGef(text) ? [parseGef(text, name)]
    : /\.ifcgeo$/i.test(name) ? [parseCptSnapshot(text)] : looksLikeBroCptXml(text) ? parseBroCptXmlMany(text, name) : [];
  if (!cpts.length) throw new Error(`${name} is geen sondering in GEF of BRO-XML.`);
  const there = cpts.filter((cpt) => project.cpts.has(cpt.id));
  if (there.length && replace !== true) throw new Error(`Sondering ${there.map((cpt) => cpt.id).join(", ")} zit al in het project. Geef replace: true om te vervangen.`);
  for (const cpt of cpts) project.cpts.set(cpt.id, withDiagnostics(cpt, diagnostics));
  return imported(cpts, diagnostics);
}
export const imported = (cpts: Cpt[], diagnostics: Diagnostic[] = []) => ({ ids: cpts.map((cpt) => cpt.id), warnings: cpts.flatMap((cpt) => validationOf(cpt)?.diagnostics.map((one) => one.message) ?? []).concat(diagnostics.map((one) => one.message)).slice(0, 20) });

/** Een ding met de gegeven velden gewijzigd; `null` haalt een veld weg. */
const withChanges = <T extends object>(one: T, changes: unknown): T =>
  Object.fromEntries(Object.entries({ ...one, ...(changes as Json) }).filter(([, value]) => value !== null && value !== undefined)) as T;

/** Zet een gewijzigd ding op zijn plek. Bij een andere naam blijft het in het bestand hetzelfde ding. */
function put<T extends { id: string }>(all: Map<string, T>, kind: string, was: string, now: T): Map<string, T> {
  if (was === now.id) return new Map(all).set(was, now);
  if (all.has(now.id)) throw new Error(`${now.id} zit al in het project.`);
  const path = paths.get(`${kind} ${was}`);
  if (path) paths.set(`${kind} ${now.id}`, path);
  paths.delete(`${kind} ${was}`);
  return new Map([...all].map(([id, one]) => (id === was ? [now.id, now] : [id, one])));
}

/** Controleer alleen ingevoerde datums. Een oud bestand mag ook met een ongeldige datum open. */
function checkDate(value: unknown, previous?: unknown) {
  if (value === previous || value == null || value === "" || calendarDate(value)) return;
  throw new Error("Geef een bestaande datum in de vorm YYYY-MM-DD.");
}

function boreDates(metadata: Bore["metadata"] | undefined, previous?: Bore["metadata"]) {
  checkDate(metadata?.description_date, previous?.description_date);
  checkDate(metadata?.start_date, previous?.start_date);
  checkDate(metadata?.end_date, previous?.end_date);
}

function addCpt({ cpt: given, replace }: Params) {
  validateCpt(given);
  checkDate(given.metadata.date);
  if (project.cpts.has(given.id) && replace !== true) throw new Error(`Sondering ${given.id} zit al in het project. Geef replace: true om te vervangen.`);
  project.cpts.set(given.id, given);
  return { id: given.id };
}
function updateCpt({ id, changes }: Params) {
  const previous = cptOf(id), cpt = withChanges(previous, changes);
  validateCpt(cpt);
  checkDate(cpt.metadata.date, previous.metadata.date);
  project.cpts = put(project.cpts, "cpt", String(id), cpt);
  return { id: cpt.id };
}
function addBore({ bore: given, replace }: Params) {
  validateBore(given);
  boreDates(given.metadata);
  if (project.bores.has(given.id) && replace !== true) throw new Error(`Boring ${given.id} zit al in het project. Geef replace: true om te vervangen.`);
  project.bores.set(given.id, given);
  return { id: given.id };
}
function updateBore({ id, changes }: Params) {
  const previous = boreOf(id), bore = withChanges(previous, changes);
  validateBore(bore);
  boreDates(bore.metadata, previous.metadata);
  project.bores = put(project.bores, "bore", String(id), bore);
  return { id: bore.id };
}

export const broId = (id: unknown, start: string) => {
  if (!new RegExp(`^${start}\\d{12}$`).test(String(id))) throw new Error(`Een BRO-nummer hiervoor is ${start} met twaalf cijfers.`);
  return String(id);
};
async function importBroCpt({ id, replace }: Params) {
  const name = broId(id, "CPT");
  const cpts = parseBroCptXmlMany(await host.call<string>("bro.cpt", { id: name }), `${name}.xml`);
  for (const cpt of cpts) addCpt({ cpt, replace });
  return imported(cpts);
}
async function importBroBore({ id, replace }: Params) {
  const name = broId(id, "BHR");
  return addBore({ bore: parseBhrgtXml(await host.call<string>("bro.bore", { id: name }), `${name}.xml`), replace });
}

const cell = (value: unknown) => (value === undefined || value === null ? "" : String(value));
async function exportCsv({ id, path }: Params) {
  const columns = ["depth", "depth_nap", "qc", "fs", "rf", "u2", "inclination"] as const;
  const rows = cptOf(id).points.map((point) => columns.map((column) => cell(point[column])).join(","));
  return { path: await host.writeText(String(path), "csv", `${columns.join(",")}\n${rows.map((row) => `${row}\n`).join("")}`) };
}
async function exportGeojson({ ids, path }: Params) {
  const cpts = ids === undefined ? [...project.cpts.values()] : (ids as string[]).map(cptOf);
  const features = cpts.flatMap((cpt) => (cpt.position ? [{
    type: "Feature",
    properties: { id: cpt.id, z_nap: cpt.position.z_nap, max_depth: cpt.points.reduce((most, point) => Math.max(most, point.depth), 0), date: cpt.metadata.date, source_file: cpt.metadata.source_file },
    geometry: { type: "Point", coordinates: proj4(RD_PROJ, "WGS84", [cpt.position.x_rd, cpt.position.y_rd]) },
  }] : []));
  return { path: await host.writeText(String(path), "geojson", JSON.stringify({ type: "FeatureCollection", features }, null, 2)), count: features.length };
}
async function exportBro({ id, path }: Params) {
  const cpt = cptOf(id), today = new Date().toISOString().slice(0, 10);
  const { xml, warnings } = writeBroCptXml(cpt, prefillSupplement(cpt), { today });
  return { path: await host.writeText(String(path), "xml", xml), warnings };
}

const drawing = () => ({ drawing: project.rest.tekening ?? null, titleBlock: project.rest.title_block ?? null });
function updateDrawing({ drawing: changes, titleBlock }: Params) {
  checkDate((titleBlock as Json | undefined)?.date, (project.rest.title_block as Json | undefined)?.date);
  project.rest = withDrawing(project.rest, changes as Json | undefined, titleBlock as Json | undefined, project.meta);
  const { gis, tekening } = project.rest as { gis?: Json; tekening?: Json };
  if (gis?.center === null && tekening?.center) project.rest = { ...project.rest, gis: { ...gis, center: tekening.center } };
  return drawing();
}

const subsurface = () => (project.rest.subsurface ?? null) as Json | null;
function updateSubsurface({ changes }: Params) {
  const now = subsurface();
  type Model = Partial<import("../components/soil3d/subsurface/data").SubsurfaceData>;
  const previous = (now as Model | null)?.wells;
  for (const well of (changes as Model).wells ?? []) {
    const stats = previous?.find(one => one.id === well.id)?.stats;
    checkDate(well.stats?.first, stats?.first);
    checkDate(well.stats?.last, stats?.last);
  }
  if (now && now.schema !== "ogs.subsurface/1") throw new Error("Dit bestand heeft ondergrondgegevens van een nieuwere versie. Werk de app bij om ze te wijzigen.");
  const next = { schema: "ogs.subsurface/1", area: null, regis: null, geotop: null, wells: null, fetched: {}, ...now, ...(changes as Json) } as Json;
  next.groundwater = { phreaticNap: null, heads: [], source: null, ...(now?.groundwater as Json | undefined), ...((changes as Json).groundwater as Json | undefined) };
  project.rest = { ...project.rest, subsurface: next };
  return { groundwater: next.groundwater };
}

async function importBore({ path, replace }: Params) {
  const name = fileName(String(path)), { text } = decodeSource(await host.readBytes(String(path)));
  const bore = looksLikeGefBore(text) ? parseGefBore(text, name) : looksLikeBoringXml(text) ? parseBhrgtXml(text, name) : null;
  if (!bore) throw new Error(`${name} is geen boring in GEF of BRO-XML.`);
  if (project.bores.has(bore.id) && replace !== true) throw new Error(`Boring ${bore.id} zit al in het project. Geef replace: true om te vervangen.`);
  project.bores.set(bore.id, bore);
  return { id: bore.id, layers: bore.layers.length };
}

function dissipationTest({ cptId, testId }: Params) {
  const cpt = cptOf(cptId), test = cpt.dissipation_tests?.find((one) => one.id === testId);
  if (!test) throw new Error(`Dissipatietest ${testId} hoort niet bij sondering ${cptId}.`);
  return { cpt, test };
}

function updateProject(params: Params) {
  const { introduction, levelling, groundwater, number, ...fields } = params as Record<string, string | undefined>;
  const meta: ProjectMeta = { ...project.meta, ...fields, ...(number === undefined ? {} : { project_number: number }) };
  checkDate(fields.date, project.meta.date);
  const given = Object.entries({ introduction, levelling, groundwater }).filter(([, text]) => text !== undefined);
  const texts = { ...meta.report_texts };
  for (const [key, text] of given) {
    if (text?.trim()) texts[key as keyof ReportTexts] = text;
    else delete texts[key as keyof ReportTexts];
  }
  if (Object.keys(texts).length) meta.report_texts = texts;
  else delete meta.report_texts;
  project.meta = meta;
  return meta;
}

/** De plaatsing uit een opdracht: `undefined` laat haar staan, `null` haalt haar weg. */
function placementOf(given: unknown, moduleId: string): Placement | null | undefined {
  if (given === undefined) return undefined;
  if (given === null || (typeof given === "object" && !Object.keys(given).length)) return null;
  const placement = parsePlacement(given), kind = placementKindFor(moduleId);
  if (!kind) throw new Error("Deze berekening heeft geen plaats in het project.");
  if (!placement || placement.kind !== kind) throw new Error(`De plaatsing van deze berekening is van de soort ${kind}, met coördinaten in RD.`);
  return placement;
}

function addCalculation({ module, name, input, id, complete, placement }: Params, selected?: string | null) {
  const core = getCalcCore(String(module));
  if (!core) throw new Error(`Onbekende rekenmodule ${module}. calculation.modules geeft ze.`);
  const requested = (input as Json | undefined)?.cptId;
  const ctx = context(typeof requested === "string" ? requested : selected);
  const now = new Date().toISOString();
  const instance: CalculationInstance = {
    id: freeId(id), moduleId: core.id, name: String(name ?? "").trim() || core.name,
    input: complete === true ? input ?? core.defaultInput(ctx) : calculationPatch(core.id, core.defaultInput(ctx), input ?? {}, ctx), createdAt: now, updatedAt: now,
  };
  const placed = placementOf(placement, core.id);
  if (placed) instance.placement = placed;
  project.calculations = [...project.calculations, instance];
  return { id: instance.id, name: instance.name, ...outcome(instance) };
}

/** Het id dat het scherm koos, of een nieuw. */
function freeId(id: unknown): string {
  if (project.calculations.some((one) => one.id === id)) throw new Error(`Berekening ${id} is er al.`);
  return id === undefined ? newId() : String(id);
}

function updateCalculation({ id, name, input, complete, placement }: Params) {
  const { instance } = calculationOf(id);
  const placed = placementOf(placement, instance.moduleId);
  const next: CalculationInstance = { ...instance, name: name === undefined ? instance.name : String(name).trim() || instance.name,
    input: input === undefined ? instance.input : complete === true ? input : calculationPatch(instance.moduleId, instance.input, input, context()) };
  if (placed) next.placement = placed;
  else if (placed === null) delete next.placement;
  if (!changed(instance, next)) return { id, ...outcome(instance) };
  next.updatedAt = new Date().toISOString();
  project.calculations = project.calculations.map((one) => (one === instance ? next : one));
  return { id, ...outcome(next) };
}

function changePile({ id, pileId, x, y, label, cptId }: Params, remove: boolean) {
  const { placement } = calculationOf(id).instance;
  const positions = placement?.kind === "piles" ? placement.positions : [];
  if (typeof pileId !== "string" || !pileId.trim()) throw new Error("Geef een paalnummer.");
  if (!remove && (!Number.isFinite(x) || !Number.isFinite(y))) throw new Error("Geef de positie van de paal in RD.");
  const found = positions.filter(p => p.id === pileId);
  if (found.length > 1) throw new Error(`Paalnummer ${pileId} komt meer dan eens voor.`);
  const previous = found[0];
  if (remove && !previous) throw new Error(`Paal ${pileId} staat niet in deze berekening.`);
  const pile = { ...previous, id: pileId, x, y, label: label ?? previous?.label, cptId: cptId ?? previous?.cptId };
  const next = remove ? positions.filter(p => p !== previous)
    : previous ? positions.map(p => p === previous ? pile : p) : [...positions, pile];
  return updateCalculation({ id, placement: { kind: "piles", positions: next } });
}

function duplicateCalculation({ id, newId: given }: Params) {
  const { instance } = calculationOf(id), now = new Date().toISOString();
  const copy = { ...structuredClone(instance), id: freeId(given), name: `${instance.name} (kopie)`, createdAt: now, updatedAt: now };
  project.calculations = project.calculations.flatMap((one) => (one === instance ? [one, copy] : [one]));
  return { id: copy.id, name: copy.name };
}

async function calculationReport({ id, path }: Params) {
  const { instance, core } = calculationOf(id);
  if (!core.buildReport) throw new Error(`${core.name} heeft geen rapport.`);
  const ctx = context();
  return { path: await host.writeBytes(String(path), "pdf", core.buildReport(instance.input, core.compute(instance.input, ctx), ctx)) };
}

function capacityMatrix(id: unknown) {
  const input = pileCalculation(id);
  return computeCapacityMatrix(input, project.cpts, defaultCapacityConfig(input, [...project.cpts.keys()]));
}
function capacityTable({ id }: Params) {
  const table = capacityMatrix(id);
  return {
    sizesMm: table.sizesMm, toeNaps: table.toeNaps, target: table.target, choices: chooseLevels(table),
    soundings: table.cpts.map((one) => ({
      cptId: one.cptId, missing: one.missing, note: one.profileNote,
      rcNetD: one.cells.map((row) => row.map((cell) => (cell.result.ok ? cell.result.summary.rcNetD : null))),
      reasons: one.cells.map((row) => row.map((cell) => (cell.result.ok ? null : invalidReason(cell.result.error, cell.result.errorCode)))),
    })),
  };
}
async function exportPilePlan({ id, cptsPath, advicePath }: Params) {
  const { cptsCsv, adviceCsv, ...about } = buildPilePlanExport(capacityMatrix(id), project.cpts, tensionSource(pileCalculation(id), project.calculations));
  if (!about.ids.length) throw new Error("Geen van de sonderingen heeft een RD-positie. Er is niets geëxporteerd.");
  return { cptsPath: await host.writeText(String(cptsPath), "csv", cptsCsv), advicePath: await host.writeText(String(advicePath), "csv", adviceCsv), ...about };
}

async function exportSubsurface({ path }: Params) {
  if (!project.cpts.size) throw new Error("Voeg eerst een sondering toe: het grondmodel komt daaruit.");
  const criterion = bearingCriterion(project.calculations);
  const model = buildSoilModel([...project.cpts.values()], { bearingQcMpa: criterion.qcMpa, bearingMinThicknessM: criterion.minThicknessM });
  const stored = project.rest.subsurface;
  const file = buildSubsurfaceIfcx({
    model, subsurface: readsSubsurface(stored) ? parseSubsurface(stored) : emptySubsurface(), project: { title: project.meta.title || "Project", number: project.meta.project_number, author: project.meta.author },
  });
  const strata = file.data.filter((one) => (one.attributes?.["bsi::ifc::class"] as { code?: string } | undefined)?.code === "IfcGeotechnicalStratum").length;
  return { path: await host.writeText(String(path), "ifcx", JSON.stringify(file)), strata, cpts: model.columns.length };
}
async function exportReport({ path, sections }: Params) {
  const chosen: ReportSections = { ...DEFAULT_SECTIONS, ...(sections as Partial<ReportSections> | undefined), bores: [...project.bores.values()] };
  return { path: await host.writeBytes(String(path), "pdf", await generateBrowserReport([...project.cpts.values()], project.meta, chosen)) };
}

async function exportModel({ path }: Params) {
  if (!project.cpts.size) throw new Error("Voeg eerst een sondering toe: het grondmodel komt daaruit.");
  const text = documentIfcxText({ id: "project", meta: project.meta, cpts: [...project.cpts.values()], calculations: project.calculations });
  return { path: await host.writeText(String(path), "ifcx", text) };
}

async function optimize({ id, settings }: Params) {
  const { instance } = calculationOf(id);
  if (instance.moduleId !== "laterally-loaded-pile") throw new Error("Dit kan alleen met een berekening van een horizontaal belaste paal.");
  const input = instance.input as LateralInput;
  const chosen = settingsFor(input, settings as Partial<OptimizerSettings> | undefined);
  const result = await runOptimizer(withoutOutcomes(input), chosen);
  const next = withOptimized(input, chosen, result);
  project.calculations = project.calculations.map((one) => (one === instance ? { ...instance, input: next, updatedAt: new Date().toISOString() } : one));
  return optimizerSummary(result);
}

const inspect = () => ({
  project: project.meta,
  cpts: [...project.cpts.values()].map(cptFacts),
  bores: [...project.bores.values()].map(boreFacts),
  calculations: project.calculations.map((one) => ({ id: one.id, name: one.name, ...outcome(one) })),
  other: Object.keys(project.rest),
});

const commands: Record<string, (params: Params, selected?: string | null) => unknown> = {
  "document.inspect": inspect,
  "document.preview": () => ({ html: previewHtml(project, (one) => outcome(one).status?.text ?? "") }),
  "project.update": updateProject,

  "cpt.import": importCpt,
  "cpt.importBro": importBroCpt,
  "cpt.add": addCpt,
  "cpt.get": ({ id }) => cptOf(id),
  "cpt.update": updateCpt,
  "cpt.layers": ({ id }) => analyzeLayers(cptOf(id)),
  "cpt.remove": ({ id }) => {
    cptOf(id);
    project.cpts.delete(String(id));
    return { usedBy: project.calculations.filter((one) => (one.input as Json | null)?.cptId === id).map((one) => ({ id: one.id, name: one.name })) };
  },
  "cpt.exportGef": async ({ id, path }) => {
    const { text, warnings } = exportGef(cptOf(id));
    return { path: await host.writeText(String(path), "gef", text), warnings };
  },
  "cpt.exportIfcgeo": async ({ id, path }) => ({ path: await host.writeText(String(path), "ifcgeo", JSON.stringify(cptOf(id), null, 2)) }),
  "cpt.exportBro": exportBro,
  "cpt.exportChecks": async ({ id, path }) => {
    const report = validationOf(cptOf(id));
    if (!report) throw new Error("Bij deze sondering is niet bewaard wat er bij het lezen is gevonden. Lees het bronbestand opnieuw in.");
    const csv = String(path).toLowerCase().endsWith(".csv");
    return { path: await host.writeText(String(path), csv ? "csv" : "json", csv ? diagnosticsCsv(report) : JSON.stringify(report, null, 2)) };
  },
  "cpt.exportLayers": async ({ id, path }) => {
    const { provenance, warnings } = analyzeLayers(cptOf(id));
    const interpretation = "Indicatieve qc/Rf-zones; handmatige grenzen zijn eigen interpretatie, geen grondsoortverificatie.";
    return { path: await host.writeText(String(path), "json", JSON.stringify({ ...provenance, warnings, interpretation }, null, 2)) };
  },
  "cpt.exportCsv": exportCsv,
  "cpt.exportGeojson": exportGeojson,

  "dissipation.get": (params) => {
    const { cpt, test } = dissipationTest(params);
    return { test, result: analyseDissipation(test, coneAreaFromFile(cpt)) };
  },
  "dissipation.update": (params) => {
    const { cpt, test } = dissipationTest(params);
    project.cpts.set(cpt.id, withTestChange(cpt, test.id, { settings: params.settings as Json | undefined, depth: params.depth as number | undefined }));
    return { result: analyseDissipation(dissipationTest(params).test, coneAreaFromFile(cpt)) };
  },
  "dissipation.remove": (params) => {
    const { cpt, test } = dissipationTest(params);
    project.cpts.set(cpt.id, withoutDissipationTest(cpt, test.id));
  },

  "bore.import": importBore,
  "bore.importBro": importBroBore,
  "bore.add": addBore,
  "bore.get": ({ id }) => boreOf(id),
  "bore.update": updateBore,
  "bore.remove": ({ id }) => {
    boreOf(id);
    project.bores.delete(String(id));
  },

  "calculation.modules": (_, selected) => CALC_CORES.map(({ id, name, subtitle, norm, status, defaultInput, buildReport }) => ({
    id, name, subtitle, norm, status, report: !!buildReport, input: defaultInput(context(selected)),
  })),
  "calculation.add": addCalculation,
  "calculation.get": ({ id }) => {
    const { instance, core } = calculationOf(id);
    return { ...instance, ...outcome(instance), result: core.compute(instance.input, context()) };
  },
  "calculation.update": updateCalculation,
  "calculation.placePile": params => changePile(params, false),
  "calculation.removePile": params => changePile(params, true),
  "calculation.duplicate": duplicateCalculation,
  "calculation.remove": ({ id }) => {
    if (!project.calculations.some((one) => one.id === id)) throw new Error(`Berekening ${id} zit niet in dit project.`);
    project.calculations = project.calculations.filter((one) => one.id !== id);
  },
  "calculation.report": calculationReport,
  "calculation.capacityTable": capacityTable,
  "calculation.foundationAdvice": ({ id }) => foundationAdvice(calculationOf(id).instance, project.calculations, project.cpts),
  "calculation.exportPilePlan": exportPilePlan,

  "calculation.optimize": optimize,

  "map.setLayer": ({ id, enabled, opacity }) => {
    if (typeof id !== "string" || !id.trim() || typeof enabled !== "boolean" || typeof opacity !== "number" || !(opacity >= 0 && opacity <= 1)) {
      throw new Error("Geef de kaartlaag, zichtbaarheid en dekking van 0 tot 1.");
    }
    const gis = withMapLayer(project.rest.gis as ProjectMap | undefined, id, enabled, opacity);
    project.rest = { ...project.rest, gis };
    return gis;
  },
  "map.update": ({ center, layers }) => {
    const gis = { ...project.rest.gis as Json, ...(center !== undefined && { center }), ...(layers !== undefined && { layers }) };
    project.rest = { ...project.rest, gis };
    return gis;
  },
  "drawing.get": drawing,
  "drawing.update": updateDrawing,
  "subsurface.get": subsurface,
  "subsurface.update": updateSubsurface,
  "subsurface.export": exportSubsurface,

  "report.export": exportReport,
  "model.export": exportModel,
};

export function run(id: string, params: Params, selected?: string | null): unknown {
  const command = commands[id];
  if (!command) throw new Error(`Unknown command ${id}.`);
  return command(params, selected);
}
