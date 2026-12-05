// Meetdata als CSV en sonderingslocaties als GeoJSON, uit de sonderingen zoals de app ze toont
// (met bewerkingen). Gedeeld door Bestand > Exporteren en de headless kern. Zelfde kolommen en
// velden als de oudere Rust-export (commands/export.rs), die de legacy `--serve`-API nog gebruikt.
import type { Cpt } from "../types/cpt";
import { rdToWgs84 } from "./coordinates";

const cell = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "" : String(v));

/** depth,depth_nap,qc,fs,rf,u2,inclination; een ontbrekende waarde is een lege cel. */
export function cptCsv(cpt: Cpt): string {
  const rows = ["depth,depth_nap,qc,fs,rf,u2,inclination"];
  for (const p of cpt.points) rows.push([p.depth, p.depth_nap, p.qc, p.fs, p.rf, p.u2, p.inclination].map(cell).join(","));
  return rows.join("\n") + "\n";
}

export interface CptFeatureCollection {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    properties: { id: string; z_nap: number | null; max_depth: number; date: string | null; source_file: string };
    geometry: { type: "Point"; coordinates: [number, number] };
  }>;
}

/** Locaties (WGS84) van de sonderingen met RD-coördinaten; sonderingen zonder positie vallen weg. */
export function cptsGeoJson(cpts: Cpt[]): CptFeatureCollection {
  const features: CptFeatureCollection["features"] = [];
  for (const cpt of cpts) {
    const pos = cpt.position;
    if (!pos || !Number.isFinite(pos.x_rd) || !Number.isFinite(pos.y_rd)) continue;
    const { lat, lon } = rdToWgs84(pos.x_rd, pos.y_rd);
    features.push({
      type: "Feature",
      properties: {
        id: cpt.id,
        z_nap: pos.z_nap ?? null,
        max_depth: cpt.points.reduce((m, p) => Math.max(m, p.depth), 0),
        date: cpt.metadata.date ?? null,
        source_file: cpt.metadata.source_file,
      },
      geometry: { type: "Point", coordinates: [lon, lat] },
    });
  }
  return { type: "FeatureCollection", features };
}
