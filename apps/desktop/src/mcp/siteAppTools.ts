import definitions from "./mcp-tools.json";
import { useCalculationsStore, type SheetView } from "../calc/framework/store";
import { CALC_REGISTRY, getCalcModule } from "../calc/framework/registry";
import type { CalculationInstance } from "../calc/framework/types";
import { flush } from "../module/screen";
import { execute, type Params } from "../openaec-kit/session";
import { docsDocument } from "../utils/siteHost";
import { useCptStore } from "../store/useCptStore";
import type { Cpt } from "../types/cpt";

export interface SiteAppTools {
  tools(): Promise<string[]>;
  definitions(): Promise<typeof definitions>;
  run(name: string, args?: Record<string, unknown>): Promise<unknown>;
}
declare global { interface Window { __OPDS_APP__?: SiteAppTools } }
const unsupported = new Set(["open_file", "add_cpt", "save_project", "export_report", "export_ifcx"]);
const MAX_RESULT = 30000;
/** De weergaven van de werkplek, zoals `view.show` ze noemt. */
const VIEWS: Record<string, string> = { home: "chart", model3d: "soil3d" };

const give = <T,>(id: string, params?: Params) => execute(id, params, "assistant") as Promise<T>;
/** Kort: de invoer en de bronkop van een sondering vraagt de assistent apart op. */
function overview() {
  const { documents, activeDocId, activeCptId, projectMeta, cpts } = useCptStore.getState(), store = useCalculationsStore.getState();
  return structuredClone({
    activeDocId, activeCptId, projectMeta,
    documents: documents.map(({ id, kind, title, path }) => ({ id, kind, title, path })),
    cpts: Array.from(cpts.values(), (cpt) => ({ id: cpt.id, pointCount: cpt.points.length })),
    calculations: (activeDocId ? store.getList(activeDocId) : []).map(({ id, moduleId, name }) => ({ id, moduleId, name })),
    activeCalculationId: store.getActive()?.docId === activeDocId ? store.activeCalcId : null,
    modules: CALC_REGISTRY.map(({ id, name, status }) => ({ id, name, status })),
  });
}
const after = async (work?: Promise<unknown>) => { await work; await flush(); return overview(); };
const only = (args: Params, names: string[]) => {
  const other = Object.keys(args).find((name) => !names.includes(name));
  if (other) throw new Error(`Onbekend veld: ${other}`);
};

/** Elke opdracht van de werkplek-assistent is een opdracht uit commands.json. */
const TOOLS: Record<string, (args: Params) => Promise<unknown>> = {
  get_state: (args) => { only(args, []); return after(); },
  async get_cpt({ id, offset = 0, limit = 100, ...rest }) {
    if (Object.keys(rest).length || !Number.isInteger(offset) || Number(offset) < 0 || !Number.isInteger(limit) || Number(limit) < 1 || Number(limit) > 200) throw new Error("Gebruik offset >= 0 en limit van 1 tot 200");
    const cpt = await give<Cpt>("cpt.get", { id });
    return {
      id: cpt.id, position: cpt.position, total: cpt.points.length, offset,
      metadata: { source_file: cpt.metadata.source_file, ground_level_nap: cpt.metadata.ground_level_nap, quality_regime: cpt.metadata.quality_regime },
      points: cpt.points.slice(Number(offset), Number(offset) + Number(limit)).map(({ depth, depth_nap, qc, fs, rf, u2, inclination }) => ({ depth, depth_nap, qc, fs, rf, u2, inclination })),
    };
  },
  async get_calculation(args) {
    only(args, ["id"]);
    const { id, moduleId, name, input, createdAt, updatedAt, result } = await give<CalculationInstance & { result: unknown }>("calculation.get", args);
    return { instance: { id, moduleId, name, input, createdAt, updatedAt }, result };
  },
  get_capacity_table: (args) => give("calculation.capacityTable", args),
  select_document(args) {
    only(args, ["id"]);
    const { documents, setActiveDoc } = useCptStore.getState();
    if (!documents.some((doc) => doc.id === args.id)) throw new Error("Document is niet geopend");
    setActiveDoc(String(args.id));
    return after(give("view.show", { view: "chart" }));
  },
  show_view(args) {
    only(args, ["view"]);
    return after(give("view.show", { view: VIEWS[String(args.view)] ?? args.view }));
  },
  async new_project(args) {
    only(args, ["title"]);
    await give("file.new");
    if (args.title !== undefined) await give("project.update", { title: args.title });
    return after(give("view.show", { view: "chart" }));
  },
  set_project_meta(args) {
    only(args, ["patch"]);
    const { project_number: number, ...patch } = args.patch as Params;
    return after(give("project.update", { ...patch, ...(number === undefined ? {} : { number }) }));
  },
  async add_calculation({ moduleId = "pile-bearing-capacity", ...args }) {
    only(args, ["name", "input"]);
    if (moduleId !== "pile-bearing-capacity") throw new Error("Rekenmodule niet beschikbaar voor de werkplek-assistent");
    const { id } = await give<{ id: string }>("calculation.add", { ...args, module: moduleId });
    await flush();
    await give("calculation.show", { id });
    return { id, ...overview() };
  },
  async update_calculation(args) {
    only(args, ["id", "patch"]);
    await give("calculation.update", { id: args.id, input: args.patch });
    return { id: args.id, input: (await give<CalculationInstance>("calculation.get", { id: args.id })).input };
  },
  async select_calculation(args) {
    only(args, ["id", "view", "cptId"]);
    await flush();
    const view = (args.view ?? "sheet") as SheetView, doc = useCptStore.getState().activeDocId;
    const instance = doc && useCalculationsStore.getState().getList(doc).find((one) => one.id === args.id);
    if (!instance) throw new Error("Berekening ontbreekt in het actieve project");
    if (!["sheet", "model", "table", "print", "settings"].includes(view)) throw new Error("Onbekende weergave");
    if (view === "table" && instance.moduleId !== "pile-bearing-capacity") throw new Error("Alleen het paaldraagvermogen heeft een draagvermogentabel");
    if (view === "print" && !getCalcModule(instance.moduleId)?.buildReport) throw new Error("Deze berekening heeft geen afdrukvoorbeeld");
    await give("calculation.show", { id: args.id });
    useCalculationsStore.getState().navigate(instance.id, view, args.cptId ? String(args.cptId) : null);
    return overview();
  },
};

export function registerSiteAppTools(): () => void {
  let queue: Promise<unknown> = Promise.resolve();
  let disposed = false;
  const api: SiteAppTools = {
    async tools() { return definitions.map(d => d.name); },
    async definitions() { return structuredClone(definitions); },
    run(name, args = {}) {
      const action = async () => {
        if (disposed) throw new Error("Werkpleksessie is gesloten");
        const suffix = name.replace(/^geotechniek_/, "");
        if (unsupported.has(suffix)) throw new Error(`niet_in_browser: ${name}`);
        const tool = definitions.some(d => d.name === name) && TOOLS[suffix];
        if (!tool) throw new Error(`Onbekende opdracht: ${name}`);
        const id = useCptStore.getState().activeDocId;
        if (["set_project_meta", "add_calculation", "update_calculation"].includes(suffix) && id && docsDocument(id)?.readOnly) throw new Error("Document is alleen-lezen");
        await flush();
        const result = await tool(args);
        if (JSON.stringify(result).length > MAX_RESULT) throw new Error("Antwoord te groot; beperk de selectie of pagineer de sondering");
        return result;
      };
      const result = queue.then(action);
      queue = result.catch(() => {});
      return result;
    },
  };
  window.__OPDS_APP__ = api;
  return () => { disposed = true; if (window.__OPDS_APP__ === api) delete window.__OPDS_APP__; };
}
