// De tekening in het projectbestand: `tekening` en `title_block`, zoals ze daar staan. De module zet er een wijziging in,
// en het scherm bepaalt hiermee wat er gewijzigd is.
import { isObject } from "../ifcx/projectNodes";
import {
  buildDeliverable, tekeningStateFromIfcgis, tekeningStateToIfcgis, titleBlockFromIfcgis, titleBlockToIfcgis, type TekeningFullState,
} from "../store/tekeningState";

type Json = Record<string, unknown>;

export const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => same(a[key], b[key]));
};

/**
 * Het bewaarde object met alleen wat de gebruiker wijzigde. `read` is wat de app van het bewaarde maakte, `now` wat ze nu
 * heeft: is een veld daarin gelijk, dan blijft het zoals het in het bestand stond. Onbekende velden blijven zo staan.
 */
export function onto(saved: Json, read: Json, now: Json): Json {
  const out: Json = { ...saved };
  for (const key of new Set([...Object.keys(read), ...Object.keys(now)])) {
    if (same(read[key], now[key])) continue;
    const [was, before, after] = [saved[key], read[key], now[key]];
    if (after === undefined) delete out[key];
    else if (isObject(was) && (before === undefined || isObject(before)) && isObject(after)) out[key] = onto(was, before ?? {}, after);
    else if (Array.isArray(was) && Array.isArray(before) && Array.isArray(after) && was.length && [...was, ...before, ...after].every((item) => isObject(item) && item.id !== undefined)) {
      out[key] = after.map((item: Json) => {
        const original = before.find((other: Json) => other.id === item.id);
        const latest = was.find((other: Json) => other.id === item.id);
        return original && latest ? onto(latest, original, item) : item;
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

/** De tekening van het scherm, gezet over die in het bestand. */
export function mergedDrawing(rest: Json, tek: TekeningFullState): { tekening: Json; title_block: Json } {
  const [read, readBlock] = [tekeningStateFromIfcgis(rest.tekening), titleBlockFromIfcgis(rest.title_block)];
  const before = read ? tekeningStateToIfcgis(read) as Json : {};
  return {
    tekening: onto(isObject(rest.tekening) ? rest.tekening : {}, before, steady(tekeningStateToIfcgis(tek) as Json, before)),
    title_block: onto(readBlock ? rest.title_block as Json : {}, readBlock ? titleBlockToIfcgis(readBlock) as Json : {}, titleBlockToIfcgis(tek.titleBlock) as Json),
  };
}

/** De velden die anders zijn, voor `drawing.update`; een veld dat weg is, is `null`. Niets als er niets anders is. */
export function changed(was: unknown, now: Json): Json | undefined {
  const before = isObject(was) ? was : {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((key) => !same(before[key], now[key]));
  return keys.length ? Object.fromEntries(keys.map((key) => [key, now[key] ?? null])) : undefined;
}

const patched = (was: unknown, changes: Json) =>
  Object.fromEntries(Object.entries({ ...(isObject(was) ? was : {}), ...changes }).filter(([, value]) => value !== null && value !== undefined));

/** De rest van het project met de gewijzigde tekening. */
export function withDrawing(rest: Json, drawing: Json | undefined, titleBlock: Json | undefined, project: { title: string; project_number: string }): Json {
  const next: Json = { ...rest };
  if (drawing) next.tekening = patched(rest.tekening, drawing);
  if (titleBlock) next.title_block = patched(rest.title_block, titleBlock);
  const tek = next.tekening === undefined ? null : tekeningStateFromIfcgis(next.tekening);
  if (next.tekening !== undefined && !tek) throw new Error("Dit is geen tekening. drawing.get geeft hoe hij eruitziet.");
  // Een momentopname van de tekening in oudere bestanden; de tekening zelf staat er volledig in.
  if (tek && rest.deliverable !== undefined && !same(rest.tekening, next.tekening)) {
    const layers = (rest.deliverable as Json | null)?.active_layer_ids;
    next.deliverable = buildDeliverable({
      projectName: project.title, projectNumber: project.project_number, activeLayerIds: Array.isArray(layers) ? layers : [],
      tek: { ...tek, titleBlock: titleBlockFromIfcgis(next.title_block) ?? tek.titleBlock },
    });
  }
  return next;
}
