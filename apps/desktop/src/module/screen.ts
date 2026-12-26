// Het scherm en de sessie. De stores tonen wat er in de module staat. Wijzigt iemand iets op het scherm, dan staat dat meteen
// in de store, en geeft dit bestand het door als opdracht. Wijzigt een ander iets, zoals een AI of ongedaan maken, dan komt het
// hier uit de module in de stores. Zo gaat elke wijziging langs `execute`, en hoeft geen enkel paneel dat zelf te weten.
import i18next from "i18next";
import { useCalculationsStore } from "../calc/framework/store";
import type { CalculationInstance } from "../calc/framework/types";
import { readsSubsurface } from "../components/soil3d/subsurface/data";
import { useSubsurfaceStore } from "../components/soil3d/subsurface/store";
import { filesElsewhere, inApp, merged } from "../openaec-kit/file";
import { execute, getState, NotNow, openText, runCommand as start, snapshot, startSession, subscribe, type Command, type Params } from "../openaec-kit/session";
import {
  forgetTekening, getLatestTekening, onLatestTekening, setPendingTekeningRestore, tekeningStateFromIfcgis, titleBlockFromIfcgis, type TekeningFullState,
} from "../store/tekeningState";
import { giveDrafts, ofDraft } from "../openaec-kit/draft";
import { scheduleIfcGenerate, schedulePdfPreview, showDocuments, useCptStore, type AppDocument, type ProjectDocument } from "../store/useCptStore";
import type { Bore } from "../types/bore";
import type { Cpt, ProjectMeta } from "../types/cpt";
import { noteRecentFile } from "../hooks/useRecentFiles";
import { isNodeFile } from "../ifcx/projectNodes";
import { readJson } from "../types/projectFile";
import { catalogToIfcgisLayers, type ProjectMap } from "../utils/gisLayerCatalog";
import { schemaOfText } from "../ifcx/schema";
import commands from "./commands.json";
import { changed, mergedDrawing, same } from "./drawing";
import * as module from "./module";

type Json = Record<string, unknown>;
/** Hetzelfde ding: zoals het scherm het heeft, en zoals het in de module staat. */
type Pair = { shown: unknown; kept: unknown };
interface Link {
  /** Het tabblad in de sessie. */
  tab: string;
  meta: Pair;
  gis: Pair;
  cpts: Map<string, Pair>;
  bores: Map<string, Pair>;
  calculations: Map<string, Pair>;
  subsurface: Pair;
  drawing: Pair;
  titleBlock: unknown;
}

const links = new Map<string, Link>();
const nothing = (): Pair => ({ shown: undefined, kept: undefined });
const linkOf = (tab: string): Link => ({ tab, meta: nothing(), gis: nothing(), cpts: new Map(), bores: new Map(), calculations: new Map(), subsurface: nothing(), drawing: nothing(), titleBlock: undefined });

let started = false;
/** Klaar zodra de sessie loopt; leeg als niemand haar startte. */
let starting: Promise<void> | undefined;
/** Er is een opdracht van het scherm onderweg: de stores lopen dan voor op de module. */
let giving = false;
/** Dit bestand schrijft zelf in de stores. */
let showing = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<unknown> = Promise.resolve();
let seenFront: string | null = null;
const stops: (() => void)[] = [];
let say: (message: string, wrong: boolean) => void = () => {};

const documents = () => useCptStore.getState().documents;
const wellInFront = () => started && documents().find(d => d.id === useCptStore.getState().activeDocId)?.kind === "gwp";
const independent = (id: string) => /^(app\.|view\.|file\.(open|new)$|document\.(select|continue)$)/.test(id);
const documentOf = (tab: string) => [...links].find(([, link]) => link.tab === tab)?.[0];
const why = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Hoe een document heet waar nog geen bestand van is. */
const nameNow = () => module.getProject().meta.title;

type ScreenOptions = { mayDrop: () => Promise<boolean>; say: (message: string, wrong: boolean, about?: string) => void };
/** Start de sessie voor dit scherm, met niets open. */
export const startScreen = (options: ScreenOptions): Promise<void> => (starting = begin(options));
async function begin(options: ScreenOptions): Promise<void> {
  clearTimeout(timer);
  stops.splice(0).forEach((stop) => stop());
  await queue;
  started = false;
  links.clear();
  say = options.say;
  await startSession({
    get commands() {
      // De assistent komt hier pas na before, als ook een lopende opslag klaar is. Een peilbuis heeft geen projectopdrachten.
      return (wellInFront() && !giving ? commands.filter(c => independent(c.id)) : commands) as unknown as Command[];
    },
    // Andere wijzigingen van het scherm, zoals een versleepte paal.
    before: () => inOrder(async () => {}),
    module: { ...module, run: (id, params) => {
      const tab = getState().front, target = tab && documentOf(tab);
      const doc = documents().find(d => d.id === target);
      return module.run(id, params, doc?.kind === "project" ? doc.activeCptId : undefined);
    } },
    kinds: ["ifcx", "ifcgeo", "ifcgis"], tabs: true, name: nameNow, say,
    mayDrop: () => {
      // De sessie kan al op dit document staan terwijl op het scherm een peilbuis vooraan staat.
      const tab = getState().front, id = tab && documentOf(tab);
      if (id && id !== useCptStore.getState().activeDocId) useCptStore.getState().setActiveDoc(id);
      return options.mayDrop();
    },
  });
  await execute("file.close");
  seenFront = getState().front;
  started = true;
  stops.push(subscribe(show), useCptStore.subscribe(later), useCalculationsStore.subscribe((state, before) => {
    later();
    if (state.byDoc === before.byDoc) return;
    for (const doc of documents()) {
      if (state.byDoc.get(doc.id) === before.byDoc.get(doc.id)) continue;
      useCptStore.getState().invalidateIfcCache(doc.id);
      scheduleIfcGenerate(doc);
    }
  }), useSubsurfaceStore.subscribe(later), onLatestTekening(later));
  // Wat er al open stond toen de sessie nog niet liep.
  later();
}

/** Typen en slepen geven steeds iets nieuws: even wachten, en dan het laatste doorgeven. */
function later() {
  if (!started || showing) return;
  clearTimeout(timer);
  timer = setTimeout(() => void inOrder(async () => {}), 80);
}

/** Geef een veld meteen aan de sessie, zodat zij het ook bij een lopende bestandsopdracht kan volgen.
 * Een nieuw of net gekozen tabblad kan nog onderweg zijn. Dan gaat de invoer net als de rest via zijn eigen store. */
export function fieldCommand(docId: string | null, id: string, params: Params): boolean {
  if (!ofDraft() || !started || !docId || links.get(docId)?.tab !== getState().front) return false;
  const sent = attempt(id, params);
  queue = Promise.all([queue, sent]);
  return true;
}

/** Alles wat het scherm heeft, is hierna ook in de module. */
export function flush(): Promise<unknown> {
  giveDrafts();
  return inOrder(async () => {});
}

/** Doe iets nadat het scherm is doorgegeven, en voordat er weer iets van het scherm bij komt. */
function inOrder<T>(work: () => Promise<T>): Promise<T> {
  clearTimeout(timer);
  const done = queue.then(async () => {
    if (!started) return work();
    giving = true;
    try {
      await giveAll();
      const answer = await work();
      await giveAll();
      return answer;
    } finally {
      giving = false;
      show();
    }
  });
  queue = done.catch(() => {});
  return done;
}

/** Een knop of toets. Wat er op het scherm net gewijzigd is, gaat voor. */
export function runCommand(id: string, params?: Params): void {
  // Een los venster heeft geen documenten.
  if (!starting || (wellInFront() && !independent(id))) return;
  const doc = useCptStore.getState().activeDocId;
  void flush().then(() => {
    if (independent(id) || doc === useCptStore.getState().activeDocId) start(id, params);
  });
}

/** Zoals `runCommand`, voor wie het antwoord nodig heeft. Geeft `undefined` als de persoon annuleerde. */
export async function give<T = unknown>(id: string, params?: Params): Promise<T | undefined> {
  const doc = useCptStore.getState().activeDocId;
  if (wellInFront() && !independent(id)) return undefined;
  await flush();
  if (!independent(id) && doc !== useCptStore.getState().activeDocId) return undefined;
  return execute(id, params).catch((error: unknown) => {
    if (error instanceof NotNow) return undefined;
    throw error;
  }) as Promise<T | undefined>;
}

// ── Van het scherm naar de module ───────────────────────────────

async function giveAll() {
  // Tijdens het doorgeven kan de persoon verder gaan: dan nog een keer.
  for (let round = 0; round < 50; round++) {
    let done = true;
    const here = documents();
    for (const [id, link] of links) if (!here.some((doc) => doc.id === id)) {
      links.delete(id);
      if (await bringToFront(link.tab)) await execute("file.close", { discard: true });
      done = false;
    }
    for (const doc of here) {
      if (doc.kind === "gwp") continue;
      if (!links.has(doc.id)) await introduce(doc);
      else if (!differs(doc)) continue;
      else await giveDocument(doc.id);
      done = false;
    }
    const front = links.get(useCptStore.getState().activeDocId ?? "");
    if (front && getState().front !== front.tab) await bringToFront(front.tab);
    if (done) return;
  }
}

/** Zet een tabblad vooraan. Niet waar als het er niet meer is. */
async function bringToFront(tab: string): Promise<boolean> {
  for (let i = 0; i < 5 && getState().front !== tab; i++) {
    const index = getState().documents.findIndex((one) => one.id === tab);
    if (index < 0) return false;
    await execute("document.select", { index });
  }
  return getState().front === tab;
}

/** Een document dat op het scherm begon. */
async function introduce(doc: Exclude<AppDocument, { kind: "gwp" }>) {
  if (doc.kind === "project") {
    await execute("file.new");
    links.set(doc.id, linkOf(getState().front!));
  } else {
    const link = linkOf("");
    links.set(doc.id, link);
    try {
      link.tab = await openText(JSON.stringify(doc.kind === "cpt" ? doc.cpt : doc.bore), doc.kind, true);
    } catch (error) {
      links.delete(doc.id);
      showing = true;
      useCptStore.setState((s) => showDocuments(s.documents.filter((d) => d.id !== doc.id), s.activeDocId));
      showing = false;
      say(why(error), true);
      return;
    }
  }
  await giveDocument(doc.id);
}

interface Content { meta?: ProjectMeta; cpts: ReadonlyMap<string, Cpt>; bores: ReadonlyMap<string, Bore>; calculations: CalculationInstance[] }
function contentOf(doc: Exclude<AppDocument, { kind: "gwp" }>): Content {
  const calculations = useCalculationsStore.getState().byDoc.get(doc.id) ?? [];
  if (doc.kind === "project") return { meta: doc.meta, cpts: doc.cpts, bores: doc.bores, calculations };
  return { cpts: new Map(doc.kind === "cpt" ? [[doc.cpt.id, doc.cpt]] : []), bores: new Map(doc.kind === "bore" ? [[doc.bore.id, doc.bore]] : []), calculations };
}

/** Of het scherm iets heeft wat nog niet is doorgegeven. */
function differs(doc: Exclude<AppDocument, { kind: "gwp" }>): boolean {
  const link = links.get(doc.id)!, now = contentOf(doc);
  const other = (pairs: Map<string, Pair>, things: Iterable<{ id: string }>, count: number) => {
    if (pairs.size !== count) return true;
    for (const one of things) if (pairs.get(one.id)?.shown !== one) return true;
    return false;
  };
  return (doc.kind === "project" && doc.gis !== link.gis.shown)
    || (now.meta !== undefined && link.meta.shown !== now.meta)
    || other(link.cpts, now.cpts.values(), now.cpts.size) || other(link.bores, now.bores.values(), now.bores.size)
    || other(link.calculations, now.calculations, now.calculations.length)
    || link.subsurface.shown !== useSubsurfaceStore.getState().byDoc.get(doc.id)
    || (getLatestTekening(doc.id) ?? undefined) !== link.drawing.shown;
}

/** Een opdracht van het scherm. Mislukt zij, dan komt terug wat er in de module staat. */
async function attempt(id: string, params: Params): Promise<boolean> {
  try {
    await execute(id, params);
    return true;
  } catch (error) {
    if (!(error instanceof NotNow)) say(why(error), true);
    return false;
  }
}

/** Een enkele verplaatsing, toevoeging achteraan of verwijdering. Een andere volgorde vergt de hele lijst. */
function oneEdit<T extends { id: string }>(before: T[], after: T[]) {
  const i = before.findIndex((one, index) => !same(one, after[index]));
  if (i < 0) return after.length === before.length + 1 ? { item: after[before.length], remove: false } : undefined;
  if (before.length === after.length && before[i].id === after[i].id && same(before.slice(i + 1), after.slice(i + 1))) {
    return { item: after[i], remove: false };
  }
  if (same(before.slice(i + 1), after.slice(i))) return { item: before[i], remove: true };
}

async function giveMap(before: ProjectMap | undefined, now: ProjectMap | undefined) {
  const updates = changed(before, now as Json);
  if (!updates) return true;
  if (now?.layers && Object.keys(updates).length === 1 && updates.layers) {
    const edit = oneEdit(before?.layers ?? catalogToIfcgisLayers(), now.layers);
    if (edit && !edit.remove) {
      const { id, enabled, opacity } = edit.item;
      return attempt("map.setLayer", { id, enabled, opacity });
    }
  }
  return attempt("map.update", updates);
}

async function giveDocument(id: string) {
  const link = links.get(id);
  if (!link || !(await bringToFront(link.tab))) return;
  const doc = documents().find((one) => one.id === id);
  if (!doc || doc.kind === "gwp") return;
  const now = contentOf(doc);

  if (now.meta && now.meta !== link.meta.shown) {
    const params = metaChanges(module.getProject().meta, now.meta);
    const ok = !params || (await attempt("project.update", params));
    link.meta = pair(now.meta, module.getProject().meta, ok);
  }
  if (doc.kind === "project" && doc.gis !== link.gis.shown) {
    const ok = await giveMap(link.gis.shown as ProjectMap | undefined, doc.gis);
    link.gis = pair(doc.gis, module.getProject().rest.gis, ok);
  }
  await giveThings("cpt", link.cpts, now.cpts, () => module.getProject().cpts);
  await giveThings("bore", link.bores, now.bores, () => module.getProject().bores);
  await giveCalculations(link, now.calculations);

  const subsurface = useSubsurfaceStore.getState().byDoc.get(id);
  if (subsurface !== link.subsurface.shown) {
    const kept = () => module.getProject().rest.subsurface;
    const changes = subsurface && changed(kept(), subsurface as unknown as Json);
    // Een leeg blok is nog niets: het scherm maakt het al bij het bekijken.
    const ok = !changes || (kept() === undefined && isEmpty(subsurface)) || (await attempt("subsurface.update", { changes }));
    link.subsurface = pair(subsurface, kept(), ok);
  }
  await giveDrawing(id, link);
}

const isEmpty = (d: { regis: unknown; geotop: unknown; wells: unknown; groundwater: { phreaticNap: number | null; heads: (number | null)[] } }) =>
  !d.regis && !d.geotop && !d.wells && d.groundwater.phreaticNap === null && !d.groundwater.heads.some((h) => h !== null);

/** `kept` blijft leeg als het in de module anders is dan op het scherm; dan komt het bij `show` vandaar. */
const pair = (shown: unknown, kept: unknown, ok = true): Pair => ({ shown, kept: ok ? kept : nothing });

function metaChanges(was: ProjectMeta, now: ProjectMeta): Params | undefined {
  const params: Params = {};
  for (const [field, name] of [["title", "title"], ["client", "client"], ["location", "location"], ["project_number", "number"], ["author", "author"], ["date", "date"]] as const) {
    if ((was[field] ?? "") !== (now[field] ?? "")) params[name] = now[field] ?? "";
  }
  for (const field of ["introduction", "levelling", "groundwater"] as const) {
    const text = now.report_texts?.[field] ?? "";
    if ((was.report_texts?.[field] ?? "") !== text) params[field] = text;
  }
  return Object.keys(params).length ? params : undefined;
}

async function giveThings<T extends { id: string }>(kind: "cpt" | "bore", pairs: Map<string, Pair>, now: ReadonlyMap<string, T>, kept: () => Map<string, T>) {
  const gone = [...pairs.keys()].filter((id) => !now.has(id)), added = [...now.keys()].filter((id) => !pairs.has(id));
  // Een andere naam op dezelfde plek is hetzelfde ding.
  const renamed = gone.length === 1 && added.length === 1 && [...pairs.keys()].indexOf(gone[0]) === [...now.keys()].indexOf(added[0]) && kept().has(gone[0]);
  for (const id of gone) {
    pairs.delete(id);
    if (!renamed && kept().has(id)) await attempt(`${kind}.remove`, { id });
  }
  for (const [id, one] of now) {
    if (pairs.get(id)?.shown === one) continue;
    const was = kept().get(renamed && id === added[0] ? gone[0] : id);
    const changes = was && changed(was, one as unknown as Json);
    const ok = was ? !changes || (await attempt(`${kind}.update`, { id: was.id, changes })) : await attempt(`${kind}.add`, { [kind]: one });
    pairs.set(id, pair(one, kept().get(id), ok));
  }
}

/** Eén paal wijzigen laat de rest van de plaatsing ongemoeid. Bij dubbele nummers in oude bestanden
 * wijst alleen de rij de juiste paal aan en moet de hele plaatsing worden doorgegeven. */
function pileEdit(was: CalculationInstance, next: CalculationInstance["placement"]): [string, Params] | undefined {
  if (next?.kind !== "piles") return;
  const before = was.placement?.kind === "piles" ? was.placement.positions : [];
  const edit = oneEdit(before, next.positions);
  if (!edit || before.filter(p => p.id === edit.item.id).length > 1) return;
  const { id: pileId, x, y, label, cptId } = edit.item;
  const id = was.id;
  return edit.remove ? ["calculation.removePile", { id, pileId }]
    : ["calculation.placePile", { id, pileId, x, y, label: label ?? "", cptId: cptId ?? "" }];
}

export function placementField(docId: string | null, calc: CalculationInstance, placement: CalculationInstance["placement"]) {
  return fieldCommand(docId, ...(pileEdit(calc, placement) ?? ["calculation.update", { id: calc.id, placement }]));
}

async function giveCalculations(link: Link, now: CalculationInstance[]) {
  const kept = (id: string) => module.getProject().calculations.find((one) => one.id === id);
  for (const id of [...link.calculations.keys()]) if (!now.some((one) => one.id === id)) {
    link.calculations.delete(id);
    if (kept(id)) await attempt("calculation.remove", { id });
  }
  for (const one of now) {
    if (link.calculations.get(one.id)?.shown === one) continue;
    const was = kept(one.id);
    const input = { input: one.input, complete: true };
    // De plaats in het project hoort bij de berekening; een lege plaatsing haalt haar weg.
    const changes = !was ? {} : {
      ...(was.name === one.name ? {} : { name: one.name }), ...(same(was.input, one.input) ? {} : input),
      ...(same(was.placement, one.placement) ? {} : { placement: one.placement ?? {} }),
    };
    const pile = was && "placement" in changes && Object.keys(changes).length === 1 && pileEdit(was, one.placement);
    const ok = !was ? await attempt("calculation.add", { id: one.id, module: one.moduleId, name: one.name, ...input, ...(one.placement ? { placement: one.placement } : {}) })
      : pile ? await attempt(...pile) : !Object.keys(changes).length || (await attempt("calculation.update", { id: one.id, ...changes }));
    link.calculations.set(one.id, pair(one, kept(one.id), ok));
  }
}

/** Het scherm vult een nieuwe tekening zelf vast in. Pas als de persoon iets tekent of kiest, hoort zij bij het project. */
const untouched = new Map<string, { first?: TekeningFullState; chosen: boolean }>();
const drawn = ({ center: _center, scale: _scale, titleBlock: _titleBlock, ...rest }: TekeningFullState) => rest as unknown as Json;

/** De persoon koos iets wat het scherm ook zelf kan invullen: de schaal of een veld van het titelblok. */
export function drawingChosen(docId: string | null | undefined) {
  if (docId) untouched.set(docId, { first: untouched.get(docId)?.first, chosen: true });
}

/** Een nieuwe tekening heeft nog geen papier of middelpunt in het bestand. Geef die de eerste keer mee. */
export function setDrawingScale(id: string | null, scale: number) {
  const tek = id && getLatestTekening(id);
  if (tek) {
    const rest = module.getProject().rest;
    const { tekening, title_block } = mergedDrawing(rest, { ...tek, scale, titleBlock: { ...tek.titleBlock, scale: `1:${scale}` } });
    const drawing = changed(rest.tekening, tekening), titleBlock = changed(rest.title_block, title_block);
    if (fieldCommand(id, "drawing.update", { drawing, titleBlock })) return;
  }
  window.dispatchEvent(new CustomEvent("ogs:tekening-set-scale", { detail: { scale } }));
}

async function giveDrawing(id: string, link: Link) {
  const tek = getLatestTekening(id) ?? undefined;
  if (tek === link.drawing.shown) return;
  const kept = () => module.getProject().rest;
  if (tek && kept().tekening === undefined) {
    const first = untouched.get(id) ?? untouched.set(id, { first: tek, chosen: false }).get(id)!;
    if (!first.chosen && first.first && same(drawn(first.first), drawn(tek))) {
      link.drawing = pair(tek, undefined);
      return;
    }
  }
  let ok = true;
  if (tek) {
    const { tekening, title_block } = mergedDrawing(kept(), tek);
    const drawing = changed(kept().tekening, tekening), titleBlock = changed(kept().title_block, title_block);
    if (drawing || titleBlock) ok = await attempt("drawing.update", { drawing, titleBlock });
  }
  link.drawing = pair(tek, kept().tekening, ok);
  link.titleBlock = kept().title_block;
}

// ── Van de module naar het scherm ───────────────────────────────

/** Toon wat er in de sessie staat. */
const noted = new Map<string, string>();
function show() {
  if (giving || !started) return;
  showing = true;
  try {
    const state = getState();
    for (const [id, link] of links) if (!state.documents.some((tab) => tab.id === link.tab)) {
      links.delete(id);
      untouched.delete(id);
      forgetTekening(id);
      useCptStore.setState((s) => showDocuments(s.documents.filter((doc) => doc.id !== id), s.activeDocId));
    }
    for (const tab of state.documents) if (!documentOf(tab.id)) {
      const doc: ProjectDocument = { kind: "project", id: tab.id, title: tab.name, meta: { title: tab.name, client: "", location: "", project_number: "", author: "", date: "" }, cpts: new Map(), bores: new Map(), activeCptId: null };
      links.set(doc.id, { ...linkOf(tab.id), meta: { shown: doc.meta, kept: undefined } });
      useCptStore.setState((s) => showDocuments([...s.documents, doc], s.activeDocId));
    }
    const front = state.front && documentOf(state.front);
    if (front) reconcile(front, links.get(front)!);
    // De sessie zette zelf een ander tabblad vooraan, zoals bij openen of sluiten.
    if (state.front !== seenFront && front) useCptStore.setState((s) => (s.activeDocId === front ? s : showDocuments(s.documents, front)));
    seenFront = state.front;
    // Geopend of opgeslagen: bovenaan de recente bestanden, met de schemaversie die het bestand noemt.
    if (inApp) for (const { id, opened } of snapshot()) if (opened && noted.get(id) !== opened.text) {
      noted.set(id, opened.text);
      void noteRecentFile(opened.path, schemaOfText(opened.text)).catch(() => {});
    }
    useCptStore.setState((s) => {
      let other = false;
      const next = s.documents.map((doc) => {
        const tab = state.documents.find((one) => one.id === links.get(doc.id)?.tab);
        // Een los tabblad heeft het pad van de GEF of XML waar het uit komt; de sessie bewaart daar niet in.
        const path = tab?.path ?? (doc.kind === "project" ? undefined : doc.path);
        if (!tab || (path === doc.path && tab.unsaved === !!doc.unsaved)) return doc;
        other = true;
        return { ...doc, path, unsaved: tab.unsaved };
      });
      return other ? { documents: next } : s;
    });
  } finally {
    showing = false;
  }
}

/**
 * Neem de laatste versie uit de module over, met alleen de nog niet doorgegeven wijzigingen van het scherm.
 */
function take<T>(pairs: Map<string, Pair>, id: string, shown: T | undefined, kept: T | undefined): T | undefined {
  const last = pairs.get(id);
  if (kept === undefined) {
    if (!last || shown !== last.shown) return shown;
    pairs.delete(id);
    return undefined;
  }
  if (last && last.kept === kept) return shown;
  if (shown !== undefined && last?.shown !== shown) return shown;
  const next = shown !== undefined && same(shown, kept) ? shown : kept;
  // Weggehaald op het scherm en nog niet doorgegeven.
  if (shown === undefined && last) return undefined;
  pairs.set(id, { shown: next, kept });
  return next;
}

/** In de volgorde van het scherm; komt er iets bij uit de module, dan in die van de module, met daarna wat alleen het scherm heeft. */
function takeAll<T extends { id: string }>(pairs: Map<string, Pair>, shown: Iterable<T>, kept: Iterable<T>): { list: T[]; other: boolean } {
  const before = [...shown], of = new Map(before.map((one) => [one.id, one]));
  let list: T[] = [];
  const ids = new Set<string>();
  for (const one of kept) {
    ids.add(one.id);
    const next = take(pairs, one.id, of.get(one.id), one);
    if (next) list.push(next);
  }
  for (const one of before) if (!ids.has(one.id)) {
    const next = take<T>(pairs, one.id, one, undefined);
    if (next) list.push(next);
  }
  if (list.every((one) => of.has(one.id))) {
    const next = new Map(list.map((one) => [one.id, one]));
    list = before.flatMap((one) => next.get(one.id) ?? []);
  }
  return { list, other: list.length !== before.length || list.some((one, i) => one !== before[i]) };
}

/** Alleen voor het document dat in de module staat. */
function reconcile(id: string, link: Link) {
  const was = showing;
  showing = true;
  try {
    const kept = module.getProject(), doc = documents().find((one) => one.id === id);
    if (!doc || doc.kind === "gwp") return;
    const now = contentOf(doc);
    const cpts = takeAll(link.cpts, now.cpts.values(), kept.cpts.values());
    const bores = takeAll(link.bores, now.bores.values(), kept.bores.values());
    const calculations = takeAll(link.calculations, now.calculations, kept.calculations);
    if (calculations.other) useCalculationsStore.getState().loadFromIfcx(id, calculations.list);

    const stored = useSubsurfaceStore.getState();
    const shownModel = stored.byDoc.get(id), keptModel = kept.rest.subsurface;
    if (keptModel !== link.subsurface.kept && shownModel === link.subsurface.shown) {
      if (!same(shownModel, keptModel)) {
        if (keptModel === undefined) stored.remove(id);
        else if (readsSubsurface(keptModel)) stored.load(id, keptModel);
      }
      link.subsurface = { shown: useSubsurfaceStore.getState().byDoc.get(id), kept: keptModel };
    }

    let meta = now.meta ?? kept.meta;
    if (link.meta.kept !== kept.meta && now.meta === link.meta.shown) {
      if (!same(meta, kept.meta)) meta = kept.meta;
      if (now.meta) link.meta = { shown: meta, kept: kept.meta };
    }

    if (doc.kind === "project" && doc.gis === link.gis.shown && link.gis.kept !== kept.rest.gis) {
      const gis = kept.rest.gis as ProjectDocument["gis"];
      link.gis = pair(gis, gis);
      if (!same(doc.gis, gis)) useCptStore.setState(s => ({
        documents: s.documents.map(d => d.id === id ? { ...d, gis, mapRevision: (doc.mapRevision ?? 0) + 1 } : d),
      }));
    }
    const fromFile = takeDrawing(id, link, kept.rest);
    // Een los tabblad is een project zodra er meer in zit dan die ene sondering of boring, of als het een bestand heeft.
    const only = doc.kind === "cpt" ? cpts.list.length === 1 && !bores.list.length : doc.kind === "bore" ? bores.list.length === 1 && !cpts.list.length : false;
    const loose = only && !calculations.list.length && !kept.unread.length && kept.rest.tekening === undefined && keptModel === undefined
      && !getState().documents.find((one) => one.id === link.tab)?.path;
    if (doc.kind !== "project" && loose) {
      if (!cpts.other && !bores.other) return;
      return shown(id, (one) => (one.kind === "cpt" ? { ...one, cpt: cpts.list[0] } : one.kind === "bore" ? { ...one, bore: bores.list[0] } : one));
    }
    if (doc.kind === "project" && !cpts.other && !bores.other && meta === doc.meta && fromFile === undefined) return;
    if (doc.kind !== "project") link.meta = { shown: meta, kept: kept.meta };
    const active = doc.kind === "project" ? doc.activeCptId : null;
    shown(id, (one) => ({
      kind: "project", id, title: meta.title || one.title, path: one.kind === "project" ? one.path : undefined, unsaved: one.unsaved, meta,
      cpts: new Map(cpts.list.map((cpt) => [cpt.id, cpt])), bores: new Map(bores.list.map((bore) => [bore.id, bore])),
      activeCptId: active && cpts.list.some((cpt) => cpt.id === active) ? active : cpts.list[0]?.id ?? null,
      gis: one.kind === "project" ? one.gis : undefined, mapRevision: one.kind === "project" ? one.mapRevision : undefined,
      drawingFromFile: fromFile ?? (one.kind === "project" ? one.drawingFromFile : undefined),
      drawingShown: ((one.kind === "project" && one.drawingShown) || 0) + (fromFile === undefined ? 0 : 1),
    }));
  } finally {
    showing = was;
  }
}

function shown(id: string, change: (doc: AppDocument) => AppDocument) {
  useCptStore.setState((s) => {
    const pdfCache = new Map(s.pdfCache), ifcCache = new Map(s.ifcCache);
    pdfCache.delete(id);
    ifcCache.delete(id);
    return { pdfCache, ifcCache, ...showDocuments(s.documents.map((doc) => (doc.id === id ? change(doc) : doc)), s.activeDocId) };
  });
  const doc = documents().find((one) => one.id === id);
  if (doc) {
    schedulePdfPreview(doc);
    scheduleIfcGenerate(doc);
  }
}

/** Zet de tekening klaar voor het tekenblad als een ander haar wijzigde. Geeft dan of er een tekening is. */
function takeDrawing(id: string, link: Link, rest: Json): boolean | undefined {
  const { tekening, title_block } = rest;
  if (tekening === link.drawing.kept && title_block === link.titleBlock) return undefined;
  const latest = getLatestTekening(id) ?? undefined;
  if (latest !== link.drawing.shown && link.drawing.shown !== undefined) return undefined;
  const now = latest && mergedDrawing(rest, latest);
  const equal = now ? same(now.tekening, tekening) && same(now.title_block, title_block) : tekening === undefined && title_block === undefined;
  link.titleBlock = title_block;
  if (equal) {
    link.drawing = { shown: latest, kept: tekening };
    return undefined;
  }
  forgetTekening(id);
  untouched.delete(id);
  link.drawing = { shown: undefined, kept: tekening };
  const state = tekeningStateFromIfcgis(tekening) ?? (title_block === undefined ? null : blank());
  if (!state) return false;
  setPendingTekeningRestore({ ...state, titleBlock: titleBlockFromIfcgis(title_block) ?? state.titleBlock }, id);
  return true;
}
const blank = (): TekeningFullState => ({
  paperSize: "A3", scale: 500, center: { lat: 51.81435338, lon: 4.66003133, zoom: 18 }, markers: [], rasters: [], lines: [], coordTags: [], overlay: null,
  titleBlock: { project: "", projectNumber: "", address: "", drawingNumber: "", scale: "", date: "", drawnBy: "", checkedBy: "", version: "" },
});

/** Een bestand kan al binnenkomen terwijl de app nog start. */
async function ready() {
  if (!starting) throw new Error("The session did not start.");
  await starting;
}

// ── Bestanden ───────────────────────────────────────────────────

/** Open een projectbestand. In de browser is `path` alleen een naam, en is de inhoud al gelezen. */
export async function openProject(path: string, content?: string): Promise<void> {
  giveDrafts();
  await ready();
  await inOrder(async () => {
    if (inApp && content === undefined) await execute("file.open", { path });
    else if (inApp) await openText(content!, /\.([^.]+)$/.exec(path)?.[1].toLowerCase() ?? "ifcx", true);
    else {
      filesElsewhere(() => ({ open: async () => ({ path, text: content! }), write: async () => null }));
      try {
        await execute("file.open");
      } finally {
        filesElsewhere(() => undefined);
      }
    }
    follow();
  });
}

/** Wat de sessie net vooraan zette, komt ook op het scherm vooraan. */
function follow() {
  giving = false;
  show();
  giving = true;
}

/** Sluit een tabblad; is er iets niet bewaard, dan zegt de persoon of dat weg mag. */
export async function closeDocument(id: string): Promise<void> {
  giveDrafts();
  await inOrder(async () => {
    const link = links.get(id);
    if (!link) {
      showing = true;
      useCptStore.setState((s) => showDocuments(s.documents.filter((doc) => doc.id !== id), s.activeDocId));
      showing = false;
      return;
    }
    if (!(await bringToFront(link.tab))) return;
    await execute("file.close").catch((error: unknown) => {
      if (!(error instanceof NotNow)) throw error;
    });
    const active = useCptStore.getState().activeDocId;
    seenFront = active === id ? null : getState().front;
    follow();
  });
}

/** Doe iets met een document vooraan, ook als de persoon intussen een ander tabblad koos. */
export async function withDocument<T>(id: string, work: () => Promise<T>): Promise<T> {
  giveDrafts();
  await ready();
  return inOrder(async () => {
    const link = links.get(id);
    if (!link || !(await bringToFront(link.tab))) throw new Error(i18next.t("app:store.noProject", { defaultValue: "Geen project actief." }));
    const answer = await work();
    reconcile(id, link);
    return answer;
  });
}

/** Het project vooraan als de tekst van een .ifcx, om te laten zien. */
export async function documentText(): Promise<string> {
  await flush();
  const opened = snapshot().find(tab => tab.front)?.opened;
  const ours = module.write("ifcx");
  // Alleen bij een IFCX-opbouw is de oorspronkelijke tekst dezelfde soort als de preview.
  return opened && isNodeFile(readJson(opened.base)) ? merged(opened, ours, module.separate) : ours;
}

/** Het bestand waar een document uit kwam, met de inhoud van toen. */
export const openedFile = (id: string) => snapshot().find((one) => one.id === links.get(id)?.tab)?.opened ?? undefined;

/** Voert een opdracht uit die alleen het venster kan. */
export { onCommand } from "../openaec-kit/session";
/** Het tabblad van de sessie bij een document van het scherm. */
export const tabOf = (id: string): string | undefined => links.get(id)?.tab;
