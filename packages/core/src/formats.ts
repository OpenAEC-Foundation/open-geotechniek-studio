// Bestanden lezen en schrijven zoals de app dat doet: dezelfde indeling (types/sourceKind.ts), dezelfde
// parsers en schrijvers. Niets wordt hier opnieuw geïmplementeerd; deze laag maakt alleen JSON-veilige
// uitkomsten en vat fouten samen.
import type { Cpt } from "../../../apps/desktop/src/types/cpt";
import type { Bore } from "../../../apps/desktop/src/types/bore";
import { classifySource, parseBoreSource, type SourceKind } from "../../../apps/desktop/src/types/sourceKind";
import { looksLikeGef, parseGef } from "../../../apps/desktop/src/types/gefParser";
import { looksLikeBroCptXml, parseBroCptXmlMany } from "../../../apps/desktop/src/types/broCptParser";
import { parseCptSnapshot, parseProjectFile } from "../../../apps/desktop/src/types/projectFile";
import { parseGmwXml, type Gwp } from "../../../apps/desktop/src/types/gwp";
import { exportGef } from "../../../apps/desktop/src/types/gefWriter";
import { validationOf } from "../../../apps/desktop/src/validation/report";
import { parseGefDissipation } from "../../../apps/desktop/src/dissipatie/gefDissipation";
import { belongsToCpt, coneAreaFromFile, withDissipationTest, withTestChange } from "../../../apps/desktop/src/dissipatie/cptDissipation";
import { analyseDissipation } from "../../../apps/desktop/src/dissipatie/analysis";
import type { DissipationSettings, DissipationTest } from "../../../apps/desktop/src/dissipatie/types";
import { analyzeLayers, DEFAULT_LAYER_SETTINGS, withLayerInterpretation, type LayerSettings } from "../../../apps/desktop/src/utils/layerAnalysis";
import type { Layer } from "../../../apps/desktop/src/types/cpt";
import { analyseMagnetometer, magSettingsFor, withMagSettings, type MagSettings } from "../../../apps/desktop/src/magnetometer/analysis";
import { magnetometerData } from "../../../apps/desktop/src/magnetometer/channels";
import { cptCsv, cptsGeoJson } from "../../../apps/desktop/src/utils/cptExport";
import { writeBroCptXml, BroExportError } from "../../../apps/desktop/src/broExport/broCptWriter";
import { checkBroCpt, type BroIssue } from "../../../apps/desktop/src/broExport/broCptCheck";
import { prefillSupplement, type BroCptSupplement } from "../../../apps/desktop/src/broExport/broCptSupplement";
import { applyEditsDetailed, opProblems } from "../../../apps/desktop/src/meetwaarden/applyEdits";
import { editLogOf, newEdit, originalOf, withEdits } from "../../../apps/desktop/src/meetwaarden/state";
import { logRows } from "../../../apps/desktop/src/meetwaarden/logbook";
import { EDIT_KINDS, type EditOp, type MeasurementEdit } from "../../../apps/desktop/src/meetwaarden/types";
import { matchCoordinates, parseCoordinates, withPosition } from "../../../apps/desktop/src/sondeerbedrijf/coordinates";
import { decodeSource } from "../../../apps/desktop/src/utils/sourceEncoding";
import { toCpt, type CptSource } from "./cpt";
import { toJsonSafe } from "./schema";

export type { SourceKind };

/** Een bestand zoals de API het aanneemt: tekst, of base64 met `encoding: "base64"` (de tekencodering wordt dan herkend zoals in de app). */
export interface FileSource { content: string; filename: string; encoding?: "utf8" | "base64" }

export interface ReadResult {
  kind: SourceKind;
  filename: string;
  /** Sonderingen (kind "cpt": één of meer; BRO-XML kan er meer bevatten). */
  cpts?: Cpt[];
  bore?: Bore;
  gwp?: Gwp;
  dissipation?: DissipationTest;
  /** Projectbestand: zie readProject. */
  project?: unknown;
  /** Bronvalidatie per sondering (zoals het validatiepaneel van de app). */
  validation?: Array<{ cptId: string; report: unknown }>;
  diagnostics?: unknown[];
}

function textOf(file: FileSource): { text: string; diagnostics: unknown[] } {
  if (typeof file?.content !== "string" || typeof file?.filename !== "string") throw new Error("content and filename must be strings");
  if (file.encoding === "base64") return decodeSource(Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0)));
  return { text: file.content, diagnostics: [] };
}

/** Sonderingen uit GEF, BRO CPT-XML (ook meer per bestand) of een CPT-snapshot, zoals de app ze opent. */
export function parseCpts(content: string, filename: string): Cpt[] {
  if (looksLikeGef(content)) return [parseGef(content, filename)];
  if (/\.(ifcgeo|ifcx|json)$/i.test(filename) && !looksLikeBroCptXml(content)) return [parseCptSnapshot(content)];
  if (looksLikeBroCptXml(content)) return parseBroCptXmlMany(content, filename);
  throw new Error(`Unknown CPT format (${filename}). Expected GEF, BRO CPT XML or a CPT snapshot.`);
}

/**
 * Leest een bestand zoals Bestand > Openen in de app: sondering(en), boring, grondwaterput,
 * dissipatietest of projectbestand.
 */
export function readFile(file: FileSource): ReadResult {
  const { text, diagnostics } = textOf(file);
  const kind = classifySource(text, file.filename);
  const base = { kind, filename: file.filename, ...(diagnostics.length ? { diagnostics } : {}) };
  switch (kind) {
    case "bore": return { ...base, bore: parseBoreSource(text, file.filename) };
    case "gwp": {
      const gwp = parseGmwXml(text);
      if (!gwp) throw new Error(`${file.filename}: no GMW dispatch (no <GMW_PO>/<GMW_O> root or no broId)`);
      return { ...base, gwp };
    }
    case "dissipation": return { ...base, dissipation: parseGefDissipation(text, file.filename) };
    case "project": return { ...base, project: parseProjectFile(text) };
    case "cpt": {
      const cpts = parseCpts(text, file.filename);
      return { ...base, cpts, validation: cpts.map((c) => ({ cptId: c.id, report: validationOf(c) })) };
    }
  }
}

/** Een boring uit GEF-BORE of BHR-GT-XML. */
export function parseBore(content: string, filename: string): Bore {
  return parseBoreSource(content, filename);
}

/** Een boring als het API haar aanneemt: het object, of de bron als {content, filename}. */
export type BoreSource = Bore | FileSource;
export function toBore(value: BoreSource): Bore {
  if (value && typeof value === "object" && typeof (value as FileSource).content === "string" && typeof (value as FileSource).filename === "string") {
    const { text } = textOf(value as FileSource);
    return parseBoreSource(text, (value as FileSource).filename);
  }
  const b = value as Bore;
  if (!b || typeof b.id !== "string" || !Array.isArray(b.layers)) throw new Error("A bore needs id and layers, or {content, filename}");
  return b;
}

// ---------------------------------------------------------------- exports

export type CptFormat = "gef" | "csv" | "json";
export interface ExportedFile { filename: string; mimeType: string; text: string; warnings?: string[] }

const stem = (cpt: Cpt) => (cpt.id || "sondering").replace(/[^\w.-]+/g, "_");

/** Een sondering als GEF (de schrijver van Opslaan als), CSV (Bestand > Exporteren) of CPT-snapshot (.ifcgeo). */
export function exportCpt(source: CptSource, format: CptFormat): ExportedFile {
  const cpt = toCpt(source);
  if (format === "gef") { const r = exportGef(cpt); return { filename: `${stem(cpt)}.gef`, mimeType: "text/plain", text: r.text, warnings: r.warnings }; }
  if (format === "csv") return { filename: `${stem(cpt)}.csv`, mimeType: "text/csv", text: cptCsv(cpt) };
  if (format === "json") return { filename: `${stem(cpt)}.ifcgeo`, mimeType: "application/json", text: JSON.stringify(cpt, null, 2) };
  throw new Error(`Unknown format "${format}". Use gef, csv or json.`);
}

/** GeoJSON-punten (WGS84) van de sonderingen met RD-coördinaten. */
export function cptGeoJson(sources: CptSource[]) {
  return cptsGeoJson(sources.map(toCpt));
}

export interface BroXmlOptions {
  /** Aanvullingen per sondering-id (velden van het exportscherm), of één set voor alle sonderingen. */
  supplement?: BroCptSupplement | Record<string, BroCptSupplement>;
  /** Vandaag als jjjj-mm-dd (controle "niet in de toekomst"); standaard de datum van vandaag. */
  today?: string;
  /** Alleen controleren, geen XML. */
  checkOnly?: boolean;
}

export interface BroXmlResult {
  files: ExportedFile[];
  /** Per sondering: wat ontbreekt (error, houdt de export tegen) of aandacht vraagt (warning). */
  issues: Array<{ cptId: string; issues: BroIssue[] }>;
  /** De gebruikte aanvullingen (na aanvullen uit het bronbestand), om aan te vullen en opnieuw te sturen. */
  supplements: Record<string, BroCptSupplement>;
}

/**
 * BRO-registratieverzoeken (één XML per sondering), met de controle van het exportscherm. Wat de bron
 * niet geeft moet in `supplement` staan; ontbrekende verplichte gegevens staan in `issues` en die
 * sondering krijgt dan geen bestand.
 */
export function broXml(sources: CptSource[], options: BroXmlOptions = {}): BroXmlResult {
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const cpts = sources.map(toCpt);
  const perId = (id: string): BroCptSupplement => {
    const s = options.supplement as Record<string, unknown> | undefined;
    if (!s) return {};
    const own = s[id];
    if (own && typeof own === "object" && !Array.isArray(own)) return own as BroCptSupplement;
    // Eén set voor alle sonderingen: de sleutels zijn velden, geen sondering-id's.
    return cpts.some((c) => c.id in s) ? {} : (s as BroCptSupplement);
  };
  const out: BroXmlResult = { files: [], issues: [], supplements: {} };
  for (const cpt of cpts) {
    const supplement = prefillSupplement(cpt, perId(cpt.id));
    out.supplements[cpt.id] = supplement;
    const issues = checkBroCpt(cpt, supplement, { today });
    out.issues.push({ cptId: cpt.id, issues });
    if (options.checkOnly || issues.some((i) => i.severity === "error")) continue;
    try {
      const r = writeBroCptXml(cpt, supplement, { today });
      out.files.push({ filename: r.filename, mimeType: "application/xml", text: r.xml, warnings: r.warnings });
    } catch (e) {
      if (!(e instanceof BroExportError)) throw e;
    }
  }
  return out;
}

// ---------------------------------------------------------------- measurement edits

export interface EditInput { op: EditOp; by?: string; reason?: string; at?: string; id?: string }

/**
 * Meetwaarden bewerken met logboek, zoals het venster Meetwaarden: elke bewerking komt met tijd, wie en
 * waarom in het logboek in de sondering; het origineel blijft bewaard. `replace` vervangt het hele
 * logboek, anders komen de bewerkingen erachter. `reset` zet de oorspronkelijke meetwaarden terug.
 */
export function editCpt(source: CptSource, edits: EditInput[] = [], options: { replace?: boolean; reset?: boolean; by?: string; lang?: string } = {}) {
  let cpt = toCpt(source);
  if (options.reset) cpt = originalOf(cpt);
  const list: MeasurementEdit[] = [];
  for (const [i, e] of edits.entries()) {
    if (!e?.op || !EDIT_KINDS.includes(e.op.kind)) throw new Error(`edits[${i}].op.kind must be one of ${EDIT_KINDS.join(", ")}`);
    const base = newEdit(e.op, e.by ?? options.by ?? "API", e.reason ?? "", e.at ? new Date(e.at) : new Date());
    list.push(e.id ? { ...base, id: e.id } : base);
  }
  const current = options.replace ? [] : editLogOf(cpt).edits;
  // Controle zoals het venster: elke bewerking op de reeks zoals die op dat moment is.
  let points = originalOf(cpt).points;
  for (const [i, edit] of [...current, ...list].entries()) {
    const problems = opProblems(edit.op, points);
    if (problems.length) throw new Error(`Edit ${i + 1} (${edit.op.kind}): ${problems.join(", ")}`);
    points = applyEditsDetailed({ ...cpt, points }, [edit]).cpt.points;
  }
  const result = withEdits(cpt, [...current, ...list]);
  return { cpt: result, log: logRows(result, options.lang).map((r) => ({ index: r.index, time: r.time, what: r.what, result: r.result, by: r.edit.by, reason: r.edit.reason, at: r.edit.at, id: r.edit.id, op: r.edit.op })) };
}

// ---------------------------------------------------------------- coordinates, dissipation, magnetometer

/** Coördinatenbestand (naam;x;y[;z]) op de sonderingen zetten, zoals "Coördinaten inlezen". */
export function applyCoordinates(sources: CptSource[], coordinates: string) {
  const cpts = sources.map(toCpt);
  const { rows, skipped } = parseCoordinates(coordinates);
  const r = matchCoordinates(rows, cpts, skipped);
  const byId = new Map(cpts.map((c) => [c.id, c] as const));
  for (const m of r.matches) byId.set(m.cptId, withPosition(byId.get(m.cptId)!, m.row));
  return { cpts: [...byId.values()], matched: r.matches.map((m) => m.cptId), missing: r.missing, unmatched: r.unmatched, skipped: r.skipped };
}

/**
 * Dissipatietests (GEF) aan hun sondering hangen en uitwerken. Zonder tests: de uitwerking van de tests
 * die al in de sondering staan (BRO-XML heeft ze er zelf in).
 */
export function dissipation(source: CptSource, tests: FileSource[] = [], changes: Record<string, Partial<DissipationSettings> & { depth?: number }> = {}) {
  let cpt = toCpt(source);
  for (const file of tests) {
    const { text } = textOf(file);
    const test = parseGefDissipation(text, file.filename);
    if (!belongsToCpt(test, cpt)) throw new Error(`${file.filename} belongs to ${test.parent_file ?? test.test_id ?? "another CPT"}, not to ${cpt.id}`);
    cpt = withDissipationTest(cpt, test);
  }
  // Choices of the dissipation window per test (channel, u0, rigidity index, cone area, depth); they stay in the CPT.
  for (const [testId, { depth, ...settings }] of Object.entries(changes ?? {})) {
    if (!(cpt.dissipation_tests ?? []).some((t) => t.id === testId)) throw new Error(`No dissipation test "${testId}" in CPT ${cpt.id}`);
    cpt = withTestChange(cpt, testId, { settings, ...(depth != null ? { depth } : {}) });
  }
  const tests_ = cpt.dissipation_tests ?? [];
  return { cpt, tests: tests_.map((t) => ({ id: t.id, depth: t.depth, source_file: t.source_file, analysis: toJsonSafe(analyseDissipation(t, coneAreaFromFile(cpt))) })) };
}

/** Magnetometeruitwerking (zones, achtergrondveld, gradiënt), met de instellingen uit de sondering of `settings`. */
export function magnetometer(source: CptSource, settings?: Partial<MagSettings>) {
  let cpt = toCpt(source);
  const data = magnetometerData(cpt);
  if (!data) throw new Error(`CPT ${cpt.id} has no magnetometer channels`);
  if (settings) cpt = withMagSettings(cpt, { ...magSettingsFor(cpt), ...settings });
  const used = magSettingsFor(cpt);
  return { cpt, settings: used, analysis: toJsonSafe(analyseMagnetometer(data, used)) };
}

/**
 * Layer interpretation of a CPT as the layer panel stores it in the CPT: the indicative qc/Rf layers with
 * `settings` (minimum thickness, hysteresis), or `layers` as a manual interpretation. Returns the CPT with
 * the interpretation (it goes along in projects and reports) and the layers.
 */
export function layerInterpretation(source: CptSource, options: { settings?: Partial<LayerSettings>; layers?: Array<Pick<Layer, "depth_top" | "depth_bottom" | "zone_number">> } = {}) {
  const cpt0 = toCpt(source);
  const current = analyzeLayers(cpt0).provenance.settings ?? DEFAULT_LAYER_SETTINGS;
  const settings = { ...current, ...(options.settings ?? {}) } as LayerSettings;
  const cpt = withLayerInterpretation(cpt0, settings, options.layers as Layer[] | undefined);
  return { cpt, ...(toJsonSafe(analyzeLayers(cpt)) as object) };
}
