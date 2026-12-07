import definitions from "./mcp-tools.json";
import { docsDocument } from "../utils/siteHost";
import { useCptStore } from "../store/useCptStore";

export interface SiteAppTools {
  tools(): Promise<string[]>;
  definitions(): Promise<typeof definitions>;
  run(name: string, args?: Record<string, unknown>): Promise<unknown>;
}
declare global { interface Window { __OPDS_APP__?: SiteAppTools } }
const unsupported = new Set(["open_file", "add_cpt", "save_project", "export_report", "export_ifcx"]);
const MAX_RESULT = 30000;
/** The native bridge and managed transport execute the same validated Studio operations. */
export function registerSiteAppTools(changeView: (view: string) => void): () => void {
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
        const definition = definitions.find(d => d.name === name);
        if (!definition) throw new Error(`Onbekende opdracht: ${name}`);
        if (suffix === "add_calculation" && args.moduleId !== undefined && args.moduleId !== "pile-bearing-capacity") throw new Error("Rekenmodule niet beschikbaar voor de werkplek-assistent");
        const id = useCptStore.getState().activeDocId;
        if (["set_project_meta", "add_calculation", "update_calculation"].includes(suffix) && id && docsDocument(id)?.readOnly) throw new Error("Document is alleen-lezen");
        const { executeStudioTool } = await import("./studioTools");
        let result: unknown;
        if (suffix === "get_cpt") {
          const { id, offset = 0, limit = 100, ...rest } = args;
          if (Object.keys(rest).length || !Number.isInteger(offset) || Number(offset) < 0 || !Number.isInteger(limit) || Number(limit) < 1 || Number(limit) > 200) throw new Error("Gebruik offset >= 0 en limit van 1 tot 200");
          const cpt = await executeStudioTool("studio_get_cpt", { id }, changeView) as import("../types/cpt").Cpt;
          result = { id: cpt.id, position: cpt.position, metadata: { source_file: cpt.metadata.source_file, ground_level_nap: cpt.metadata.ground_level_nap, quality_regime: cpt.metadata.quality_regime }, total: cpt.points.length, offset, points: cpt.points.slice(Number(offset), Number(offset) + Number(limit)).map(({ depth, depth_nap, qc, fs, rf, u2, inclination }) => ({ depth, depth_nap, qc, fs, rf, u2, inclination })) };
        } else result = await executeStudioTool(`studio_${suffix}`, args, changeView);
        // The native snapshot includes full calculation inputs and source headers. Keep the
        // assistant's overview small; detailed calculation/CPT queries remain explicit.
        if (result && typeof result === "object" && "documents" in result) {
          const state = result as Record<string, unknown>;
          state.calculations = (state.calculations as Record<string, unknown>[]).map(({ id, moduleId, name }) => ({ id, moduleId, name }));
          state.cpts = (state.cpts as { id: string; pointCount: number }[]).map(({ id, pointCount }) => ({ id, pointCount }));
        }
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
