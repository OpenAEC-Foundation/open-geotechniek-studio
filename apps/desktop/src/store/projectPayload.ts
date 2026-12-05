// Het projectbestand van de app (ifcgis-0.4) als pure functies: opbouwen uit de onderdelen van een
// project en de projectgegevens uit een gelezen bestand halen. Gedeeld door het opslaan in de app
// (projectSerialization.ts), het openen (useCptStore.ts) en de headless kern (packages/core).
import type { Cpt, ProjectMeta } from "../types/cpt";
import type { Bore } from "../types/bore";
import type { CalculationInstance } from "../calc/framework/types";
import { toIfcxArray } from "../calc/framework/persistence";

export const PROJECT_SCHEMA = "ifcgis-0.4";
export const PROJECT_CRS = { epsg: 28992, name: "Amersfoort / RD New" } as const;

/** Tekening, titelblok, kaartlagen en oplevering zoals ze in het bestand staan; de headless kern laat ze ongemoeid. */
export interface ProjectLayout {
  tekening?: unknown;
  title_block?: unknown;
  gis?: unknown;
  deliverable?: unknown;
  [key: string]: unknown;
}

export interface ProjectParts {
  meta: ProjectMeta;
  cpts: Cpt[];
  bores: Bore[];
  calculations: CalculationInstance[];
  /** Wat het geopende bestand verder bevatte (tekening, titelblok, kaartlagen, oplevering). */
  layout?: ProjectLayout;
  /** Kaartlagen als het bestand ze nog niet had. */
  gis?: unknown;
  /** De actuele situatietekening (vervangt die uit `layout`). */
  drawing?: { tekening: unknown; title_block: unknown; deliverable: unknown };
  /** Ondergrondmodel: pakketten, voxelmodel, peilbuizen en grondwaterstanden. */
  subsurface?: unknown;
  timestamp?: string;
}

export type ProjectPayload = Record<string, unknown> & {
  header: { schema: string; originating_system: string; timestamp: string };
  project: ProjectMeta & { type: "OpenGeoProject" };
  cpts: Cpt[];
  bores: Bore[];
  calculations: ReturnType<typeof toIfcxArray>;
};

/** De inhoud van het projectbestand, zoals de app hem opslaat. */
export function buildProjectPayload(p: ProjectParts): ProjectPayload {
  const layout = p.layout ?? {};
  return {
    ...layout,
    header: {
      schema: PROJECT_SCHEMA,
      originating_system: "Open Geotechniek Studio",
      timestamp: p.timestamp ?? new Date().toISOString(),
    },
    project: { type: "OpenGeoProject" as const, ...p.meta, date: (p.meta.date ?? "").slice(0, 10) },
    cpts: p.cpts,
    bores: p.bores,
    crs: { ...PROJECT_CRS },
    gis: layout.gis ?? p.gis ?? { ...PROJECT_CRS, layers: [] },
    ...(p.drawing ?? {}),
    calculations: toIfcxArray(p.calculations),
    ...(p.subsurface ? { subsurface: p.subsurface } : {}),
  };
}

/** Projectgegevens uit een gelezen bestand, met lege velden waar het bestand niets heeft. */
export function projectMetaFrom(project: Partial<ProjectMeta>): ProjectMeta {
  return {
    title: project.title ?? "",
    client: project.client ?? "",
    location: project.location ?? "",
    project_number: project.project_number ?? "",
    author: project.author ?? "",
    date: project.date ?? "",
    ...(project.report_texts ? { report_texts: project.report_texts } : {}),
  };
}
