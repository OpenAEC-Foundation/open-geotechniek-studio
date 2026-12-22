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

const S = (dataType: SchemaValue["dataType"], quantityKind?: SchemaValue["quantityKind"]): SchemaValue => (quantityKind ? { dataType, quantityKind } : { dataType });
const opt = (value: SchemaValue): SchemaValue => ({ ...value, optional: true });
const obj = (values: Record<string, SchemaValue>): SchemaValue => ({ dataType: "Object", objectRestrictions: { values } });
const arr = (value: SchemaValue): SchemaValue => ({ dataType: "Array", arrayRestrictions: { value } });
const text = S("String"), real = S("Real"), int = S("Integer"), ref = S("Reference"), length = S("Real", "Length");
const series = obj({ unit: text, depth: arr(length), value: arr(real) });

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
  "openaec::geotechniek::cpt": {
    value: obj({
      sourceFile: opt(text), date: opt(text), equipment: opt(text),
      groundLevel: length, finalDepth: length, pointCount: int,
    }),
  },
  "openaec::geotechniek::cpt::fs": { value: series },
  "openaec::geotechniek::cpt::qc": { value: series },
  "openaec::geotechniek::cpt::rf": { value: series },
  "openaec::geotechniek::cpt::u2": { value: series },
  "openaec::geotechniek::groundModel": {
    value: obj({
      method: text, cellSizeX: length, cellSizeY: length, cellSizeZ: length,
      bearingConeResistanceMpa: real, bearingMinThickness: length, indicative: S("Boolean"),
    }),
  },
  "openaec::geotechniek::pile": {
    value: obj({ cpt: ref, pileType: text, diameterMm: real, headLevel: length, tipLevel: length, netDesignResistanceKn: opt(real) }),
  },
  "openaec::geotechniek::project": { value: obj({ location: opt(text), date: opt(text) }) },
  // Het hele project in een projectbestand (.ifcgis, .ifcgeo); geschreven door src-tauri/src/ifcgis.rs.
  [PROJECT_FILE]: { value: obj({ format: text, program: text, savedAt: text, content: S("Object") }) },
  "openaec::geotechniek::soilLayer": {
    value: obj({ cpt: ref, zone: int, soil: text, method: opt(text), topLevel: length, bottomLevel: length }),
  },
  "openaec::geotechniek::soilZone": { value: obj({ zone: int, soil: text, classification: text }) },
  "openaec::geotechniek::stratumSource": {
    value: obj({ name: text, method: opt(text), cellSize: opt(arr(length)), units: opt(arr(text)), lithoClass: opt(int) }),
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
