// BRO (Basisregistratie Ondergrond): zoeken in een gebied en objecten ophalen, met de client en de
// parsers van de webversie van de app (utils/broApiClient.ts, utils/broSearch.ts, types/*). Netwerk:
// publiek.broservices.nl. In Node leest de XML-lezer van dom-node.ts de antwoorden.
import { fetchBroBoreXml, fetchBroBores, fetchBroCptXml, fetchBroCpts, fetchBroGmwXml, type BroFeature } from "../../../apps/desktop/src/utils/broApiClient";
import { createBroSearch, type SearchBBox } from "../../../apps/desktop/src/utils/broSearch";
import { parseBroCptXmlMany } from "../../../apps/desktop/src/types/broCptParser";
import { parseBhrgtXml } from "../../../apps/desktop/src/types/bore";
import { parseGmwXml } from "../../../apps/desktop/src/types/gwp";
import { rdToWgs84 } from "../../../apps/desktop/src/utils/coordinates";

export type BroKind = "cpt" | "bore" | "gwp";
export type { BroFeature };

/** Zoekgebied in WGS84, of in RD (`{x_min, y_min, x_max, y_max}` in m). */
export type BroArea = SearchBBox | { x_min: number; y_min: number; x_max: number; y_max: number };

function toBox(area: BroArea): SearchBBox {
  if ("x_min" in area) {
    const a = rdToWgs84(area.x_min, area.y_min), b = rdToWgs84(area.x_max, area.y_max);
    return { min_lat: Math.min(a.lat, b.lat), min_lon: Math.min(a.lon, b.lon), max_lat: Math.max(a.lat, b.lat), max_lon: Math.max(a.lon, b.lon) };
  }
  return area;
}

const cptSearch = createBroSearch<BroFeature>(fetchBroCpts);
const boreSearch = createBroSearch<BroFeature>(fetchBroBores);

/** Sonderingen (cpt) of boringen (bore) in een gebied, zoals de kaart van de app ze toont (gebied opgedeeld bij meer dan 2000 objecten). */
export async function broSearch(area: BroArea, kind: "cpt" | "bore" = "cpt"): Promise<BroFeature[]> {
  return (kind === "bore" ? boreSearch : cptSearch).search(toBox(area));
}

/** Haalt een BRO-object op en leest het zoals de app ("Open in viewer"): sondering(en), boring of grondwaterput. */
export async function broFetch(broId: string, kind?: BroKind, options: { raw?: boolean } = {}) {
  if (typeof broId !== "string" || !/^[A-Z]{3}\d{12}$/.test(broId)) throw new Error(`Not a BRO id: "${broId}" (expected e.g. CPT000000012345)`);
  const k: BroKind = kind ?? (broId.startsWith("BHR") ? "bore" : broId.startsWith("GMW") ? "gwp" : "cpt");
  if (k === "cpt") {
    const xml = await fetchBroCptXml(broId);
    return { kind: k, broId, cpts: parseBroCptXmlMany(xml, `${broId}.xml`), ...(options.raw ? { xml } : {}) };
  }
  if (k === "bore") {
    const xml = await fetchBroBoreXml(broId);
    return { kind: k, broId, bore: parseBhrgtXml(xml, `${broId}.xml`), ...(options.raw ? { xml } : {}) };
  }
  const xml = await fetchBroGmwXml(broId);
  const gwp = parseGmwXml(xml);
  if (!gwp) throw new Error(`BRO ${broId}: no GMW dispatch`);
  return { kind: k, broId, gwp, ...(options.raw ? { xml } : {}) };
}
