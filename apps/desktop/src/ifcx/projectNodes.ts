// Het hele project als IFCX: elke sondering, boring, berekening en elk object van de tekening is een eigen node.
// `writeNodes` maakt de nodes, `readNodes` leest ze terug. src-tauri/src/project_nodes.rs leest dezelfde indeling:
// wijzig ze samen. De opslag zelf (niets van een ander kwijtraken) doet openaec-file, zie src/store/projectSave.ts.
import { idFrom, newId } from "../openaec-kit/ids";
import type { PileAdvice } from "../calc/modules/pile-bearing-capacity/pile-advice";
import { childName, type IfcxDocument, type IfcxEntry } from "./projectIfcx";
import { IFCX_IMPORTS, schemasFor } from "./schema";

type Json = Record<string, unknown>;
type Converted = Record<string, { unit: string; scale: number; original: unknown[] }>;
/** Het pad van elke node, per ding van het project: `cpt S01` → UUID. Hoort bij het document en gaat nooit vanzelf weg. */
export type NodePaths = Map<string, string> & { channels?: Map<string, Converted> };

const G = "openaec::geotechniek::";
const CLASS = "bsi::ifc::class", NAME = "bsi::ifc::prop::Name", META = "openaec::project::metadata";
/** Elk veld hiervan zegt iets op zichzelf: twee mensen mogen er elk een wijzigen. */
export const SEPARATE = [META, `${G}project`, `${G}titleBlock`];

/** Meetreeksen met een eigen attribuut; de rest van een meetpunt staat in `cpt::points`. */
const CHANNELS: [field: string, attribute: string, unit: string][] = [
  ["depth_nap", `${G}cpt::depthNap`, "m"], ["qc", `${G}cpt::qc`, "MPa"], ["fs", `${G}cpt::fs`, "MPa"], ["rf", `${G}cpt::rf`, "%"],
  ["u2", `${G}cpt::u2`, "MPa"], ["inclination", `${G}cpt::inclination`, "deg"],
];
/** Lijsten van de tekening waarvan elk object een eigen node is. */
const DRAWING_LISTS = { markers: "marker", rasters: "raster", lines: "line", coord_tags: "coordTag", vlakken: "area", notes: "note" } as const;
/** Wat in een eigen node staat; al het andere bovenaan het project gaat mee in `carriedOver`. */
const KNOWN = new Set(["project", "crs", "cpts", "bores", "calculations", "tekening", "title_block", "subsurface", "gis", "advice"]);
const META_FIELDS: [field: string, key: string][] = [["title", "name"], ["project_number", "number"], ["client", "client"], ["author", "author"]];
const TEXTS = ["introduction", "levelling", "groundwater"];

export const isObject = (value: unknown): value is Json => value !== null && typeof value === "object" && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const without = (value: Json, keys: Iterable<string>): Json => {
  const skip = new Set(keys);
  return Object.fromEntries(Object.entries(value).filter(([key, v]) => !skip.has(key) && v !== undefined));
};
const ifcClass = (code: string) => ({ code, uri: `https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/class/${code}` });
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** De paden voor een project uit een ouder formaat: elke keer dezelfde als dat bestand opnieuw opent. */
export function pathsFrom(project: Json, document: string): NodePaths {
  const paths: NodePaths = new Map();
  writeNodes(project, paths, (key) => idFrom(key, document));
  return paths;
}

/** Bij het samenvoegen kan alleen de reeks veranderen. Schrijf daarom in de eenheid van het bestand.
 * Neem ongewijzigde getallen letterlijk over, ook als heen en terug rekenen zou afronden. */
function inSourceUnit(source: Converted | undefined, field: string, expected: string, values: unknown[]) {
  const channel = source?.[field];
  if (!channel) return { unit: expected, value: values };
  const { scale, original } = channel;
  const value = values.map((v, i) => {
    if (!isNumber(v)) return v;
    const raw = original[i];
    return isNumber(raw) && raw * scale === v ? raw : v / scale;
  });
  return { unit: channel.unit, value };
}

function cptAttributes(cpt: Json, source?: Converted): Json {
  const points = list(cpt.points) as Json[];
  const out: Json = {
    [CLASS]: ifcClass("IfcBorehole"), [NAME]: cpt.id,
    [`${G}cpt::record`]: without(cpt, ["points"]),
    [`${G}cpt::depth`]: inSourceUnit(source, "depth", "m", points.map((p) => p.depth)),
  };
  for (const [field, attribute, unit] of CHANNELS) {
    const index = points.flatMap((p, i) => (isNumber(p[field]) ? [i] : []));
    if (!index.length) continue;
    const channel = inSourceUnit(source, field, unit, index.map((i) => points[i][field]));
    out[attribute] = {
      unit: channel.unit, depth: index.map((i) => points[i].depth), value: channel.value,
      ...(index.length < points.length ? { index } : {}),
    };
  }
  const rest = points.flatMap((p, index) => {
    const fields = without(p, ["depth", ...CHANNELS.filter(([field]) => isNumber(p[field])).map(([field]) => field)]);
    return Object.keys(fields).length ? [{ index, fields }] : [];
  });
  if (rest.length) out[`${G}cpt::points`] = rest;
  return out;
}

/** Ontbrekende eenheden in oude bestanden gebruiken de oorspronkelijke kanaaleenheid. */
function channelValues(channel: Json, field: string, expected: string, converted: Converted): unknown[] {
  const values = list(channel.value);
  const unit = channel.unit ?? expected;
  if (unit === expected || !values.length) return values;
  const scales: Record<string, Record<string, number>> = {
    MPa: { Pa: 1e-6, kPa: 1e-3, "kN/m²": 1e-3, "N/mm²": 1 },
    m: { mm: 1e-3, cm: 1e-2 },
    deg: { "°": 1, rad: 180 / Math.PI },
    "%": { "1": 100 },
  };
  const scale = scales[expected]?.[String(unit)];
  if (!isNumber(scale)) throw new Error(`Kanaal ${field}: onbekende eenheid ${unit}, verwacht ${expected}.`);
  converted[field] = { unit: String(unit), scale, original: values };
  return values.map(value => isNumber(value) ? value * scale : value);
}

function cptFrom(attributes: Json, converted: Converted): Json | null {
  const record = attributes[`${G}cpt::record`], depths = attributes[`${G}cpt::depth`];
  const values = (attribute: string) => (isObject(attributes[attribute]) ? attributes[attribute] as Json : {});
  if (isObject(record) && isObject(depths)) {
    const points: Json[] = channelValues(depths, "depth", "m", converted).map((depth) => ({ depth }));
    for (const [field, attribute, unit] of CHANNELS) {
      const channel = values(attribute), { index } = channel;
      channelValues(channel, field, unit, converted).forEach((v, i) => {
        const point = points[Array.isArray(index) ? index[i] as number : i];
        if (point) point[field] = v;
      });
    }
    for (const item of list(attributes[`${G}cpt::points`])) {
      const point = isObject(item) ? points[item.index as number] : undefined;
      if (point) Object.assign(point, (item as Json).fields);
    }
    return { ...record, points };
  }
  // Een export van de app zelf heeft alleen de meetreeksen, elk met hun eigen diepten.
  const summary = attributes[`${G}cpt`];
  if (!isObject(summary) && !isObject(record)) return null;
  const at = new Map<number, Json>();
  for (const [field, attribute, unit] of CHANNELS) {
    const channel = values(attribute), { depth } = channel;
    const value = channelValues(channel, field, unit, converted);
    list(depth).forEach((d, i) => {
      if (!isNumber(d)) return;
      const point = at.get(d) ?? { depth: d };
      point[field] = value[i];
      at.set(d, point);
    });
  }
  const points = [...at.values()].sort((a, b) => (a.depth as number) - (b.depth as number));
  if (isObject(record)) return { ...record, points };
  const shared = values("openaec::cpt"), { sourceFile, date, equipment, groundLevel } = summary as Json;
  return {
    id: String(shared.sourceId ?? attributes[NAME] ?? "CPT"),
    metadata: { source_file: String(sourceFile ?? ""), ...without({ date, equipment, ground_level_nap: groundLevel }, []) },
    ...(isNumber(shared.x) && isNumber(shared.y) ? { position: { x_rd: shared.x / 1000, y_rd: shared.y / 1000 } } : {}),
    points,
  };
}

/** Het gedeelde begrip voor een sondering: volgnummer in dit bestand, bron-ID en RD-positie in mm. */
function sharedCpt(cpt: Json, number: number): Json {
  const position = isObject(cpt.position) ? cpt.position : {};
  if (!isNumber(position.x_rd) || !isNumber(position.y_rd)) return {};
  return { "openaec::cpt": { number, sourceId: String(cpt.id).trim(), x: Math.round(position.x_rd * 1000), y: Math.round(position.y_rd * 1000) } };
}

/** Het berekende advies in het gedeelde begrip; zie docs/funderingsadvies-ifcx.md. */
function adviceAttributes(advice: PileAdvice, pathOf: (key: string) => string): Json {
  const round = (value: number) => Math.round(value * 1000) / 1000;
  const entries = advice.rows.flatMap((row) => [["compression", row.rcNetDKn], ["tension", row.rtDKn]].flatMap(([direction, value]) => (value === undefined ? [] : [{
    cpt: pathOf(`cpt ${row.cptId}`), pileSize: Math.round(row.sizeMm), tipLevel: round(row.toeNap), direction,
    ...(typeof value === "number" ? { availability: "available", resistance: round(value) } : { availability: "missing" }),
  }])));
  const { tension } = advice;
  return {
    [NAME]: `${advice.name} – ${advice.pileType}`,
    "openaec::foundation::bearingAdvice": { entries: entries.map((entry, order) => ({ order, ...entry })) },
    [`${G}advice`]: {
      calculation: pathOf(`calculation ${advice.calculationId}`), pileTypeId: advice.pileTypeId, pileType: advice.pileType,
      ...(advice.standard ? { standard: advice.standard } : {}), compression: "Rc;net;d", verticalDatum: "NAP", coordinateSystem: "EPSG:28992",
      ...(tension ? { tension: "Rt;d", tensionCalculation: pathOf(`calculation ${tension.calculationId}`), tensionPileType: tension.pileType,
        ...(tension.group ? { pileGroup: tension.group } : {}) } : {}),
    },
  };
}

// Na elke wijziging wordt het hele project geschreven, en de metingen zijn daarvan het meeste. Een sondering die dezelfde is
// (een wijziging maakt altijd een nieuwe) houdt daarom haar attributen en hun tekst.
const measured = new WeakMap<Json, { number: number; source?: Converted; attributes: Json }>();
const measuredText = new WeakMap<Json, string>();
function cptNode(cpt: Json, number: number, source?: Converted): Json {
  const known = measured.get(cpt);
  if (known?.number === number && known.source === source) return known.attributes;
  const attributes = { ...cptAttributes(cpt, source), ...sharedCpt(cpt, number) };
  measured.set(cpt, { number, source, attributes });
  measuredText.set(attributes, "");
  return attributes;
}
function nodeText(node: IfcxEntry): string {
  const attributes = node.attributes as Json | undefined;
  if (!attributes || node.children || !measuredText.has(attributes)) return JSON.stringify(node);
  const text = measuredText.get(attributes) || JSON.stringify(attributes);
  measuredText.set(attributes, text);
  return `{"path":${JSON.stringify(node.path)},"attributes":${text}}`;
}

/** Het project als IFCX. Dezelfde inhoud geeft dezelfde tekst; een nieuw ding krijgt een nieuw pad in `paths`. */
export function writeNodes(project: Json, paths: NodePaths, make: (key: string) => string = newId): IfcxDocument {
  const pathOf = (key: string) => {
    const path = paths.get(key) ?? make(key);
    paths.set(key, path);
    return path;
  };
  const data: IfcxEntry[] = [];
  const root = pathOf("project");
  const into = (children: Record<string, string>, key: string, name: string, attributes: Json, below?: Record<string, string>) => {
    const path = pathOf(key);
    let child = childName(name);
    if (child in children) child = `${child}_${path.slice(0, 8)}`;
    children[child] = path;
    data.push({ path, ...(below && Object.keys(below).length ? { children: below } : {}), attributes });
  };
  const children: Record<string, string> = {};
  const meta = isObject(project.project) ? project.project : {};
  const texts = isObject(meta.report_texts) ? meta.report_texts : {};
  const filled = (entries: [string, unknown][]) => Object.fromEntries(entries.filter(([, value]) => value));
  const crs = isObject(project.crs) && project.crs.epsg !== 28992 ? { crs: project.crs } : {};
  const extra = without(meta, ["type", "date", "location", "report_texts", ...META_FIELDS.map(([field]) => field)]);
  const otherTexts = without(texts, TEXTS);
  if (Object.keys(otherTexts).length) extra.report_texts = otherTexts;
  const carried = { ...without(project, KNOWN), ...crs, ...(Object.keys(extra).length ? { project: extra } : {}) };

  (list(project.cpts) as Json[]).forEach((item, i) => {
    const key = `cpt ${item.id}`;
    into(children, key, `CPT_${item.id}`, cptNode(item, i + 1, paths.channels?.get(pathOf(key))));
  });
  for (const item of list(project.bores) as Json[]) {
    into(children, `bore ${item.id}`, `Bore_${item.id}`, { [CLASS]: ifcClass("IfcBorehole"), [NAME]: item.id, [`${G}bore`]: without(item, []) });
  }
  for (const item of list(project.calculations) as Json[]) {
    into(children, `calculation ${item.id}`, `Calculation_${item.id}`, { [NAME]: item.name, [`${G}calculation`]: without(item, []) });
  }
  for (const item of list(project.advice) as PileAdvice[]) {
    into(children, `advice ${item.calculationId} ${item.pileTypeId}`, `Advice_${item.name}_${item.pileType}`, adviceAttributes(item, pathOf));
  }
  const { tekening, title_block: titleBlock, subsurface } = project;
  if (isObject(tekening) || isObject(titleBlock)) {
    const drawing: Json = isObject(tekening) ? { ...tekening } : {};
    const objects: Record<string, string> = {};
    for (const [field, kind] of Object.entries(DRAWING_LISTS)) {
      if (!Array.isArray(drawing[field])) continue;
      (drawing[field] as Json[]).forEach((item, i) =>
        into(objects, `${kind} ${item.id ?? i}`, `${kind}_${item.id ?? i}`, { [`${G}drawingObject`]: { objectType: kind, ...without(item, []) } }));
      delete drawing[field];
    }
    if (isObject(drawing.overlay)) into(objects, "overlay", "overlay", { [`${G}drawingObject`]: { objectType: "overlay", ...without(drawing.overlay, []) } });
    delete drawing.overlay;
    into(children, "drawing", "Drawing", {
      ...(isObject(tekening) ? { [`${G}drawing`]: without(drawing, []) } : {}),
      ...(isObject(titleBlock) ? { [`${G}titleBlock`]: titleBlock } : {}),
    }, objects);
  }
  if (isObject(subsurface)) {
    const parts = ["regis", "geotop", "wells"] as const;
    into(children, "subsurface", "Subsurface", {
      [`${G}subsurface`]: without(subsurface, parts),
      ...Object.fromEntries(parts.filter((part) => subsurface[part] != null).map((part) => [`${G}subsurface::${part}`, subsurface[part]])),
    });
  }
  data.unshift({
    path: root, children, attributes: {
      [CLASS]: ifcClass("IfcProject"), [NAME]: meta.title || "Project",
      [META]: { ...filled(META_FIELDS.map(([field, key]) => [key, meta[field]])), ...(meta.title === "" ? { name: "" } : {}) },
      [`${G}project`]: { ...filled([["location", meta.location], ["date", meta.date]]), ...filled(TEXTS.map((key) => [key, texts[key]])) },
      ...(project.gis !== undefined ? { [`${G}map`]: project.gis } : {}),
      ...(Object.keys(carried).length ? { [`${G}carriedOver`]: carried } : {}),
    },
  });
  return {
    header: { id: `urn:uuid:${root}`, ifcxVersion: "ifcx_alpha", dataVersion: "1.0.0", author: "Open Geotechniek Studio", timestamp: "" },
    imports: IFCX_IMPORTS.map((uri) => ({ uri })), schemas: schemasFor(data), data,
  };
}

/** IFCX als tekst, met elke node op een eigen regel. */
export function nodesText(file: IfcxDocument): string {
  const { data, ...rest } = file;
  const head = JSON.stringify(rest, null, 2).slice(0, -2);
  return `${head},\n  "data": [\n${data.map((node) => `    ${nodeText(node)}`).join(",\n")}\n  ]\n}\n`;
}

/** Een IFCX-bestand: een kop en nodes met een pad. */
export const isNodeFile = (value: unknown): value is Json & { data: Json[] } =>
  isObject(value) && isObject(value.header) && Array.isArray(value.data) && value.data.every((node) => isObject(node) && typeof node.path === "string");

/** Zelfde pad: samengevoegd, de laatste waarde van een attribuut telt. */
function compose(data: Json[]): Map<string, Json> {
  const nodes = new Map<string, Json>();
  for (const node of data) nodes.set(node.path as string, { ...nodes.get(node.path as string), ...(isObject(node.attributes) ? node.attributes : {}) });
  return nodes;
}

/** Leest het project uit een IFCX-bestand. Wat er niet van ons is, blijft in het bestand staan en komt hier niet terug. */
export function readNodes(file: { data: Json[] }): { project: Json; paths: NodePaths } {
  const nodes = compose(file.data);
  const paths: NodePaths = new Map();
  const cpts: Json[] = [], bores: Json[] = [], calculations: Json[] = [];
  let tekening: Json | undefined, titleBlock: Json | undefined, subsurface: Json | undefined;
  const objects: Record<string, Json[]> = {};
  let root: [string, Json] | undefined;
  const advices: [calculation: string, pileTypeId: string, path: string][] = [];
  /** Twee mensen kunnen hetzelfde ding hebben toegevoegd: allebei blijven te zien. */
  const add = (kind: string, to: Json[], path: string, item: Json) => {
    let id = String(item.id);
    for (let n = 2; paths.has(`${kind} ${id}`); n++) id = `${item.id} (${n})`;
    paths.set(`${kind} ${id}`, path);
    to.push(id === item.id ? item : { ...item, id });
  };
  for (const [path, attributes] of nodes) {
    const of = (term: string) => (isObject(attributes[G + term]) ? attributes[G + term] as Json : undefined);
    const isRoot = of("project") !== undefined;
    if (isRoot ? !root || !(`${G}project` in root[1]) : !root && isObject(attributes[CLASS]) && (attributes[CLASS] as Json).code === "IfcProject") root = [path, attributes];
    const converted: Converted = {};
    const cpt = cptFrom(attributes, converted);
    if (cpt) {
      add("cpt", cpts, path, cpt);
      if (Object.keys(converted).length) (paths.channels ??= new Map()).set(path, converted);
    }
    const bore = of("bore");
    if (bore) add("bore", bores, path, bore);
    const calculation = of("calculation");
    if (calculation) add("calculation", calculations, path, calculation);
    // Het advies volgt uit de berekeningen; alleen de plek in het bestand telt.
    const advice = of("advice");
    if (advice && typeof advice.calculation === "string") advices.push([advice.calculation, String(advice.pileTypeId), path]);
    if (!paths.has("drawing") && (of("drawing") || of("titleBlock"))) {
      paths.set("drawing", path);
      tekening = of("drawing");
      titleBlock = of("titleBlock");
    }
    const object = of("drawingObject");
    if (object) {
      const { objectType, ...item } = object;
      if (objectType === "overlay") {
        if (!paths.has("overlay")) { paths.set("overlay", path); objects.overlay = [item]; }
      } else if (Object.values(DRAWING_LISTS).includes(objectType as never)) {
        add(objectType as string, objects[objectType as string] ??= [], path, item);
      }
    }
    if (!subsurface && of("subsurface")) {
      paths.set("subsurface", path);
      subsurface = { ...of("subsurface") };
      for (const part of ["regis", "geotop", "wells"]) subsurface[part] = attributes[`${G}subsurface::${part}`] ?? null;
    }
  }
  const keyAt = new Map([...paths].map(([key, path]) => [path, key]));
  for (const [calculation, pileTypeId, path] of advices) {
    const key = keyAt.get(calculation)?.replace("calculation ", "advice ");
    if (key && !paths.has(`${key} ${pileTypeId}`)) paths.set(`${key} ${pileTypeId}`, path);
  }
  const [, attributes] = root ?? ["", {} as Json];
  if (root) paths.set("project", root[0]);
  const part = (name: string) => (isObject(attributes[name]) ? attributes[name] as Json : {});
  const meta = part(META), own = part(`${G}project`), carried = part(`${G}carriedOver`);
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const extra = isObject(carried.project) ? carried.project : {};
  const texts = {
    ...(isObject(extra.report_texts) ? extra.report_texts : {}),
    ...Object.fromEntries(TEXTS.filter((key) => text(own[key])).map((key) => [key, own[key]])),
  };
  if (tekening) {
    for (const [field, kind] of Object.entries(DRAWING_LISTS)) tekening = { ...tekening, [field]: objects[kind] ?? [] };
    tekening = { ...tekening, overlay: objects.overlay?.[0] ?? null };
  }
  return {
    paths,
    project: {
      ...carried,
      project: {
        ...extra,
        ...Object.fromEntries(META_FIELDS.map(([field, key]) => [field, text(meta[key])])),
        title: text(meta.name ?? attributes[NAME]), location: text(own.location), date: text(own.date),
        ...(Object.keys(texts).length ? { report_texts: texts } : {}),
      },
      cpts, bores, calculations,
      ...(attributes[`${G}map`] !== undefined ? { gis: attributes[`${G}map`] } : {}),
      ...(tekening ? { tekening } : {}), ...(titleBlock ? { title_block: titleBlock } : {}), ...(subsurface ? { subsurface } : {}),
    },
  };
}
