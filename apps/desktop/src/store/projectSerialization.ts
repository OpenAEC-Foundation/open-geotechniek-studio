import {
  getLatestTekening,
  tekeningStateToIfcgis,
  titleBlockToIfcgis,
  buildDeliverable,
  getAllLayerLive,
  getEnabledLayerIds,
} from "./tekeningState";
import { catalogToIfcgisLayers } from "../utils/gisLayerCatalog";
import { useCalculationsStore } from "../calc/framework/store";
import { buildProjectPayload } from "./projectPayload";
import { subsurfaceForProject } from "../components/soil3d/subsurface/store";
import { useCptStore } from "./useCptStore";
import { IS_TAURI } from "../utils/platform";
import { invoke } from "@tauri-apps/api/core";
import i18next from "i18next";

export function activeProjectPayload(docId?: string) {
  const state = useCptStore.getState();
  const doc = state.documents.find(d => d.id === (docId ?? state.activeDocId));
  if (!doc || doc.kind !== "project") throw new Error(i18next.t("app:store.noProject", { defaultValue: "Geen project actief." }));
  const tek = getLatestTekening(doc.id);
  const calcs = useCalculationsStore.getState().byDoc.get(doc.id) ?? [];
  // Ondergrondmodel: pakketten, voxelmodel, peilbuizen en grondwaterstanden (alleen als er iets is).
  const subsurface = subsurfaceForProject(doc.id);
  return buildProjectPayload({
    meta: doc.meta,
    cpts: Array.from(doc.cpts.values()),
    bores: Array.from(doc.bores.values()),
    calculations: calcs,
    layout: doc.savedLayout,
    gis: {
      epsg: 28992, name: "Amersfoort / RD New",
      center: tek?.center ?? state.lastMapView,
      layers: catalogToIfcgisLayers(getAllLayerLive()),
    },
    ...(tek ? {
      drawing: {
        tekening: tekeningStateToIfcgis(tek),
        title_block: titleBlockToIfcgis(tek.titleBlock),
        deliverable: buildDeliverable({
          projectName: doc.meta.title, projectNumber: doc.meta.project_number,
          tek, activeLayerIds: getEnabledLayerIds(),
        }),
      },
    } : {}),
    ...(subsurface ? { subsurface } : {}),
  });
}

export async function serializeActiveProject(docId?: string): Promise<string> {
  const payload = activeProjectPayload(docId);
  return IS_TAURI ? invoke<string>("preview_project_ifcx", { payload }) : JSON.stringify(payload, null, 2);
}

export function projectNameFromFilename(filename: string): string {
  return (filename.split(/[\\/]/).pop() ?? filename).replace(/\.(ifcgeo|ifcgis|ifcx|json)$/i, "").trim() || "project";
}
