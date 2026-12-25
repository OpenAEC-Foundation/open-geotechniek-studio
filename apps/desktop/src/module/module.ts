// The module of the tool: its document, and what every command does to it. The screen, the command line, an assistant and the
// API all come here (openaec/GIDS.md). It runs in the window and without one, so nothing here or in what it imports
// touches window, document, React, a store of the screen or @tauri-apps.
import "./surroundings";
import "../i18n/headless";
import { boreFacts, cptFacts, previewHtml } from "./preview";
import { host } from "../openaec-kit/host";
import { newId } from "../openaec-kit/ids";
import type { Params } from "../openaec-kit/session";
import { nodesText, SEPARATE, writeNodes, type NodePaths } from "../ifcx/projectNodes";
import { PROJECT_FILE } from "../ifcx/schema";
import { documentIfcxText } from "../ifcx/documentIfcx";
import { hasForeignNodes, parseCptSnapshot, readProjectFile, type Layout } from "../types/projectFile";
import type { Cpt, ProjectMeta, ReportTexts } from "../types/cpt";
import { looksLikeBoringXml, parseBhrgtXml, type Bore } from "../types/bore";
import { looksLikeGef, parseGef } from "../types/gefParser";
import { looksLikeGefBore, parseGefBore } from "../types/gefBoreParser";
import { looksLikeBroCptXml, parseBroCptXmlMany } from "../types/broCptParser";
import { exportGef } from "../types/gefWriter";
import { decodeSource } from "../utils/sourceEncoding";
import { analyzeLayers } from "../utils/layerAnalysis";
import { generateBrowserReport } from "../utils/browserReport";
import { DEFAULT_SECTIONS, type ReportSections } from "../store/reportSectionsState";
import { attachValidation, validationOf, type Diagnostic } from "../validation/report";
import { analyseDissipation } from "../dissipatie/analysis";
import { belongsToCpt, coneAreaFromFile, withDissipationTest, withoutDissipationTest, withTestChange } from "../dissipatie/cptDissipation";
import { looksLikeGefDissipation, parseGefDissipation } from "../dissipatie/gefDissipation";
import { CALC_CORES, getCalcCore } from "../calc/framework/cores";
import { calculationPatch } from "../calc/framework/inputPatch";
import { fromIfcxArray, toIfcxArray, unreadCalculations } from "../calc/framework/persistence";
import type { CalculationInstance, ProjectContext } from "../calc/framework/types";
import { chooseLevels, computeCapacityMatrix, defaultCapacityConfig, invalidReason } from "../calc/modules/pile-bearing-capacity/capacity-table";
import { buildPilePlanExport } from "../calc/modules/pile-bearing-capacity/pile-plan-export";
import type { PileInput } from "../calc/modules/pile-bearing-capacity/types";
import { foundationAdvice } from "../calc/modules/foundation-advice/pile-options";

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

const empty = (): Project => ({
  meta: { title: "Nieuw project", client: "", location: "", project_number: "", author: "", date: new Date().toISOString().slice(0, 10) },
  otherMeta: {}, cpts: new Map(), bores: new Map(), calculations: [], unread: [], rest: {},
});
let project = empty();
let paths: NodePaths = new Map();
/** De opbouw waarin het bestand van dit formaat stond. Een ouder formaat wordt alleen in zijn eigen bestand geschreven. */
let layouts = new Map<string, Layout>();

/** The document, for the screen: read it again when `subscribe` of the session calls. */
export const getProject = () => project;

export function create(): void {
  project = empty();
  paths = new Map();
  layouts = new Map();
}

export function open(text: string, kind: string): void {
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
  // `undo` geeft de tekst die deze module zelf schreef. Alleen een bestand met iets van een ander past niet in een ouder formaat.
  if (kind !== "ifcx" || hasForeignNodes(text)) layouts = new Map();
  layouts.set(kind, read.layout ?? { kind: "nodes" });
}

function payload(): Json {
  const { meta, otherMeta, cpts, bores, calculations, unread, rest } = project;
  return {
    header: { schema: "ifcgis-0.4", originating_system: "Open Geotechniek Studio", timestamp: "" },
    crs: { epsg: 28992, name: "Amersfoort / RD New" },
    ...rest,
    project: { type: "OpenGeoProject", ...otherMeta, ...meta, date: meta.date.slice(0, 10) },
    cpts: [...cpts.values()],
    bores: [...bores.values()],
    calculations: [...toIfcxArray(calculations), ...unread],
  };
}

export function write(kind: string): string {
  const layout = layouts.get(kind) ?? (kind === "ifcx" ? { kind: "nodes" as const } : null);
  if (!layout) throw new Error(`Een nieuw bestand gaat in .ifcx; .${kind} wordt alleen bijgewerkt als het project eruit komt.`);
  if (layout.kind === "nodes") return nodesText(writeNodes(payload(), paths));
  if (layout.kind === "plain") return JSON.stringify(payload(), null, 2);
  // Een ouder bestand met het hele project op één plek; openaec-file zet dit terug zonder de rest te wijzigen.
  return JSON.stringify(layout.kind === "header"
    ? { header: { metadata: { openGeoStudio: payload() } }, imports: [], schemas: {}, data: [] }
    : { header: {}, imports: [], schemas: {}, data: [{ path: layout.path, attributes: { "bsi::ifc::prop::Name": project.meta.title || "Project", [PROJECT_FILE]: { content: payload() } } }] });
}

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;
const context = (): ProjectContext => ({
  cpts: project.cpts, activeCptId: project.cpts.keys().next().value ?? null, projectMeta: project.meta, calculations: project.calculations,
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
  return { ids: cpts.map((cpt) => cpt.id), warnings: cpts.flatMap((cpt) => validationOf(cpt)?.diagnostics.map((one) => one.message) ?? []).concat(diagnostics.map((one) => one.message)).slice(0, 20) };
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
  if (!meta.title.trim()) throw new Error("De projectnaam mag niet leeg zijn.");
  if (fields.date !== undefined && !/^(\d{4}-\d{2}-\d{2})?$/.test(fields.date)) throw new Error("Geef de datum als jjjj-mm-dd.");
  const given = Object.entries({ introduction, levelling, groundwater }).filter(([, text]) => text !== undefined);
  const texts = Object.fromEntries(Object.entries({ ...meta.report_texts, ...Object.fromEntries(given) }).filter(([, text]) => text?.trim()));
  if (Object.keys(texts).length) meta.report_texts = texts;
  else delete meta.report_texts;
  project.meta = meta;
  return meta;
}

function addCalculation({ module, name, input }: Params) {
  const core = getCalcCore(String(module));
  if (!core) throw new Error(`Onbekende rekenmodule ${module}. calculation.modules geeft ze.`);
  const now = new Date().toISOString();
  const instance: CalculationInstance = {
    id: newId(), moduleId: core.id, name: String(name ?? "").trim() || core.name,
    input: calculationPatch(core.id, core.defaultInput(context()), input ?? {}, context()), createdAt: now, updatedAt: now,
  };
  project.calculations = [...project.calculations, instance];
  return { id: instance.id, name: instance.name, ...outcome(instance) };
}

function updateCalculation({ id, name, input }: Params) {
  const { instance } = calculationOf(id);
  const next = { ...instance, name: name === undefined ? instance.name : String(name).trim() || instance.name,
    input: input === undefined ? instance.input : calculationPatch(instance.moduleId, instance.input, input, context()) };
  if (!changed(instance, next)) return { id, ...outcome(instance) };
  next.updatedAt = new Date().toISOString();
  project.calculations = project.calculations.map((one) => (one === instance ? next : one));
  return { id, ...outcome(next) };
}

function duplicateCalculation({ id }: Params) {
  const { instance } = calculationOf(id), now = new Date().toISOString();
  const copy = { ...structuredClone(instance), id: newId(), name: `${instance.name} (kopie)`, createdAt: now, updatedAt: now };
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
  const { cptsCsv, adviceCsv, ...about } = buildPilePlanExport(capacityMatrix(id), project.cpts);
  return { cptsPath: await host.writeText(String(cptsPath), "csv", cptsCsv), advicePath: await host.writeText(String(advicePath), "csv", adviceCsv), ...about };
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

const inspect = () => ({
  project: project.meta,
  cpts: [...project.cpts.values()].map(cptFacts),
  bores: [...project.bores.values()].map(boreFacts),
  calculations: project.calculations.map((one) => ({ id: one.id, name: one.name, ...outcome(one) })),
  other: Object.keys(project.rest),
});

const commands: Record<string, (params: Params) => unknown> = {
  "document.inspect": inspect,
  "document.preview": () => ({ html: previewHtml(project, (one) => outcome(one).status?.text ?? "") }),
  "project.update": updateProject,

  "cpt.import": importCpt,
  "cpt.get": ({ id }) => cptOf(id),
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
  "bore.get": ({ id }) => boreOf(id),
  "bore.remove": ({ id }) => {
    boreOf(id);
    project.bores.delete(String(id));
  },

  "calculation.modules": () => CALC_CORES.map(({ id, name, subtitle, norm, status, defaultInput, buildReport }) => ({
    id, name, subtitle, norm, status, report: !!buildReport, input: defaultInput(context()),
  })),
  "calculation.add": addCalculation,
  "calculation.get": ({ id }) => {
    const { instance, core } = calculationOf(id);
    return { ...instance, ...outcome(instance), result: core.compute(instance.input, context()) };
  },
  "calculation.update": updateCalculation,
  "calculation.duplicate": duplicateCalculation,
  "calculation.remove": ({ id }) => {
    if (!project.calculations.some((one) => one.id === id)) throw new Error(`Berekening ${id} zit niet in dit project.`);
    project.calculations = project.calculations.filter((one) => one.id !== id);
  },
  "calculation.report": calculationReport,
  "calculation.capacityTable": capacityTable,
  "calculation.foundationAdvice": ({ id }) => foundationAdvice(calculationOf(id).instance, project.calculations, project.cpts),
  "calculation.exportPilePlan": exportPilePlan,

  "report.export": exportReport,
  "model.export": exportModel,
};

export function run(id: string, params: Params): unknown {
  const command = commands[id];
  if (!command) throw new Error(`Unknown command ${id}.`);
  return command(params);
}
