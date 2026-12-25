// De grondopbouw onder één punt, uit GeoTOP: aansluitende voxels van dezelfde lithoklasse als één laag.
import { fetchGeotop, type GeoTopBlock } from "../components/soil3d/subsurface/geotop";
import { rdToWgs84 } from "../utils/coordinates";

export interface GroundLayer { code: number; /** m NAP */ top: number; bottom: number }
export interface GroundColumn { x: number; y: number; /** Bovenkant van het model [m NAP]. */ surface: number; layers: GroundLayer[]; cell: number; dz: number }

/** Omgekeerde van `rdToWgs84`, zodat de positie op dezelfde plek valt als op de kaart. Buiten Nederland: null. */
export function wgs84ToRd(lat: number, lon: number): { x: number; y: number } | null {
  if (!(lat > 50.6 && lat < 53.8 && lon > 3.1 && lon < 7.4)) return null;
  let x = 155_000, y = 463_000;
  for (let i = 0; i < 8; i++) {
    const p = rdToWgs84(x, y);
    y += (lat - p.lat) * 111_250;
    x += (lon - p.lon) * 111_320 * Math.cos((lat * Math.PI) / 180);
  }
  return { x, y };
}

export function groundColumn(block: GeoTopBlock, x: number, y: number): GroundColumn | null {
  const nearest = (values: number[], v: number) => values.reduce((best, c, i) => (Math.abs(c - v) < Math.abs(values[best] - v) ? i : best), 0);
  const { zs, dz, ys, xs, lithok } = block, start = (nearest(xs, x) * ys.length + nearest(ys, y)) * zs.length;
  const layers: GroundLayer[] = [];
  for (let k = zs.length - 1; k >= 0; k--) {
    const code = lithok[start + k];
    if (code === null) continue;
    const top = zs[k] + dz / 2, bottom = zs[k] - dz / 2, last = layers[layers.length - 1];
    if (last && last.code === code && Math.abs(last.bottom - top) < 1e-6) last.bottom = bottom;
    else layers.push({ code, top, bottom });
  }
  return layers.length ? { x, y, surface: layers[0].top, layers, cell: block.cell, dz } : null;
}

/** De lagen tot `depth` onder maaiveld. */
export function toDepth(column: GroundColumn, depth: number): GroundLayer[] {
  const limit = column.surface - depth;
  return column.layers.filter((l) => l.top > limit).map((l) => ({ ...l, bottom: Math.max(l.bottom, limit) }));
}

/** Valt de meetfout van de positie buiten de cel van het model, dan kan de kolom van een buurcel zijn. */
export function crossesCell(column: GroundColumn, accuracy: number): boolean {
  const edge = (v: number, centre: number) => column.cell / 2 - Math.abs(((v - centre + column.cell / 2) % column.cell + column.cell) % column.cell - column.cell / 2);
  // Middens van de cellen: x = 13 600 + 100·i, y = 338 500 + 100·j (zie geotop.ts), dus op hele honderdtallen.
  return Math.min(edge(column.x, 0), edge(column.y, 0)) < accuracy;
}

export async function fetchGroundColumn(x: number, y: number, signal?: AbortSignal): Promise<GroundColumn | null> {
  return groundColumn(await fetchGeotop({ xmin: x, xmax: x, ymin: y, ymax: y }, -50, 106, signal), x, y);
}
