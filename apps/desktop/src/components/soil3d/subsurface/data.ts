// De ondergrondgegevens van een project, zonder het scherm: de module leest en schrijft ze ook.
import type { Bbox, RegisGrid } from "./regis";
import type { GeoTopBlock } from "./geotop";
import type { Well } from "./groundwater";

export interface GroundwaterLevels {
  /** Freatische grondwaterstand [m NAP]; null = niet vastgelegd. */
  phreaticNap: number | null;
  /** Stijghoogte per watervoerend pakket [m NAP], index 0 = eerste pakket. */
  heads: (number | null)[];
  /** Herkomst, voor het rapport: handmatig of afgeleid uit metingen. */
  source: "handmatig" | "metingen" | null;
}

export interface SubsurfaceData {
  schema: "ogs.subsurface/1";
  area: Bbox | null;
  regis: RegisGrid | null;
  geotop: GeoTopBlock | null;
  wells: Well[] | null;
  groundwater: GroundwaterLevels;
  fetched: { regis?: string; geotop?: string; wells?: string };
}

export const emptySubsurface = (): SubsurfaceData => ({
  schema: "ogs.subsurface/1", area: null, regis: null, geotop: null, wells: null,
  groundwater: { phreaticNap: null, heads: [], source: null }, fetched: {},
});

/** Of deze versie het bewaarde blok kan lezen. */
export const readsSubsurface = (data: unknown): boolean => (data as Partial<SubsurfaceData> | null)?.schema === "ogs.subsurface/1";

/** Leest een bewaard `subsurface`-blok; onbekend of beschadigd geeft een leeg model. */
export function parseSubsurface(data: unknown): SubsurfaceData {
  const d = data as Partial<SubsurfaceData> | null;
  if (!d || d.schema !== "ogs.subsurface/1") return emptySubsurface();
  return { ...emptySubsurface(), ...d, groundwater: { ...emptySubsurface().groundwater, ...(d.groundwater ?? {}) }, fetched: { ...(d.fetched ?? {}) } };
}
