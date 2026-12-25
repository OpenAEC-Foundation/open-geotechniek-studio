// Een ronde schacht onder je voeten, gezien door de camera: de wand toont de lagen op hun diepte.
// Rond, en het oog op de as: de kompasrichting doet er dan niet toe, alleen hoe het toestel gekanteld is.
import type { GroundLayer } from "./column";

type Vec = [number, number, number];
/** Wat het scherm ziet: rechts, boven en de kijkrichting, in de wereld (x oost, y noord, z omhoog). */
export interface View { right: Vec; up: Vec; forward: Vec }

const RAD = Math.PI / 180;
/** Ooghoogte boven maaiveld [m]. */
export const EYE = 1.5;
const NEAR = 0.2, SIDES = 48;

/**
 * De stand van het toestel volgens `deviceorientation` (beta: voorover, gamma: opzij; graden), en hoe het scherm gedraaid is.
 * Rechtop voor je (beta 90) kijkt de camera naar de horizon, plat met het scherm omhoog (beta 0) recht omlaag.
 */
export function viewOf(beta: number, gamma: number, screenAngle = 0): View {
  const sb = Math.sin(beta * RAD), cb = Math.cos(beta * RAD), sg = Math.sin(gamma * RAD), cg = Math.cos(gamma * RAD);
  const x: Vec = [cg, sb * sg, -cb * sg], y: Vec = [0, cb, sb], a = -screenAngle * RAD, c = Math.cos(a), s = Math.sin(a);
  return {
    right: [x[0] * c + y[0] * s, x[1] * c + y[1] * s, x[2] * c + y[2] * s],
    up: [y[0] * c - x[0] * s, y[1] * c - x[1] * s, y[2] * c - x[2] * s],
    forward: [-sg, sb * cg, -cb * cg],
  };
}

/** De straal groeit mee met de diepte, anders is van diepe lagen niets te zien. */
export const shaftRadius = (depth: number) => Math.max(1.5, depth / 5);

export interface Frame { width: number; height: number; /** Verticale beeldhoek van de camera [graden]. */ fov?: number }
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Een punt op de wand (hoek rond de as, diepte onder maaiveld) op het scherm; null als het achter de camera ligt. */
export function project(view: View, frame: Frame, radius: number, angle: number, below: number): [number, number] | null {
  const v: Vec = [radius * Math.cos(angle), radius * Math.sin(angle), -EYE - below], z = dot(v, view.forward);
  if (z < NEAR) return null;
  const f = frame.height / 2 / Math.tan(((frame.fov ?? 60) * RAD) / 2);
  return [frame.width / 2 + (f * dot(v, view.right)) / z, frame.height / 2 - (f * dot(v, view.up)) / z];
}

export interface Patch { code: number; points: [number, number][] }
export interface Label { code: number; /** Onder maaiveld [m]. */ from: number; to: number; x: number; y: number; /** Hoogte op het scherm [px]. */ size: number }
export interface ShaftPicture { patches: Patch[]; rim: [number, number][]; floor: [number, number][]; /** De grenzen tussen lagen, als lijnen rond de wand. */ edges: [number, number][][]; labels: Label[] }

/** De stukken van een ring die voor de camera liggen. */
function pieces(points: ([number, number] | null)[]): [number, number][][] {
  const lines: [number, number][][] = [[]];
  for (const point of points) point ? lines[lines.length - 1].push(point) : lines.push([]);
  return lines.filter((line) => line.length > 1);
}

/** De schacht als vlakken voor het scherm: van diep naar ondiep, zodat tekenen in deze volgorde klopt. */
export function shaftPicture(layers: GroundLayer[], surface: number, depth: number, view: View, frame: Frame): ShaftPicture {
  const radius = shaftRadius(depth), step = (2 * Math.PI) / SIDES;
  const ring = (below: number) => Array.from({ length: SIDES + 1 }, (_, i) => project(view, frame, radius, i * step, below));
  const patches: Patch[] = [], labels: Label[] = [], edges: [number, number][][] = [];
  // De wand recht voor de camera: daar staan de namen.
  const ahead = Math.atan2(view.forward[1], view.forward[0]);
  for (const layer of [...layers].reverse()) {
    const from = surface - layer.top, to = surface - layer.bottom;
    // In banden van hooguit een halve meter: een band die deels achter de camera ligt, valt dan klein weg.
    const bands = Math.max(1, Math.ceil((to - from) / 0.5));
    for (let b = bands - 1; b >= 0; b--) {
      const upper = ring(from + ((to - from) * b) / bands), lower = ring(from + ((to - from) * (b + 1)) / bands);
      for (let i = 0; i < SIDES; i++) {
        const corners = [upper[i], upper[i + 1], lower[i + 1], lower[i]];
        if (corners.every(Boolean)) patches.push({ code: layer.code, points: corners as [number, number][] });
      }
    }
    if (from > 0) edges.push(...pieces(ring(from)));
    const top = project(view, frame, radius, ahead, from), bottom = project(view, frame, radius, ahead, to);
    if (top && bottom) labels.push({ code: layer.code, from, to, x: (top[0] + bottom[0]) / 2, y: (top[1] + bottom[1]) / 2, size: Math.hypot(top[0] - bottom[0], top[1] - bottom[1]) });
  }
  const whole = (points: ([number, number] | null)[]) => (points.every(Boolean) ? (points as [number, number][]) : []);
  return { patches, rim: whole(ring(0)), floor: whole(ring(depth)), edges, labels: labels.reverse() };
}
