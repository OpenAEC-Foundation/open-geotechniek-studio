import {
  getLatestTekening,
  tekeningStateFromIfcgis,
  tekeningStateToIfcgis,
  titleBlockFromIfcgis,
  titleBlockToIfcgis,
  buildDeliverable,
  getEnabledLayerIds,
  getAllLayerLive,
} from "./tekeningState";
import { useCalculationsStore } from "../calc/framework/store";
import { projectAdvice } from "../calc/modules/pile-bearing-capacity/pile-advice";
import { toIfcxArray } from "../calc/framework/persistence";
import { subsurfaceForProject } from "../components/soil3d/subsurface/store";
import { isObject, nodesText, writeNodes, type NodePaths } from "../ifcx/projectNodes";
import { PROJECT_FILE } from "../ifcx/schema";
import { catalogToIfcgisLayers } from "../utils/gisLayerCatalog";
import type { Layout } from "../types/projectFile";
import type { ProjectMeta } from "../types/cpt";
import { useCptStore, type ProjectDocument } from "./useCptStore";
import i18next from "i18next";

type Json = Record<string, unknown>;

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => same(a[key], b[key]));
};

/**
 * Het bewaarde object met alleen wat de gebruiker wijzigde. `read` is wat de app van het bewaarde maakte, `now` wat ze nu
 * heeft: is een veld daarin gelijk, dan blijft het zoals het in het bestand stond. Onbekende velden blijven zo staan.
 */
function onto(saved: Json, read: Json, now: Json): Json {
  const out: Json = { ...saved };
  for (const key of new Set([...Object.keys(read), ...Object.keys(now)])) {
    if (same(read[key], now[key])) continue;
    const [was, before, after] = [saved[key], read[key], now[key]];
    if (after === undefined) delete out[key];
    else if (isObject(was) && isObject(before) && isObject(after)) out[key] = onto(was, before, after);
    else if (Array.isArray(was) && Array.isArray(before) && Array.isArray(after) && was.every((item) => isObject(item) && item.id !== undefined)) {
      out[key] = after.map((item: Json) => {
        const at = before.findIndex((other: Json) => other.id === item.id);
        return at < 0 ? item : onto(was[at] as Json, before[at] as Json, item);
      });
    } else out[key] = after;
  }
  return out;
}

/** De kaart schuift bij het tonen een fractie van een millimeter: dat is geen wijziging. */
function steady(now: Json, read: Json): Json {
  const a = now.center as Json | undefined, b = read.center as Json | undefined;
  const near = (key: string) => Math.abs(Number(a?.[key]) - Number(b?.[key])) < 1e-6;
  return near("lat") && near("lon") ? { ...now, center: b } : now;
}

/** Het hele project zoals het nu is. */
export function projectPayload(doc: ProjectDocument, meta: ProjectMeta = doc.meta) {
  const tek = getLatestTekening(doc.id);
  const saved: Json = doc.savedLayout ?? {};
  let drawing: Json = {};
  if (tek) {
    const [read, readBlock] = [tekeningStateFromIfcgis(saved.tekening), titleBlockFromIfcgis(saved.title_block)];
    const before = read ? tekeningStateToIfcgis(read) as Json : {};
    const tekening = onto(isObject(saved.tekening) ? saved.tekening : {}, before, steady(tekeningStateToIfcgis(tek) as Json, before));
    drawing = {
      tekening,
      title_block: onto(readBlock ? saved.title_block as Json : {}, readBlock ? titleBlockToIfcgis(readBlock) as Json : {}, titleBlockToIfcgis(tek.titleBlock) as Json),
      // Een momentopname van de tekening in oudere bestanden; de tekening zelf staat er volledig in.
      ...(saved.deliverable !== undefined && !same(tekening, saved.tekening) ? {
        deliverable: buildDeliverable({ projectName: meta.title, projectNumber: meta.project_number, tek, activeLayerIds: getEnabledLayerIds() }),
      } : {}),
    };
  }
  const subsurface = subsurfaceForProject(doc.id);
  if (subsurface && saved.subsurface !== undefined) {
    throw new Error(i18next.t("app:store.newerSubsurface", { defaultValue: "Dit bestand heeft ondergrondgegevens van een nieuwere versie. Werk de app bij om ze te wijzigen." }));
  }
  return {
    header: { schema: "ifcgis-0.4", originating_system: "Open Geotechniek Studio", timestamp: "" },
    crs: { epsg: 28992, name: "Amersfoort / RD New" },
    // De kaartlagen van een nieuw project; die uit een geopend bestand blijven zoals ze daar staan.
    ...(doc.savedLayout ? {} : { gis: {
      epsg: 28992, name: "Amersfoort / RD New", center: tek?.center ?? useCptStore.getState().lastMapView, layers: catalogToIfcgisLayers(getAllLayerLive()),
    } }),
    ...saved,
    project: { type: "OpenGeoProject", ...doc.unknownMeta, ...meta, date: meta.date.slice(0, 10) },
    cpts: Array.from(doc.cpts.values()),
    bores: Array.from(doc.bores.values()),
    ...drawing,
    calculations: [...toIfcxArray(useCalculationsStore.getState().byDoc.get(doc.id) ?? []), ...(doc.unreadCalculations ?? [])],
    // Ondergrondmodel: pakketten, voxelmodel, peilbuizen en grondwaterstanden (alleen als er iets is).
    ...(subsurface ? { subsurface } : {}),
  };
}

export function projectDocument(docId?: string): ProjectDocument {
  const state = useCptStore.getState();
  const doc = state.documents.find(d => d.id === (docId ?? state.activeDocId));
  if (!doc || doc.kind !== "project") throw new Error(i18next.t("app:store.noProject", { defaultValue: "Geen project actief." }));
  return doc;
}

export const activeProjectPayload = (docId?: string) => projectPayload(projectDocument(docId));

/** De tekst die de app van het project maakt, in de opbouw van zijn bestand. Dezelfde inhoud geeft dezelfde tekst. */
export function projectText(doc: ProjectDocument, layout: Layout, paths: NodePaths, meta: ProjectMeta = doc.meta): string {
  const payload = projectPayload(doc, meta);
  if (layout.kind === "nodes") {
    // Het berekende advies gaat mee voor tools als Pile Plan Studio; bij het openen rekent deze app het zelf weer uit.
    const advice = projectAdvice(useCalculationsStore.getState().byDoc.get(doc.id) ?? [], doc.cpts);
    return nodesText(writeNodes({ ...payload, advice }, paths));
  }
  if (layout.kind === "plain") return JSON.stringify(payload, null, 2);
  // Een ouder bestand met het hele project op één plek. openaec-file zet dit in het bestand zoals het was.
  const file = layout.kind === "header"
    ? { header: { metadata: { openGeoStudio: payload } }, imports: [], schemas: {}, data: [] }
    : { header: {}, imports: [], schemas: {}, data: [{ path: layout.path, attributes: {
        "bsi::ifc::prop::Name": meta.title || "Project",
        "openaec::project::metadata": Object.fromEntries([["name", meta.title], ["number", meta.project_number], ["client", meta.client], ["author", meta.author]].filter(([, v]) => v)),
        [PROJECT_FILE]: { content: payload },
      } }] };
  return JSON.stringify(file);
}

/** Het actieve project als tekst, voor het voorbeeldvenster. */
export async function serializeActiveProject(docId?: string): Promise<string> {
  const doc = projectDocument(docId);
  return projectText(doc, doc.file?.layout ?? { kind: "nodes" }, doc.file?.paths ?? new Map());
}

export function projectNameFromFilename(filename: string): string {
  return (filename.split(/[\\/]/).pop() ?? filename).replace(/\.(ifcgeo|ifcgis|ifcx|json)$/i, "").trim() || "project";
}
