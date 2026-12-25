/**
 * Module-level cache van de volledige Sonderingstekening-state.
 *
 * Waarom geen Zustand:
 *   De tekening-state leeft van origine lokaal in SonderingstekeningView
 *   (complexe Leaflet-handlers, refs, drag-states). Een full-blown store
 *   zou die view forceren tot dubbele state-sync. We hebben alleen een
 *   buiten-de-view leesbare snapshot nodig op SAVE-tijd (Backstage →
 *   `save_project_ifcgis_full`) en een queue voor OPEN-tijd (laden van
 *   .ifcgis-bestand zet pending-restore, view consumeert op mount).
 *
 * Layout:
 *   - latest()    → de meest recente snapshot, gepubliceerd door
 *                   SonderingstekeningView via setLatest(...). Wordt
 *                   gebruikt door saveProject om de tekening-sectie van
 *                   het .ifcgis bestand te bouwen.
 *   - setLatest() → schrijf de huidige tekening-state vanuit de view.
 *   - setPendingRestore() → openProjectIfcgis zet hier de geladen
 *                   tekening-layout zodat de view die later kan
 *                   herstellen.
 *   - consumePendingRestore() → leest + wist; bedoeld voor de mount-
 *                   useEffect van SonderingstekeningView.
 *
 * Coordinate-system: lat/lon in WGS84 (EPSG:4326), zoals Leaflet
 * intern werkt. De conversie naar RD (EPSG:28992) doet de Rust-side
 * niet — `crs.epsg=28992` in het ifcgis bestand documenteert alleen
 * dat de ruwe CPT/Bore-data RD is; de tekening-coördinaten staan
 * expliciet in lat/lon.
 */

import { stableUuid } from "../ifcx/projectIfcx";
import { resolveSoort, soortHasFriction, type SonderingSoort } from "../components/panels/tekening/sonderingSoort";

export interface TekeningMarker {
  id: string;
  kind: "sondering" | "bore";
  lat: number;
  lon: number;
  /** Kind of test; absent for boreholes and in drawings saved before it existed. */
  soort?: SonderingSoort;
  /** Kept in step with `soort` so older versions still read the drawing. */
  kleefmeting?: boolean;
}

export interface TekeningRaster {
  id: string;
  centerLat: number;
  centerLon: number;
  rows: number;
  cols: number;
  spacingX: number;
  spacingY: number;
  rotation: number;
  /** Verberg dit raster in de PDF- en DWG-export (blijft wél op scherm). */
  hideInExport?: boolean;
  /** Kind of test for every cell of the grid. */
  soort?: SonderingSoort;
  /** Kept in step with `soort` so older versions still read the drawing. */
  kleefmeting?: boolean;
  /** Nummering-prefix voor de cellen (bv. "S" → S1, S2, …). Leeg =
   *  default "R01-S01"-notatie. */
  labelPrefix?: string;
  /** Startnummer voor de celnummering (default 1). */
  labelStart?: number;
  /** Maximaal toegestane h-o-h-afstand (m) bij hoek-slepen. */
  maxSpacing?: number;
}

export interface TekeningLine {
  id: string;
  kind: "line" | "dimension";
  lat1: number;
  lon1: number;
  lat2: number;
  lon2: number;
  /** Eigen kleur; zonder geldt de kleur van het soort lijn. */
  color?: string;
}

export interface TekeningCoordTag {
  id: string;
  lat: number;
  lon: number;
  label?: string;
}

/** Getekend vlak (polygon) met vul- en randkleur. */
export interface TekeningVlak {
  id: string;
  points: { lat: number; lon: number }[];
  fillColor: string;
  strokeColor: string;
}

/** Vrije tekst-opmerking op het papier. */
export interface TekeningNote {
  id: string;
  lat: number;
  lon: number;
  text: string;
}

export interface TekeningOverlay {
  id: string;
  name: string;
  kind: "image" | "svg" | "pdf" | "dwg";
  src?: string;
  widthMeters: number;
  centerLat?: number;
  centerLon?: number;
  /** Draaiing in graden, met de klok mee. */
  rotation?: number;
}

export interface TekeningTitleBlock {
  project: string;
  projectNumber: string;
  address: string;
  drawingNumber: string;
  scale: string;
  date: string;
  drawnBy: string;
  checkedBy: string;
  version: string;
}

export interface TekeningCenter {
  lat: number;
  lon: number;
  zoom: number;
}

export interface TekeningFullState {
  paperSize: "A2" | "A3";
  scale: number;
  center: TekeningCenter;
  markers: TekeningMarker[];
  rasters: TekeningRaster[];
  lines: TekeningLine[];
  coordTags: TekeningCoordTag[];
  /** Getekende vlakken (optioneel — oudere snapshots hebben dit niet). */
  vlakken?: TekeningVlak[];
  /** Tekst-opmerkingen (optioneel). */
  notes?: TekeningNote[];
  overlay: TekeningOverlay | null;
  /** Eigen logo in het titelblok, als data-URL. */
  logo?: string;
  titleBlock: TekeningTitleBlock;
}

let latest: TekeningFullState | null = null;
const latestByDocument = new Map<string, TekeningFullState>();
/** Per document; zonder document voor de eerste die erom vraagt. */
const pendingRestore = new Map<string | undefined, TekeningFullState>();
const listeners = new Set<() => void>();

/** Hoor elke wijziging van een tekening; geeft de functie die daarmee stopt. */
export function onLatestTekening(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function setLatestTekening(state: TekeningFullState, documentId?: string | null): void {
  latest = state;
  if (documentId) latestByDocument.set(documentId, state);
  listeners.forEach((listener) => listener());
}

export function getLatestTekening(documentId?: string): TekeningFullState | null {
  if (documentId) return latestByDocument.get(documentId) ?? null;
  return latest;
}

/** Een project is (opnieuw) geopend: de tekening van het scherm hoort niet meer bij het bestand. */
export function forgetTekening(documentId: string): void {
  latestByDocument.delete(documentId);
  pendingRestore.delete(documentId);
}

export function setPendingTekeningRestore(state: TekeningFullState | null, documentId?: string): void {
  if (state) pendingRestore.set(documentId, state);
  else pendingRestore.delete(documentId);
}

/**
 * Read + clear the pending-restore payload. Use this in the
 * SonderingstekeningView mount-effect so a freshly opened project
 * restores its tekening, and a subsequent re-mount doesn't re-apply
 * stale data.
 */
export function consumePendingTekeningRestore(documentId?: string): TekeningFullState | null {
  // The drawing of another project stays waiting for that project.
  const from = pendingRestore.has(documentId) ? documentId : undefined;
  const r = pendingRestore.get(from) ?? null;
  pendingRestore.delete(from);
  return r;
}

/**
 * Convert the frontend TekeningFullState into the snake_case JSON
 * shape expected by Rust's `ifcgis::TekeningLayout`. Use during save.
 */
export function tekeningStateToIfcgis(s: TekeningFullState): unknown {
  return {
    paper_size: s.paperSize,
    scale: s.scale,
    center: { lat: s.center.lat, lon: s.center.lon, zoom: s.center.zoom },
    markers: s.markers.map((m) => ({
      id: m.id,
      kind: m.kind,
      lat: m.lat,
      lon: m.lon,
      ...(m.kind !== "bore" && m.soort ? { soort: m.soort } : {}),
      ...((m.soort ? soortHasFriction(m.soort) : m.kleefmeting) ? { kleefmeting: true } : {}),
    })),
    rasters: s.rasters.map((r) => ({
      id: r.id,
      center_lat: r.centerLat,
      center_lon: r.centerLon,
      rows: r.rows,
      cols: r.cols,
      spacing_x: r.spacingX,
      spacing_y: r.spacingY,
      rotation: r.rotation,
      ...(r.hideInExport ? { hide_in_export: true } : {}),
      ...(r.soort ? { soort: r.soort } : {}),
      ...((r.soort ? soortHasFriction(r.soort) : r.kleefmeting) ? { kleefmeting: true } : {}),
      ...(r.labelPrefix ? { label_prefix: r.labelPrefix } : {}),
      ...(r.labelStart != null ? { label_start: r.labelStart } : {}),
      ...(r.maxSpacing != null ? { max_spacing: r.maxSpacing } : {}),
    })),
    lines: s.lines.map((l) => ({
      id: l.id,
      kind: l.kind,
      lat1: l.lat1,
      lon1: l.lon1,
      lat2: l.lat2,
      lon2: l.lon2,
      ...(l.color ? { color: l.color } : {}),
    })),
    coord_tags: s.coordTags.map((c) => ({
      id: c.id,
      lat: c.lat,
      lon: c.lon,
      ...(c.label ? { label: c.label } : {}),
    })),
    vlakken: (s.vlakken ?? []).map((v) => ({
      id: v.id,
      points: v.points.map((p) => ({ lat: p.lat, lon: p.lon })),
      fill_color: v.fillColor,
      stroke_color: v.strokeColor,
    })),
    notes: (s.notes ?? []).map((n) => ({ id: n.id, lat: n.lat, lon: n.lon, text: n.text })),
    overlay: s.overlay
      ? {
          id: s.overlay.id,
          name: s.overlay.name,
          kind: s.overlay.kind,
          ...(s.overlay.src ? { src: s.overlay.src } : {}),
          width_meters: s.overlay.widthMeters,
          ...(s.overlay.centerLat !== undefined
            ? { center_lat: s.overlay.centerLat }
            : {}),
          ...(s.overlay.centerLon !== undefined
            ? { center_lon: s.overlay.centerLon }
            : {}),
          ...(s.overlay.rotation ? { rotation: s.overlay.rotation } : {}),
        }
      : null,
    ...(s.logo ? { logo: s.logo } : {}),
  };
}

/**
 * Map a snake_case ifcgis tekening payload back into the frontend's
 * camelCase shape. Use during open (after invoke returns the JSON).
 */
export function tekeningStateFromIfcgis(j: unknown): TekeningFullState | null {
  if (!j || typeof j !== "object") return null;
  const t = j as Record<string, unknown>;
  const center = t.center as { lat: number; lon: number; zoom: number } | undefined;
  if (!center) return null;
  const markers = (Array.isArray(t.markers) ? t.markers : []).map(
    (m: Record<string, unknown>) => ({
      id: String(m.id),
      kind: (m.kind === "bore" ? "bore" : "sondering") as "sondering" | "bore",
      lat: Number(m.lat),
      lon: Number(m.lon),
      soort: m.kind === "bore" ? undefined : resolveSoort(m.soort, Boolean(m.kleefmeting)),
      kleefmeting: Boolean(m.kleefmeting),
    }),
  );
  const rasters = (Array.isArray(t.rasters) ? t.rasters : []).map(
    (r: Record<string, unknown>) => ({
      id: String(r.id),
      centerLat: Number(r.center_lat),
      centerLon: Number(r.center_lon),
      rows: Number(r.rows),
      cols: Number(r.cols),
      spacingX: Number(r.spacing_x),
      spacingY: Number(r.spacing_y),
      rotation: Number(r.rotation),
      hideInExport: Boolean(r.hide_in_export),
      soort: resolveSoort(r.soort, Boolean(r.kleefmeting)),
      kleefmeting: Boolean(r.kleefmeting),
      labelPrefix: typeof r.label_prefix === "string" ? r.label_prefix : undefined,
      labelStart: Number.isFinite(Number(r.label_start))
        ? Number(r.label_start)
        : undefined,
      maxSpacing: Number.isFinite(Number(r.max_spacing))
        ? Number(r.max_spacing)
        : undefined,
    }),
  );
  const lines = (Array.isArray(t.lines) ? t.lines : []).map(
    (l: Record<string, unknown>) => ({
      id: String(l.id),
      kind: (l.kind === "dimension" ? "dimension" : "line") as
        | "line"
        | "dimension",
      lat1: Number(l.lat1),
      lon1: Number(l.lon1),
      lat2: Number(l.lat2),
      lon2: Number(l.lon2),
      color: typeof l.color === "string" ? l.color : undefined,
    }),
  );
  const coordTags = (Array.isArray(t.coord_tags) ? t.coord_tags : []).map(
    (c: Record<string, unknown>) => ({
      id: String(c.id),
      lat: Number(c.lat),
      lon: Number(c.lon),
      label: typeof c.label === "string" ? c.label : undefined,
    }),
  );
  const vlakken = (Array.isArray(t.vlakken) ? t.vlakken : []).map((v: Record<string, unknown>) => ({
    id: String(v.id),
    points: (Array.isArray(v.points) ? v.points : []).map((p: Record<string, unknown>) => ({ lat: Number(p.lat), lon: Number(p.lon) })),
    fillColor: String(v.fill_color ?? ""),
    strokeColor: String(v.stroke_color ?? ""),
  }));
  const notes = (Array.isArray(t.notes) ? t.notes : []).map((n: Record<string, unknown>) => ({
    id: String(n.id), lat: Number(n.lat), lon: Number(n.lon), text: String(n.text ?? ""),
  }));
  const overlayObj = t.overlay as Record<string, unknown> | null | undefined;
  const overlay = overlayObj
    ? {
        id: String(overlayObj.id),
        name: String(overlayObj.name),
        kind: (["image", "svg", "pdf", "dwg"].includes(String(overlayObj.kind))
          ? overlayObj.kind
          : "image") as "image" | "svg" | "pdf" | "dwg",
        src: typeof overlayObj.src === "string" ? overlayObj.src : undefined,
        widthMeters: Number(overlayObj.width_meters ?? 100),
        centerLat:
          typeof overlayObj.center_lat === "number"
            ? overlayObj.center_lat
            : undefined,
        centerLon:
          typeof overlayObj.center_lon === "number"
            ? overlayObj.center_lon
            : undefined,
        rotation: Number(overlayObj.rotation) || undefined,
      }
    : null;
  return {
    paperSize: (t.paper_size === "A3" ? "A3" : "A2") as "A2" | "A3",
    scale: Number(t.scale) || 1000,
    center: {
      lat: Number(center.lat),
      lon: Number(center.lon),
      zoom: Number(center.zoom),
    },
    markers,
    rasters,
    lines,
    coordTags,
    vlakken,
    notes,
    overlay,
    logo: typeof t.logo === "string" ? t.logo : undefined,
    titleBlock: {
      project: "",
      projectNumber: "",
      address: "",
      drawingNumber: "",
      scale: "",
      date: "",
      drawnBy: "",
      checkedBy: "",
      version: "",
    },
  };
}

/**
 * Convert a frontend TitleBlock to the snake_case shape expected by
 * Rust's `ifcgis::TitleBlock`. Used during save.
 */
export function titleBlockToIfcgis(tb: TekeningTitleBlock): unknown {
  return {
    project: tb.project,
    project_number: tb.projectNumber,
    address: tb.address,
    drawing_number: tb.drawingNumber,
    scale: tb.scale,
    date: tb.date,
    drawn_by: tb.drawnBy,
    checked_by: tb.checkedBy,
    version: tb.version,
  };
}

/** Inverse of `titleBlockToIfcgis`. */
export function titleBlockFromIfcgis(j: unknown): TekeningTitleBlock | null {
  if (!j || typeof j !== "object") return null;
  const t = j as Record<string, unknown>;
  return {
    project: String(t.project ?? ""),
    projectNumber: String(t.project_number ?? ""),
    address: String(t.address ?? ""),
    drawingNumber: String(t.drawing_number ?? ""),
    scale: String(t.scale ?? ""),
    date: String(t.date ?? ""),
    drawnBy: String(t.drawn_by ?? ""),
    checkedBy: String(t.checked_by ?? ""),
    version: String(t.version ?? ""),
  };
}

// ── GIS-laag runtime-state (mirror van MapView) ────────────────
// MapView publiceert per laag-toggle een snapshot { id → {enabled,
// opacity} } naar deze singleton. Backstage's save-flow leest het
// bij build-tijd van het ifcgis payload, zodat de live aan/uit
// status netjes wordt meegeschreven.

const liveLayerState = new Map<string, { enabled: boolean; opacity: number }>();
export function setLayerLive(id: string, enabled: boolean, opacity: number): void {
  liveLayerState.set(id, { enabled, opacity });
}
export function getAllLayerLive(): Map<string, { enabled: boolean; opacity: number }> {
  return new Map(liveLayerState);
}
export function getEnabledLayerIds(): string[] {
  const ids: string[] = [];
  for (const [id, s] of liveLayerState) if (s.enabled) ids.push(id);
  return ids;
}

// ── Deliverable builder ─────────────────────────────────────────
// Genereert een IFC4x3-stijl Deliverable uit de actuele tekening-
// state + project-meta. Dit is de "2D IFC" representatie die de
// gebruiker vroeg: een snapshot in IfcDrawingSheet-vorm met flat
// annotations-lijst (sondering, boring, raster, lijn, maatlijn,
// coord-tag, overlay). Wordt op save-tijd geserialiseerd naast
// het muteerbare `tekening`-veld.

export interface DeliverableInput {
  projectName: string;
  projectNumber: string;
  tek: TekeningFullState;
  activeLayerIds: string[];
}

/** GUID van 22 tekens. Hetzelfde object houdt dezelfde, zodat opslaan zonder wijziging niets wijzigt. */
const makeGuid = (kind: string, id: string) => stableUuid(`deliverable:${kind}:${id}`).replace(/-/g, "").slice(0, 22);

export function buildDeliverable(input: DeliverableInput): unknown {
  const { projectName, projectNumber, tek, activeLayerIds } = input;
  const annotations: unknown[] = [];
  // Markers — sonderingen en boringen
  for (const m of tek.markers) {
    annotations.push({
      ifc_class:
        m.kind === "bore"
          ? "IfcAnnotation/Boring"
          : "IfcAnnotation/Sondering",
      guid: makeGuid("marker", m.id),
      name: m.id,
      geometry: [[m.lat, m.lon]],
      properties: {
        kind: m.kind,
        kleefmeting: !!m.kleefmeting,
      },
    });
  }
  // Rasters
  for (const r of tek.rasters) {
    annotations.push({
      ifc_class: "IfcAnnotation/Raster",
      guid: makeGuid("raster", r.id),
      name: r.id,
      geometry: [[r.centerLat, r.centerLon]],
      properties: {
        rows: r.rows,
        cols: r.cols,
        spacing_x: r.spacingX,
        spacing_y: r.spacingY,
        rotation: r.rotation,
      },
    });
  }
  // Lijnen + maatlijnen
  for (const l of tek.lines) {
    annotations.push({
      ifc_class:
        l.kind === "dimension"
          ? "IfcAnnotation/Dimension"
          : "IfcAnnotation/Line",
      guid: makeGuid("line", l.id),
      name: l.id,
      geometry: [
        [l.lat1, l.lon1],
        [l.lat2, l.lon2],
      ],
      properties: { kind: l.kind },
    });
  }
  // Coord-tags
  for (const c of tek.coordTags) {
    annotations.push({
      ifc_class: "IfcAnnotation/CoordTag",
      guid: makeGuid("coordTag", c.id),
      name: c.id,
      geometry: [[c.lat, c.lon]],
      properties: { label: c.label ?? null },
    });
  }
  // Overlay
  if (tek.overlay && tek.overlay.centerLat != null && tek.overlay.centerLon != null) {
    annotations.push({
      ifc_class: "IfcGeographicElement/Overlay",
      guid: makeGuid("overlay", tek.overlay.id),
      name: tek.overlay.name,
      geometry: [[tek.overlay.centerLat, tek.overlay.centerLon]],
      properties: {
        kind: tek.overlay.kind,
        width_meters: tek.overlay.widthMeters,
        src: tek.overlay.src ?? null,
      },
    });
  }
  return {
    ifc_class: "IfcDrawingSheet",
    guid: makeGuid("sheet", projectName),
    name: `${projectName || "Situatietekening"} — Situatietekening`,
    paper_size: tek.paperSize,
    orientation: "landscape",
    scale: tek.scale,
    crs_epsg: 28992,
    view_center: { lat: tek.center.lat, lon: tek.center.lon, zoom: tek.center.zoom },
    annotations,
    title_block: {
      project: tek.titleBlock.project || projectName,
      project_number: tek.titleBlock.projectNumber || projectNumber,
      address: tek.titleBlock.address,
      drawing_number: tek.titleBlock.drawingNumber,
      scale: tek.titleBlock.scale,
      date: tek.titleBlock.date,
      drawn_by: tek.titleBlock.drawnBy,
      checked_by: tek.titleBlock.checkedBy,
      version: tek.titleBlock.version,
    },
    active_layer_ids: activeLayerIds,
  };
}
