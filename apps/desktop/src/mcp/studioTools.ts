import { newProjectDocument, openPathByExtension, addCptToActiveProject, openDocumentForPath, useCptStore } from "../store/useCptStore";
import { readSourceFile } from "../utils/sourceEncoding";
import { saveProject } from "../store/projectSave";
import { useCalculationsStore } from "../calc/framework/store";
import { CALC_REGISTRY, getCalcModule } from "../calc/framework/registry";
import type { PileInput } from "../calc/modules/pile-bearing-capacity/types";
import {computeCapacityMatrix,chooseLevels,defaultCapacityConfig,invalidReason} from '../calc/modules/pile-bearing-capacity/capacity-table';
import type { SheetView } from '../calc/framework/store';
import type { ProjectMeta } from "../types/cpt";
import { foundationAdvice } from '../calc/modules/foundation-advice/pile-options';
import { calculationPatch, keys, object, text } from '../calc/framework/inputPatch';

function filePath(value: unknown, projectOnly: boolean): string {
  const path = text(value, "Bestandspad");
  if (!/^(?:[a-z]:[\\/]|\\\\|\/)/i.test(path) || path.includes("\0") || !(projectOnly ? /\.(ifcgeo|ifcgis|ifcx)$/i : /\.(ifcgeo|ifcgis|ifcx|gef|xml)$/i).test(path)) {
    throw new Error("Gebruik een absoluut pad naar een ondersteund Studio-bestand");
  }
  return path;
}
/** Absoluut pad naar een PDF-bestand. */
function pdfPath(value: unknown): string {
  const path = text(value, "Bestandspad");
  if (!/^(?:[a-z]:[\\/]|\\\\|\/)/i.test(path) || path.includes("\0") || !/\.pdf$/i.test(path)) {
    throw new Error("Gebruik een absoluut pad naar een .pdf-bestand");
  }
  return path;
}
function project() {
  const state = useCptStore.getState();
  const doc = state.documents.find(d => d.id === state.activeDocId);
  if (!doc || doc.kind !== "project") throw new Error("Open of maak eerst een project");
  return doc;
}
function context() {
  const { cpts, activeCptId, projectMeta } = useCptStore.getState();
  return { cpts, activeCptId, projectMeta };
}
function calculation(id: unknown) {
  const doc = project();
  const instance = useCalculationsStore.getState().getList(doc.id).find(c => c.id === text(id, "Berekenings-ID"));
  if (!instance) throw new Error("Berekening ontbreekt in het actieve project");
  const module = getCalcModule(instance.moduleId);
  if (!module) throw new Error("Deze rekenmodule is niet beschikbaar");
  return { doc, instance, module };
}

function snapshot() {
  const state = useCptStore.getState();
  return structuredClone({
    activeDocId: state.activeDocId,
    activeCptId: state.activeCptId,
    projectMeta: state.projectMeta,
    documents: state.documents.map(doc => ({ id: doc.id, kind: doc.kind, title: doc.title, path: doc.path })),
    cpts: Array.from(state.cpts.values(), cpt => ({ id: cpt.id, metadata: cpt.metadata, pointCount: cpt.points.length })),
    calculations: state.activeDocId ? useCalculationsStore.getState().getList(state.activeDocId) : [],
    activeCalculationId: useCalculationsStore.getState().getActive()?.docId === state.activeDocId ? useCalculationsStore.getState().activeCalcId : null,
    modules: CALC_REGISTRY.map(module => ({ id: module.id, name: module.name, status: module.status })),
  });
}

/** Typed operations on the actual window stores; no keyboard or pointer injection. */
/** Weergaven die `studio_show_view` kan openen, met de bijbehorende ribbon-tab. */
export const STUDIO_VIEW_TABS: Record<string, string> = {
  home: "start", map: "kaart", report: "rapport", drawing: "tekening",
  calculations: "berekeningen", model3d: "model3d", ifc: "ifc",
};

export async function executeStudioTool(tool: string, rawArgs: unknown, changeView: (view: string) => void): Promise<unknown> {
  const args = object(rawArgs, "Argumenten");
  switch (tool) {
    case "studio_get_state": keys(args, []); return snapshot();
    case "studio_get_cpt": {
      keys(args, ["id"]);
      const cpt = useCptStore.getState().cpts.get(text(args.id, "Sonderings-ID"));
      if (!cpt) throw new Error("Sondering ontbreekt in het actieve project");
      return structuredClone(cpt);
    }
    case "studio_new_project": {
      keys(args, ["title"]);
      const title = args.title === undefined ? undefined : text(args.title, "Projectnaam");
      newProjectDocument();
      if (title) useCptStore.getState().setProjectMeta({ title });
      changeView("default"); return snapshot();
    }
    case "studio_select_document": {
      keys(args, ["id"]); const id = text(args.id, "Document-ID");
      if (!useCptStore.getState().documents.some(doc => doc.id === id)) throw new Error("Document is niet geopend");
      useCptStore.getState().setActiveDoc(id); changeView("default"); return snapshot();
    }
    case "studio_show_view": {
      keys(args, ["view"]);
      const view = text(args.view, "Weergave");
      const tab = STUDIO_VIEW_TABS[view];
      if (!tab) throw new Error(`Onbekende weergave; kies uit ${Object.keys(STUDIO_VIEW_TABS).join(", ")}`);
      // Via de ribbon schakelen zodat tab en hoofdweergave gelijk blijven.
      window.dispatchEvent(new CustomEvent("ogs:ribbon-switch", { detail: { tab } }));
      return snapshot();
    }
    case "studio_open_file": {
      keys(args, ["path", "reload"]);
      const path = filePath(args.path, false);
      const reload = args.reload === undefined ? false : args.reload === true;
      if (args.reload !== undefined && typeof args.reload !== "boolean") throw new Error("reload moet waar of onwaar zijn");
      // Al geopend: dat document activeren (of met reload in hetzelfde document herladen), geen tweede kopie.
      const already = openDocumentForPath(path);
      if (!await openPathByExtension(path, { reload })) throw new Error("Bestand kon niet worden geopend");
      changeView("default"); return { ...snapshot(), opened: already ? (reload ? "reloaded" : "already-open") : "opened" };
    }
    case "studio_add_cpt": {
      keys(args, ["path"]);
      const doc = project();
      const path = filePath(args.path, false);
      if (!/\.(gef|xml|ifcgeo)$/i.test(path)) throw new Error("Alleen GEF-, BRO-XML- of ifcgeo-sonderingen");
      const { text, diagnostics } = await readSourceFile(path);
      const cpt = await addCptToActiveProject(text, path.split(/[\\/]/).pop() ?? path, doc.id, diagnostics);
      return { cptId: cpt.id, ...snapshot() };
    }
    case "studio_set_project_meta": {
      keys(args, ["patch"]); project();
      const patch = object(args.patch, "Projectgegevens");
      keys(patch, ["title", "client", "location", "project_number", "author", "date"]);
      for (const [key, value] of Object.entries(patch)) if (typeof value !== "string" || (key === "title" && !value.trim())) throw new Error(`Ongeldige projectwaarde: ${key}`);
      useCptStore.getState().setProjectMeta(patch as Partial<ProjectMeta>); return snapshot();
    }
    case "studio_add_calculation": {
      keys(args, ["moduleId", "name", "input"]);
      const doc = project();
      const moduleId = args.moduleId === undefined ? "pile-bearing-capacity" : text(args.moduleId, "Module");
      const module = getCalcModule(moduleId);
      if (!module) throw new Error("Rekenmodule niet beschikbaar voor Studio MCP");
      const input = calculationPatch(moduleId,module.defaultInput(context()), args.input ?? {}, context());
      const name = args.name === undefined ? module.name : text(args.name, "Berekeningsnaam");
      const id = useCalculationsStore.getState().addCalculation(doc.id, moduleId, name, input);
      changeView("calculations"); return { id, ...snapshot() };
    }
    case "studio_update_calculation": {
      keys(args, ["id", "patch"]);
      const { doc, instance } = calculation(args.id);
      const input = calculationPatch(instance.moduleId,instance.input, args.patch, context());
      useCalculationsStore.getState().updateCalculation(doc.id, instance.id, { input });
      return { id: instance.id, input: structuredClone(input) };
    }
    case "studio_select_calculation": {
      keys(args, ["id", "view", "cptId"]); const { instance, module } = calculation(args.id);
      const view = (args.view === undefined ? "sheet" : text(args.view, "Weergave")) as SheetView;
      if (!["sheet", "model", "table", "print", "settings"].includes(view)) throw new Error("Onbekende weergave");
      if (view === "table" && instance.moduleId !== "pile-bearing-capacity") throw new Error("Alleen het paaldraagvermogen heeft een draagvermogentabel");
      if (view === "print" && !module.buildReport) throw new Error("Deze berekening heeft geen afdrukvoorbeeld");
      const cptId = args.cptId === undefined || args.cptId === null ? null : text(args.cptId, "Sondering");
      useCalculationsStore.getState().navigate(instance.id, view, cptId); changeView("calculations"); return snapshot();
    }
    case "studio_get_capacity_table": {
      keys(args, ["id"]); const { instance } = calculation(args.id);
      if (instance.moduleId !== "pile-bearing-capacity") throw new Error("Alleen het paaldraagvermogen heeft een draagvermogentabel");
      const input = instance.input as PileInput, cpts = useCptStore.getState().cpts;
      const m = computeCapacityMatrix(input, cpts, defaultCapacityConfig(input, [...cpts.keys()]));
      return {
        sizesMm: m.sizesMm, toeNaps: m.toeNaps, target: m.target,
        choices: chooseLevels(m),
        soundings: m.cpts.map(c => ({ cptId: c.cptId, missing: c.missing, note: c.profileNote,
          rcNetD: c.cells.map(row => row.map(cell => cell.result.ok ? cell.result.summary.rcNetD : null)),
          reasons: c.cells.map(row => row.map(cell => cell.result.ok ? null : invalidReason(cell.result.error, cell.result.errorCode))) })),
      };
    }
    case "studio_get_foundation_advice": {
      keys(args, ["id"]); const { doc, instance } = calculation(args.id);
      return foundationAdvice(instance, useCalculationsStore.getState().getList(doc.id), useCptStore.getState().cpts);
    }
    case "studio_export_report": {
      keys(args, ["id", "path"]); const { instance, module } = calculation(args.id);
      const path = pdfPath(args.path);
      if (!module.buildReport) throw new Error("Deze berekening heeft geen rapport");
      const result = module.compute(instance.input, context());
      const bytes = module.buildReport(instance.input, result, context());
      const fs = await import("@tauri-apps/plugin-fs");
      await fs.writeFile(path, bytes);
      return { id: instance.id, path, bytes: bytes.length };
    }
    case "studio_get_calculation": {
      keys(args, ["id"]); const { instance, module } = calculation(args.id);
      return structuredClone({ instance, result: module.compute(instance.input, context()) });
    }
    case "studio_export_ifcx": {
      keys(args, ["path"]);
      const path = text(args.path, "Bestandspad");
      if (!/^(?:[a-z]:[\\/]|\\\\|\/)/i.test(path) || path.includes("\0") || !/\.ifcx$/i.test(path)) {
        throw new Error("Gebruik een absoluut pad naar een .ifcx-bestand");
      }
      const { activeIfcxSource } = await import("../ifcx/exportActive");
      const { documentIfcx, stringifyIfcx } = await import("../ifcx/documentIfcx");
      const source = activeIfcxSource();
      if (!source) throw new Error("Open of maak eerst een project met sonderingen");
      const { doc } = documentIfcx(source);
      const bytes = new TextEncoder().encode(stringifyIfcx(doc));
      const fs = await import("@tauri-apps/plugin-fs");
      await fs.writeFile(path, bytes);
      const count = (code: string) => doc.data.filter((e) => (e.attributes?.["bsi::ifc::class"] as { code?: string } | undefined)?.code === code).length;
      return { path, bytes: bytes.length, boreholes: count("IfcBorehole"), strata: count("IfcGeotechnicalStratum"), piles: count("IfcPile") };
    }
    case "studio_save_project": {
      keys(args, ["path"]); const path = filePath(args.path, true); const doc = project();
      const { title, merged } = await saveProject(doc.id, path);
      return { path, documentId: doc.id, title, ...(merged ? { mergedChangesOfOthers: true } : {}) };
    }
    default: throw new Error(`Onbekende Studio MCP-opdracht: ${tool}`);
  }
}
