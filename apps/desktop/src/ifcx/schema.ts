// Namen en definities van de IFCX-export. De standaard is het gedeelde schema
// van OpenAEC (github.com/OpenAEC-Foundation/ifcx-schema): bestaande begrippen
// komen daaruit, eigen begrippen heten `openaec::geotechniek::<begrip>` en
// staan daar in parts/open-geotechniek-studio.ifcx. Wijzig ze op beide plekken.
//
// Een getal met `quantityKind` staat in SI. Een andere eenheid staat in de
// naam (`diameterMm`) of in een veld ernaast (`unit`). Niveaus zijn m NAP.

export type SchemaValue = {
  dataType: "String" | "Real" | "Integer" | "Boolean" | "Object" | "Array" | "Reference";
  optional?: boolean;
  quantityKind?: "Length" | "Linear velocity";
  objectRestrictions?: { values: Record<string, SchemaValue> };
  arrayRestrictions?: { value: SchemaValue };
};
export type IfcxSchemas = Record<string, { value: SchemaValue }>;

/** Vastgezette release van het gedeelde schema; bevat ook de IFC- en USD-namen. */
export const SCHEMA_RELEASE = "2026.52.1";
export const IFCX_IMPORTS = [
  `https://github.com/OpenAEC-Foundation/ifcx-schema/releases/download/v${SCHEMA_RELEASE}/openaec.ifcx`,
] as const;

/** De schemaversie waarmee een IFCX-bestand is geschreven: uit `imports`, bij oudere bestanden uit de kop. */
export function schemaRelease(file: unknown): { release: string | null; differs: boolean } {
  const { imports, header } = (file ?? {}) as { imports?: { uri?: string }[]; header?: { openaecSchema?: unknown } };
  const named = (Array.isArray(imports) ? imports : []).map((i) => /\/ifcx-schema\/releases\/download\/v([\d.]+)\//.exec(i?.uri ?? "")?.[1]).find(Boolean) ?? null;
  const old = /\d+\.\d+\.\d+/.exec(String(header?.openaecSchema ?? ""))?.[0] ?? null;
  return { release: named ?? old, differs: !!named && !!old && named !== old };
}

/** Zoals `schemaRelease`, op de tekst van een bestand; `undefined` als het geen IFCX is. */
export function schemaOfText(text: string): string | null | undefined {
  if (!/^\s*\{/.test(text)) return undefined;
  return /\/ifcx-schema\/releases\/download\/v([\d.]+)\//.exec(text)?.[1] ?? /"openaecSchema"\s*:\s*"[^"\d]*(\d+\.\d+\.\d+)/.exec(text)?.[1] ?? null;
}

const S = (dataType: SchemaValue["dataType"], quantityKind?: SchemaValue["quantityKind"]): SchemaValue => (quantityKind ? { dataType, quantityKind } : { dataType });
const opt = (value: SchemaValue): SchemaValue => ({ ...value, optional: true });
const obj = (values: Record<string, SchemaValue>): SchemaValue => ({ dataType: "Object", objectRestrictions: { values } });
const arr = (value: SchemaValue): SchemaValue => ({ dataType: "Array", arrayRestrictions: { value } });
const text = S("String"), real = S("Real"), int = S("Integer"), ref = S("Reference"), length = S("Real", "Length");
// `index` telt de meetpunten waar de waarde bij hoort, als niet elk punt er een heeft.
const series = obj({ unit: text, depth: arr(length), value: arr(real), index: opt(arr(int)) });
/** Een object met de velden zoals de app ze kent; onbekende velden mogen erbij. */
const record = obj;

/** Namen van buildingSMART die nog niet in de release staan (daar: parts/ifc.ifcx). */
export const IFC_SCHEMAS: IfcxSchemas = {
  "bsi::ifc::geotechnicalStratum": { value: obj({ observations: arr(obj({ ref: text })) }) },
  "bsi::ifc::prop::GroundwaterDepth": { value: length },
  "bsi::ifc::prop::HydraulicConductivity": { value: S("Real", "Linear velocity") },
  "bsi::ifc::prop::PiezometricHead": { value: length },
  // Georeferentie volgens examples/Georeferencing; breedte en lengte in graden.
  epsg28992: { value: obj({ eastings: length, northings: length }) },
  epsg4326: { value: obj({ latitude: real, longitude: real }) },
  epsg5709: { value: obj({ height: length }) },
  "points::array": { value: obj({ positions: arr(arr(real)) }) },
};

/** Attribuut op de knoop van het project met het hele project. */
export const PROJECT_FILE = "openaec::geotechniek::projectFile";

/** Eigen begrippen van Open Geotechniek Studio. */
export const OWN_SCHEMAS: IfcxSchemas = {
  // Waar een funderingsadvies vandaan komt; de weerstanden zelf staan in openaec::foundation::bearingAdvice.
  "openaec::geotechniek::advice": {
    value: obj({
      calculation: ref, pileTypeId: text, pileType: text, standard: opt(text), compression: text, verticalDatum: text, coordinateSystem: text,
      tension: opt(text), tensionCalculation: opt(ref), tensionPileType: opt(text), pileGroup: opt(obj({ spacingXM: real, spacingYM: real })),
    }),
  },
  "openaec::geotechniek::bore": { value: record({ id: text, layers: arr(S("Object")), metadata: S("Object"), position: opt(S("Object")), final_depth: opt(length), groundwater_depth: opt(length) }) },
  // De gedeelde definitie heeft ook het optionele veld `placement`. Hier niet: dan zou een bestand van een
  // oudere versie bij opslaan zonder wijziging toch veranderen.
  "openaec::geotechniek::calculation": {
    value: record({ id: text, module_id: text, name: text, input: opt(S("Object")), created_at: opt(text), updated_at: opt(text), cpt_refs: opt(arr(text)), bore_refs: opt(arr(text)) }),
  },
  // Velden uit een ouder projectbestand waar de app geen eigen plek voor heeft.
  "openaec::geotechniek::carriedOver": { value: S("Object") },
  "openaec::geotechniek::cpt": {
    value: obj({
      sourceFile: opt(text), date: opt(text), equipment: opt(text),
      groundLevel: length, finalDepth: length, pointCount: int,
    }),
  },
  "openaec::geotechniek::cpt::depth": { value: obj({ unit: text, value: arr(length) }) },
  "openaec::geotechniek::cpt::depthNap": { value: series },
  "openaec::geotechniek::cpt::inclination": { value: series },
  // De overige velden van een meetpunt, zoals alle grootheden uit het bronbestand.
  "openaec::geotechniek::cpt::points": { value: arr(obj({ index: int, fields: S("Object") })) },
  "openaec::geotechniek::cpt::record": { value: record({ id: text, metadata: S("Object"), position: opt(S("Object")), dissipation_tests: opt(arr(S("Object"))) }) },
  "openaec::geotechniek::cpt::fs": { value: series },
  "openaec::geotechniek::cpt::qc": { value: series },
  "openaec::geotechniek::cpt::rf": { value: series },
  "openaec::geotechniek::cpt::u2": { value: series },
  "openaec::geotechniek::drawing": { value: record({ paper_size: opt(text), scale: opt(real), logo: opt(text), center: opt(obj({ lat: real, lon: real, zoom: real })) }) },
  // objectType: marker, raster, line, coordTag, area, note of overlay. Coördinaten in graden (WGS84).
  "openaec::geotechniek::drawingObject": { value: record({ objectType: text, id: opt(text) }) },
  "openaec::geotechniek::groundModel": {
    value: obj({
      method: text, cellSizeX: length, cellSizeY: length, cellSizeZ: length,
      bearingConeResistanceMpa: real, bearingMinThickness: length, indicative: S("Boolean"),
    }),
  },
  // De kaartlagen van het project: bron, aan of uit, en dekking.
  "openaec::geotechniek::map": { value: record({ epsg: opt(int), name: opt(text), center: opt(S("Object")), layers: opt(arr(S("Object"))) }) },
  "openaec::geotechniek::pile": {
    value: obj({ cpt: ref, pileType: text, diameterMm: real, headLevel: length, tipLevel: length, netDesignResistanceKn: opt(real) }),
  },
  // Een geplaatst element (paal, damwandzijde, fundering) uit een berekening; de vorm staat in usd::usdgeom::mesh.
  "openaec::geotechniek::placement": { value: obj({ calculationId: text, module: text, topLevel: length, bottomLevel: length }) },
  "openaec::geotechniek::project": { value: obj({ location: opt(text), date: opt(text), introduction: opt(text), levelling: opt(text), groundwater: opt(text) }) },
  // Het hele project als één blok, in bestanden van voor 2026.52; een nieuw bestand heeft eigen nodes (projectNodes.ts).
  [PROJECT_FILE]: { value: obj({ format: text, program: text, savedAt: text, content: S("Object") }) },
  "openaec::geotechniek::soilLayer": {
    value: obj({ cpt: ref, zone: int, soil: text, method: opt(text), topLevel: length, bottomLevel: length }),
  },
  "openaec::geotechniek::soilZone": { value: obj({ zone: int, soil: text, classification: text }) },
  "openaec::geotechniek::stratumSource": {
    value: obj({ name: text, method: opt(text), cellSize: opt(arr(length)), units: opt(arr(text)), lithoClass: opt(int) }),
  },
  "openaec::geotechniek::subsurface": { value: record({ schema: text, area: opt(S("Object")), groundwater: opt(S("Object")), fetched: opt(S("Object")) }) },
  "openaec::geotechniek::subsurface::geotop": { value: S("Object") },
  "openaec::geotechniek::subsurface::regis": { value: S("Object") },
  "openaec::geotechniek::subsurface::wells": { value: arr(S("Object")) },
  "openaec::geotechniek::titleBlock": {
    value: record(Object.fromEntries(["project", "project_number", "address", "drawing_number", "scale", "date", "drawn_by", "checked_by", "version"].map((key) => [key, opt(text)]))),
  },
  "openaec::geotechniek::well": {
    value: obj({
      broId: text, tube: int, aquifer: opt(int), levelSeriesIds: arr(text),
      statistics: opt(obj({
        count: int, first: text, last: text, mean: length, min: length, max: length, lastValue: length, recentMean: length,
        meanHighest: opt(length), meanLowest: opt(length), years: int,
      })),
    }),
  },
};

/** De definities voor `schemas` in een bestand: alleen gebruikte namen die de release nog niet heeft. */
export function schemasFor(data: { attributes?: Record<string, unknown> }[]): IfcxSchemas {
  const used = new Set(data.flatMap((e) => Object.keys(e.attributes ?? {})));
  return Object.fromEntries(Object.entries({ ...IFC_SCHEMAS, ...OWN_SCHEMAS }).filter(([name]) => used.has(name)));
}
