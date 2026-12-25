//! `.ifcgis` — Open GEO Studio project file format.
//!
//! **Wire-format = IFCX (IFC5 alpha).** On disk, an `.ifcgis` is an
//! `ifcx_alpha` document: `header`, `imports`, `schemas` and a flat `data`
//! array of nodes with a `path`, `children` and `attributes`. Names follow
//! the shared OpenAEC schema (github.com/OpenAEC-Foundation/ifcx-schema);
//! what only this program needs is called `openaec::geotechniek::…`.
//!
//! The internal app-state is still the rich `ProjectFile` struct so the
//! rest of the codebase doesn't have to think in IFC entities. Conversion
//! happens at the file boundary:
//!
//! * [`to_ifcx_json`] — `ProjectFile` → IFCX JSON string; the app itself reads and writes projects in src/ifcx
//!
//! The complete project sits in `openaec::geotechniek::projectFile` on the
//! project node, so reopening loses nothing. Next to it the CPTs, borings,
//! georeference and drawing are written in shared names for other programs.
//!
//! File extension: `.ifcgis`
//! Media type: `application/x.ifcgis+json`

use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;

use cpt_core::domain::Cpt;
use cpt_core::CptError;

/// Borings are still parsed entirely on the TypeScript side (BHR-XML
/// DOM walker in `apps/desktop/src/types/bore.ts`), so cpt-core has no
/// strict Bore struct. Storing them as opaque JSON values keeps the
/// ifcgis schema author-agnostic and forward-compatible — the frontend
/// validates the actual shape on load.
pub type BoreJson = serde_json::Value;

// Schema-versie. Sprong naar 0.3 omdat er nieuwe top-level secties
// bijkomen (`gis` met layer-lijst, `deliverable` met IFC-stijl 2D
// representatie). Oudere 0.2/0.1 bestanden blijven laden — alle
// nieuwe velden zijn `#[serde(default, skip_serializing_if = ...)]`
// zodat ze niet hoeven te bestaan in input én niet uitgeschreven
// worden wanneer ze leeg/None zijn (forward + backward compat).
const SCHEMA_VERSION: &str = "ifcgis-0.4";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectFile {
    pub header: Header,
    pub project: ProjectInfo,
    #[serde(default)]
    pub cpts: Vec<Cpt>,
    /// Borings — sinds 0.2. Voor oudere bestanden ontbreekt het veld;
    /// `#[serde(default)]` zorgt voor een lege Vec.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bores: Vec<BoreJson>,
    /// Coordinate Reference System voor de RD-coördinaten in `cpts`
    /// en `bores`. Standaard `EPSG:28992` (Amersfoort / RD New).
    #[serde(default)]
    pub crs: Crs,
    /// Tekening-state — paper, schaal, marker-placeringen, raster,
    /// lijnen, RD-tags, overlay. Optioneel zodat een project zonder
    /// tekening (alleen ruwe CPTs) ook valide blijft.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tekening: Option<TekeningLayout>,
    /// Title-block velden (Projectnaam, Projectnr, Adres,
    /// Tekening-nr, Schaal-label, Datum, Getekend, Gecontroleerd,
    /// Versie). Wordt door de Situatietekening-tab gevuld.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title_block: Option<TitleBlock>,
    /// GIS-metadata (sinds 0.3) — vervangt op termijn `crs` als
    /// top-level. Bevat EPSG + naam + optionele map-init + alle
    /// base/overlay lagen zodat de kaart-tab exact te reproduceren
    /// is uit één bestand. `crs` blijft als deprecated mirror voor
    /// 0.2-loaders; nieuwe code mag uit `gis` lezen.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gis: Option<GisMetadata>,
    /// Deliverable representatie (sinds 0.3) — de huidige stand van
    /// de tekening als 2D IFC-stijl object-graph, los van de muteer-
    /// bare `tekening`-state. Bedoeld voor downstream-tools die het
    /// bestand willen lezen zonder app-state te begrijpen.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deliverable: Option<Deliverable>,
    /// Geotechnische + constructieve berekeningen — sinds 0.4.
    /// Per-module input JSON-payload, herrekend bij open.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub calculations: Vec<CalculationDef>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Header {
    pub schema: String,
    pub originating_system: String,
    pub timestamp: String, // RFC3339
}

impl Header {
    pub fn new(originating_system: impl Into<String>) -> Self {
        Self {
            schema: SCHEMA_VERSION.into(),
            originating_system: originating_system.into(),
            timestamp: chrono::Utc::now().to_rfc3339(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectInfo {
    #[serde(rename = "type", default = "default_project_type")]
    pub kind: String,
    pub title: String,
    #[serde(skip_serializing_if = "String::is_empty", default)]
    pub client: String,
    #[serde(skip_serializing_if = "String::is_empty", default)]
    pub location: String,
    #[serde(skip_serializing_if = "String::is_empty", default)]
    pub project_number: String,
    #[serde(skip_serializing_if = "String::is_empty", default)]
    pub author: String,
    pub date: NaiveDate,
}

fn default_project_type() -> String {
    "OpenGeoProject".to_string()
}

/// Coordinate Reference System metadata. Default is Amersfoort / RD
/// New (EPSG:28992) — de standaard voor NL-geotechniek-projecten.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Crs {
    pub epsg: u32,
    #[serde(skip_serializing_if = "String::is_empty", default)]
    pub name: String,
}

impl Default for Crs {
    fn default() -> Self {
        Self {
            epsg: 28992,
            name: "Amersfoort / RD New".to_string(),
        }
    }
}

/// Volledige tekening-state — alles wat nodig is om een Situatie-
/// tekening exact te herstellen. Coordinaten in lat/lon (EPSG:4326)
/// voor compat met Leaflet; conversie naar RD via WGS84_TO_RD in de
/// frontend.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TekeningLayout {
    /// "A2" of "A3" (altijd landscape).
    pub paper_size: String,
    /// Print-schaal — 1:N, opgeslagen als N (b.v. 500, 1000, 2000).
    pub scale: u32,
    /// Centrum van de map-viewport in WGS84 lat/lon + zoom-niveau.
    pub center: ViewCenter,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub markers: Vec<PlacedMarker>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rasters: Vec<RasterLayout>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub lines: Vec<DrawnLine>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub coord_tags: Vec<CoordTag>,
    /// Image / raster overlay (geprojecteerd op de kaart). `src` is
    /// een data-URL of een relatief pad — de frontend bepaalt welke
    /// vorm gebruikt wordt bij opslaan.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub overlay: Option<OverlayInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ViewCenter {
    pub lat: f64,
    pub lon: f64,
    pub zoom: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlacedMarker {
    pub id: String,
    /// "sondering" of "bore" — bepaalt het kaart-symbool.
    pub kind: String,
    pub lat: f64,
    pub lon: f64,
    /// Sleeve-friction (kleefmeting) flag — alleen relevant voor
    /// sondering-markers.
    #[serde(default, skip_serializing_if = "is_false")]
    pub kleefmeting: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RasterLayout {
    pub id: String,
    pub center_lat: f64,
    pub center_lon: f64,
    pub rows: u32,
    pub cols: u32,
    /// H-o-h afstand in meters, X- en Y-as.
    pub spacing_x: f64,
    pub spacing_y: f64,
    /// Rotatie in graden klokwise vanaf noord.
    pub rotation: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DrawnLine {
    pub id: String,
    /// "line" of "dimension".
    pub kind: String,
    pub lat1: f64,
    pub lon1: f64,
    pub lat2: f64,
    pub lon2: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoordTag {
    pub id: String,
    pub lat: f64,
    pub lon: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OverlayInfo {
    pub id: String,
    pub name: String,
    /// "image" / "svg" / "pdf" / "dwg" — sturend voor de renderer.
    pub kind: String,
    /// data-URL (base64 PNG/SVG/PDF) zodat het bestand zelfcontained
    /// is. Voor grote afbeeldingen kan dit MB's beslaan; dat is
    /// bewust — een ifcgis is bedoeld als single-file project.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub src: Option<String>,
    /// Breedte in meters (real-world). Hoogte wordt afgeleid uit de
    /// aspect-ratio van de image bij rendering.
    pub width_meters: f64,
    /// Plaatsing — center coördinaten van de overlay op de kaart.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub center_lat: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub center_lon: Option<f64>,
}

/// Title-block velden — wordt in de tekening rechtsonder als
/// metadata-band geprint. Alle velden zijn optioneel zodat een
/// minimaal project ook geldig is.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TitleBlock {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub project: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub project_number: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub address: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub drawing_number: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub scale: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub date: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub drawn_by: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub checked_by: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub version: String,
}

fn is_false(b: &bool) -> bool {
    !b
}

// ────────────────────────────────────────────────────────────────────
// schema 0.3 — GIS metadata + deliverable
// ────────────────────────────────────────────────────────────────────

/// GIS-metadata: alle info die de map-view nodig heeft om de kaart-
/// tab te reproduceren. Sinds ifcgis-0.3.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GisMetadata {
    /// EPSG-code van het werk-CRS. Standaard 28992 (Amersfoort / RD
    /// New).
    pub epsg: u32,
    /// Menselijk leesbare CRS-naam (b.v. "Amersfoort / RD New").
    pub name: String,
    /// Optionele init-positie voor de kaart-tab. Als `None` bepaalt
    /// de frontend zelf een fit-bounds o.b.v. de CPT-/Bore-locaties.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub center: Option<ViewCenter>,
    /// Alle base- en overlay-lagen. Volgorde is rendering-order
    /// (eerste = onderaan).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub layers: Vec<GisLayer>,
}

impl Default for GisMetadata {
    fn default() -> Self {
        Self {
            epsg: 28992,
            name: "Amersfoort / RD New".to_string(),
            center: None,
            layers: Vec::new(),
        }
    }
}

/// Eén kaartlaag (base of overlay) met genoeg metadata om hem zonder
/// app-defaults opnieuw aan te roepen. Url/layer_name/style zijn de
/// service-parameters; enabled/opacity is de UI-state op het moment
/// van saven.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GisLayer {
    /// Stabiele id (b.v. "topo", "luchtfoto-actueel", "kadaster").
    pub id: String,
    /// User-readable label voor in de layer-switcher.
    pub label: String,
    /// "base" of "overlay" — sturend voor de UI-grouping en voor de
    /// mutex-regel dat er altijd één base actief is.
    pub group: String,
    /// "wmts" | "wms" | "wfs" | "tile" — bepaalt de Leaflet-loader.
    pub kind: String,
    /// Template-URL (voor tile/wmts met {z}/{x}/{y}) of base WMS/WFS
    /// endpoint.
    pub url: String,
    /// Voor WMS: LAYERS=...; voor WFS: typeName.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layer_name: Option<String>,
    /// STYLES= voor WMS.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
    /// Of de laag aanstaat op het moment van saven.
    pub enabled: bool,
    /// Layer-opacity 0.0..1.0.
    pub opacity: f32,
    /// © PDOK / Kadaster / etc.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attribution: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_zoom: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_zoom: Option<u32>,
}

/// 2D IFC-stijl deliverable — de huidige stand van de tekening als
/// platte object-lijst. Bewust *naast* `tekening` (editor-state)
/// zodat downstream-tools een stabiele lees-representatie hebben
/// zonder app-state te kennen. Voor IFC4x3 mapt dit op
/// `IfcDrawingSheet` als top-level container.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Deliverable {
    /// IFC-class. Voor 2D drawings doorgaans "IfcDrawingSheet" of
    /// "IfcSheet"; voor IFC4x3 kan ook "IfcAnnotation" als top-level.
    pub ifc_class: String,
    /// 22-char IFC-stijl GUID. Frontend genereert deze (cpt-core
    /// heeft geen uuid-dep).
    pub guid: String,
    /// Doorgaans projectnaam + " — Situatietekening".
    pub name: String,
    /// "A2" / "A3" / etc.
    pub paper_size: String,
    /// "landscape" / "portrait".
    pub orientation: String,
    /// Print-schaal als N (b.v. 500, 1000, 2000 voor 1:N).
    pub scale: u32,
    /// EPSG van het werk-CRS waarin de RD-coördinaten leven.
    pub crs_epsg: u32,
    /// Centrum van de viewport bij het opslaan.
    pub view_center: ViewCenter,
    /// Alle geplaatste objecten als IFC-stijl annotations. Flat —
    /// `ifc_class` per element zegt wat het is.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub annotations: Vec<IfcAnnotation>,
    /// Title-block velden zoals geprint op het papier (kopie van het
    /// top-level `title_block` op het moment van saven — staat hier
    /// óók in zodat de deliverable zelfcontained is).
    pub title_block: TitleBlock,
    /// Ids van GIS-layers die actief waren bij het saven. De volledige
    /// layer-definities staan in `gis.layers`; hier alleen de
    /// referenties zodat de deliverable weet wat er zichtbaar was.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub active_layer_ids: Vec<String>,
}

/// Eén IFC-stijl annotation. Open-typed zodat we niet twintig
/// varianten van de struct hoeven onderhouden — `ifc_class` zegt
/// wat het is, `geometry` en `properties` houden de type-specifieke
/// payload.
///
/// Toegestane `ifc_class` waarden (IFC4x3):
///   * "IfcAnnotation/Sondering" — CPT marker
///   * "IfcAnnotation/Boring" — BHR marker
///   * "IfcAnnotation/Raster" — sonderingsraster
///   * "IfcAnnotation/Line" — vrije lijn
///   * "IfcAnnotation/Dimension" — maatlijn
///   * "IfcAnnotation/CoordTag" — RD-coördinaat label
///   * "IfcGeographicElement/Overlay" — image/svg/pdf overlay
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IfcAnnotation {
    /// IFC4x3 class — zie module-doc voor toegestane waarden.
    pub ifc_class: String,
    /// 22-char IFC GUID. Frontend genereert.
    pub guid: String,
    /// User-readable label (b.v. CPT-id).
    pub name: String,
    /// Geometry in lat/lon (WGS84). JSON-array van [lat, lon]
    /// tuples. Punt = 1 paar, lijn = 2, polygoon = ≥3.
    pub geometry: serde_json::Value,
    /// Type-specifieke extra's. Voor sondering: kleefmeting (bool).
    /// Voor raster: rows, cols, spacing_x, spacing_y, rotation.
    /// Voor overlay: src (data-URL), width_meters. Bewust open-typed.
    #[serde(default)]
    pub properties: serde_json::Value,
}

/// Geotechnische / constructieve berekening — sinds ifcgis-0.4.
///
/// Eén entry per door de gebruiker aangemaakte berekening; het
/// `module_id` selecteert welke calculator de `input`-payload
/// interpreteert. `input` is open JSON zodat ieder module-team zijn
/// eigen schema kan bijhouden zonder cpt-core bij elke iteratie te
/// hoeven hertypen. Resultaten worden niet opgeslagen — die rekenen
/// we opnieuw uit bij open (cheap + altijd vers t.o.v. de huidige
/// CPT/Bore-set).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CalculationDef {
    pub id: String,
    pub module_id: String,
    pub name: String,
    #[serde(default)]
    pub input: serde_json::Value,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cpt_refs: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bore_refs: Option<Vec<String>>,
}

// ────────────────────────────────────────────────────────────────────
// IFCX (IFC5 alpha) wire-format
// ────────────────────────────────────────────────────────────────────

/// Release of the shared schema that written files refer to.
const SCHEMA_IMPORT: &str =
    "https://github.com/OpenAEC-Foundation/ifcx-schema/releases/download/v2026.52.1/openaec.ifcx";
/// Definitions of names that are not in that release yet. Source: `parts/`
/// in the schema repository; change them there first.
const SCHEMAS: &str = include_str!("ifcx_schemas.json");
const IFC_CLASS_URI: &str = "https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/class/";
/// Attribute on the project node that holds the complete project.
pub const PROJECT_FILE: &str = "openaec::geotechniek::projectFile";

/// Mutable access to the stored project, to keep fields this crate doesn't know.
pub fn embedded_project_mut(raw: &mut Value) -> Option<&mut Value> {
    let data = raw.get_mut("data")?.as_array_mut()?;
    data.iter_mut()
        .rev()
        .find_map(|e| e.get_mut("attributes")?.get_mut(PROJECT_FILE)?.get_mut("content"))
}

/// Deterministic UUID (version 8) from a text. The same algorithm and seeds
/// as the IFCX export of the app, so both files give an object the same path.
fn stable_uuid(seed: &str) -> String {
    let mut hex = String::with_capacity(32);
    for round in 0u32..4 {
        let mut h = 0x811c_9dc5u32 ^ round.wrapping_mul(0x9e37_79b9);
        for unit in format!("{round}:{seed}").encode_utf16() {
            h = (h ^ u32::from(unit)).wrapping_mul(0x0100_0193);
        }
        hex.push_str(&format!("{h:08x}"));
    }
    let variant = (u8::from_str_radix(&hex[16..17], 16).unwrap_or(0) & 0x3) | 0x8;
    let v = format!("{}8{}{variant:x}{}", &hex[..12], &hex[13..16], &hex[17..]);
    format!("{}-{}-{}-{}-{}", &v[..8], &v[8..12], &v[12..16], &v[16..20], &v[20..])
}

/// Child name without spaces or characters that could be read as a path.
fn child_name(name: &str) -> String {
    let mut out = String::new();
    for c in name.chars() {
        if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
            out.push(c);
        } else if !out.ends_with('_') {
            out.push('_');
        }
    }
    let out = out.trim_matches('_');
    if out.is_empty() { "item".into() } else { out.into() }
}

/// Adds a child under a name that is not taken yet.
fn add_child(children: &mut BTreeMap<String, String>, name: &str, path: &str) {
    let base = child_name(name);
    let mut key = base.clone();
    let mut n = 2;
    while children.contains_key(&key) {
        key = format!("{base}_{n}");
        n += 1;
    }
    children.insert(key, path.to_string());
}

fn ifc_class(code: &str) -> Value {
    json!({ "code": code, "uri": format!("{IFC_CLASS_URI}{code}") })
}

fn r3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

/// Only the fields that have a value: an empty optional field is left out.
fn filled(fields: &[(&str, &str)]) -> Value {
    Value::Object(
        fields
            .iter()
            .filter(|(_, v)| !v.is_empty())
            .map(|(k, v)| (k.to_string(), json!(v)))
            .collect(),
    )
}

/// Convert a [`ProjectFile`] into an IFCX (IFC5 alpha) JSON string.
pub fn to_ifcx_json(file: &ProjectFile) -> Result<String, CptError> {
    let content = serde_json::to_value(file)
        .map_err(|e| CptError::InvalidGef(format!("ifcgis project: {e}")))?;
    let info = &file.project;
    let path = |key: &str| stable_uuid(&format!("ogs:{}:{}:{key}", info.title, info.project_number));
    let title = if info.title.is_empty() { "Project" } else { info.title.as_str() };
    let (root, project, site) = (path("root"), path("project"), path("site"));
    let mut data: Vec<Value> = Vec::new();
    let mut in_site: BTreeMap<String, String> = BTreeMap::new();

    data.push(json!({ "path": root, "children": { child_name(title): project } }));
    data.push(json!({
        "path": project,
        "children": { "Site": site },
        "attributes": {
            "bsi::ifc::class": ifc_class("IfcProject"),
            "bsi::ifc::prop::Name": title,
            "openaec::project::metadata": filled(&[
                ("name", &info.title), ("number", &info.project_number), ("client", &info.client), ("author", &info.author),
            ]),
            "openaec::geotechniek::project": filled(&[("location", &info.location), ("date", &info.date.to_string())]),
            PROJECT_FILE: {
                "format": file.header.schema,
                "program": file.header.originating_system,
                "savedAt": file.header.timestamp,
                "content": content,
            },
        },
    }));

    // Reference point for the map coordinates: the first CPT with a position.
    if let (28992, Some(p)) = (file.crs.epsg, file.cpts.iter().find_map(|c| c.position)) {
        let (lat, lon) = cpt_core::coords::rd_to_wgs84(p.x_rd, p.y_rd);
        let r8 = |v: f64| (v * 1e8).round() / 1e8;
        let reference = path("reference-point");
        data.push(json!({
            "path": reference,
            "attributes": {
                "points::array": { "positions": [[0.0, 0.0, 0.0]] },
                "usd::xformop": { "transform": [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]] },
                "epsg28992": { "eastings": r3(p.x_rd), "northings": r3(p.y_rd) },
                "epsg5709": { "height": 0.0 },
                "epsg4326": { "latitude": r8(lat), "longitude": r8(lon) },
            },
        }));
        in_site.insert("ReferencePoint".into(), reference);
    }

    for (i, cpt) in file.cpts.iter().enumerate() {
        let (name, node) = cpt_node(path(&format!("cpt:{}", cpt.id)), i + 1, cpt);
        add_child(&mut in_site, &format!("CPT_{name}"), node["path"].as_str().unwrap_or_default());
        data.push(node);
    }
    // Borings are opaque here; their content is in the stored project.
    for (i, bore) in file.bores.iter().enumerate() {
        let id = bore.get("id").and_then(Value::as_str).map_or_else(|| format!("bore-{i}"), str::to_string);
        let node = path(&format!("bore:{id}"));
        add_child(&mut in_site, &format!("Bore_{id}"), &node);
        data.push(json!({
            "path": node,
            "attributes": { "bsi::ifc::class": ifc_class("IfcBorehole"), "bsi::ifc::prop::Name": id },
        }));
    }
    if let Some(tb) = &file.title_block {
        let doc = path("titleblock");
        data.push(json!({
            "path": doc,
            "attributes": { "openaec::document": filled(&[
                ("title", &tb.project), ("label", &tb.drawing_number), ("revision", &tb.version),
                ("changed", &tb.date), ("by", &tb.drawn_by), ("kind", "drawing"),
            ]) },
        }));
        in_site.insert("Drawing".into(), doc);
    }
    data.push(json!({
        "path": site,
        "children": in_site,
        "attributes": { "bsi::ifc::class": ifc_class("IfcSite"), "bsi::ifc::prop::Name": "Site" },
    }));

    let doc = json!({
        "header": {
            "id": format!("open-geotechniek-studio/{}@{}.ifcx", child_name(title), file.header.timestamp),
            "ifcxVersion": "ifcx_alpha",
            "dataVersion": "1.0.0",
            "author": if info.author.is_empty() { &file.header.originating_system } else { &info.author },
            "timestamp": file.header.timestamp,
        },
        "imports": [{ "uri": SCHEMA_IMPORT }],
        "schemas": schemas_for(&data)?,
        "data": data,
    });
    serde_json::to_string_pretty(&doc)
        .map_err(|e| CptError::InvalidGef(format!("ifcgis ifcx serialize: {e}")))
}

/// Definitions for `schemas`: only used names that the release lacks.
fn schemas_for(data: &[Value]) -> Result<Map<String, Value>, CptError> {
    let all: Map<String, Value> = serde_json::from_str(SCHEMAS)
        .map_err(|e| CptError::InvalidGef(format!("ifcx schemas: {e}")))?;
    Ok(all
        .into_iter()
        .filter(|(name, _)| data.iter().any(|e| e.get("attributes").is_some_and(|a| a.get(name).is_some())))
        .collect())
}

/// One CPT as `IfcBorehole` with its measurements; returns its display name too.
fn cpt_node(path: String, number: usize, cpt: &Cpt) -> (String, Value) {
    let file_name = cpt.metadata.source_file.rsplit(['/', '\\']).next().unwrap_or_default();
    let stem = file_name.rsplit_once('.').map_or(file_name, |(stem, _)| stem);
    let name = if stem.is_empty() { cpt.id.clone() } else { stem.to_string() };

    let mut attributes = Map::new();
    attributes.insert("bsi::ifc::class".into(), ifc_class("IfcBorehole"));
    attributes.insert("bsi::ifc::prop::Name".into(), json!(name));
    if let Some(p) = cpt.position {
        // Shared concept: RD position in millimetres.
        attributes.insert("openaec::cpt".into(), json!({
            "number": number, "sourceId": cpt.id, "x": (p.x_rd * 1000.0).round(), "y": (p.y_rd * 1000.0).round(),
        }));
    }
    // Without a ground level the levels are unknown; then this concept stays out.
    if let Some(ground) = cpt.metadata.ground_level_nap.or(cpt.position.and_then(|p| p.z_nap)) {
        let date = cpt.metadata.date.map(|d| d.to_string()).unwrap_or_default();
        let mut info = filled(&[
            ("sourceFile", &cpt.metadata.source_file), ("date", &date), ("equipment", cpt.metadata.equipment.as_deref().unwrap_or_default()),
        ]);
        info["groundLevel"] = json!(r3(ground));
        info["finalDepth"] = json!(r3(cpt.points.iter().map(|p| p.depth).fold(0.0, f64::max)));
        info["pointCount"] = json!(cpt.points.len());
        attributes.insert("openaec::geotechniek::cpt".into(), info);
    }
    let mut series = |key: &str, unit: &str, pick: fn(&cpt_core::domain::MeasurementPoint) -> Option<f64>| {
        let points: Vec<(f64, f64)> = cpt.points.iter()
            .filter_map(|p| Some((p.depth, pick(p)?)))
            .filter(|(d, v)| d.is_finite() && v.is_finite())
            .collect();
        if !points.is_empty() {
            attributes.insert(format!("openaec::geotechniek::cpt::{key}"), json!({
                "unit": unit,
                "depth": points.iter().map(|p| r3(p.0)).collect::<Vec<_>>(),
                "value": points.iter().map(|p| (p.1 * 1e4).round() / 1e4).collect::<Vec<_>>(),
            }));
        }
    };
    series("qc", "MPa", |p| p.qc);
    series("fs", "MPa", |p| p.fs);
    series("rf", "%", |p| p.rf);
    series("u2", "MPa", |p| p.u2);
    (name, json!({ "path": path, "attributes": attributes }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use cpt_core::domain::{Metadata, MeasurementPoint, Position};

    fn sample_cpt(id: &str) -> Cpt {
        Cpt {
            id: id.to_string(),
            metadata: Metadata { source_file: format!("{id}.gef"), ..Default::default() },
            position: Some(Position { x_rd: 100_000.0, y_rd: 400_000.0, z_nap: Some(2.5) }),
            points: vec![
                MeasurementPoint { depth: 0.02, depth_nap: Some(2.48), qc: Some(1.5), fs: Some(0.015), rf: Some(1.0), u2: None, inclination: None },
                MeasurementPoint { depth: 0.04, depth_nap: Some(2.46), qc: Some(1.6), fs: Some(0.016), rf: Some(1.0), u2: None, inclination: None },
            ],
        }
    }

    fn sample_project() -> ProjectInfo {
        ProjectInfo {
            kind: default_project_type(),
            title: "Test project".into(),
            client: "ACME bv".into(),
            location: "Amsterdam".into(),
            project_number: "2026-001".into(),
            author: "Open GEO Studio".into(),
            date: NaiveDate::from_ymd_opt(2026, 5, 15).unwrap(),
        }
    }

    // ─── schema 0.3 tests ──────────────────────────────────────────

    fn sample_gis() -> GisMetadata {
        GisMetadata {
            epsg: 28992,
            name: "Amersfoort / RD New".into(),
            center: Some(ViewCenter { lat: 52.0907, lon: 5.1214, zoom: 13.0 }),
            layers: vec![
                GisLayer {
                    id: "topo".into(),
                    label: "Topografie (BRT)".into(),
                    group: "base".into(),
                    kind: "wmts".into(),
                    url: "https://service.pdok.nl/brt/achtergrondkaart/wmts/v2_0/{layer}/{tileMatrixSet}/{z}/{x}/{y}.png".into(),
                    layer_name: Some("standaard".into()),
                    style: None,
                    enabled: true,
                    opacity: 1.0,
                    attribution: Some("© Kadaster / PDOK".into()),
                    min_zoom: Some(6),
                    max_zoom: Some(19),
                },
                GisLayer {
                    id: "kadaster".into(),
                    label: "Kadastrale percelen".into(),
                    group: "overlay".into(),
                    kind: "wms".into(),
                    url: "https://service.pdok.nl/kadaster/kadastralekaart/wms/v5_0".into(),
                    layer_name: Some("Perceel".into()),
                    style: Some("default".into()),
                    enabled: false,
                    opacity: 0.6,
                    attribution: Some("© Kadaster".into()),
                    min_zoom: None,
                    max_zoom: None,
                },
            ],
        }
    }

    fn sample_deliverable() -> Deliverable {
        Deliverable {
            ifc_class: "IfcDrawingSheet".into(),
            guid: "0123456789abcdefghijkl".into(), // 22-char placeholder GUID
            name: "Test project — Situatietekening".into(),
            paper_size: "A2".into(),
            orientation: "landscape".into(),
            scale: 500,
            crs_epsg: 28992,
            view_center: ViewCenter { lat: 52.0907, lon: 5.1214, zoom: 16.0 },
            annotations: vec![
                IfcAnnotation {
                    ifc_class: "IfcAnnotation/Sondering".into(),
                    guid: "abcd1234efgh5678ijkl90".into(),
                    name: "S01".into(),
                    geometry: serde_json::json!([[52.0907, 5.1214]]),
                    properties: serde_json::json!({ "kleefmeting": true }),
                },
                IfcAnnotation {
                    ifc_class: "IfcAnnotation/Line".into(),
                    guid: "mnop1234qrst5678uvwx90".into(),
                    name: "Doorsnede A-A".into(),
                    geometry: serde_json::json!([[52.0900, 5.1200], [52.0915, 5.1230]]),
                    properties: serde_json::json!({}),
                },
            ],
            title_block: TitleBlock {
                project: "Test project".into(),
                project_number: "2026-001".into(),
                drawing_number: "T-001".into(),
                scale: "1:500".into(),
                date: "2026-05-18".into(),
                ..Default::default()
            },
            active_layer_ids: vec!["topo".into()],
        }
    }

    #[test]
    fn deliverable_annotation_geometry_round_trips() {
        // Een IfcAnnotation met een lat/lon-array als geometry moet
        // bit-by-bit terugkomen — de waarden zijn open JSON, dus
        // we vergelijken via serde_json::Value-equality.
        let ann = IfcAnnotation {
            ifc_class: "IfcAnnotation/Line".into(),
            guid: "geomtest1234567890abcd".into(),
            name: "Profielas".into(),
            geometry: serde_json::json!([
                [52.37000, 4.89000],
                [52.37050, 4.89100],
                [52.37100, 4.89200]
            ]),
            properties: serde_json::json!({
                "kind": "section",
                "label": "A-A'"
            }),
        };
        let json = serde_json::to_string(&ann).unwrap();
        let back: IfcAnnotation = serde_json::from_str(&json).unwrap();
        assert_eq!(back.ifc_class, ann.ifc_class);
        assert_eq!(back.guid, ann.guid);
        assert_eq!(back.name, ann.name);
        assert_eq!(back.geometry, ann.geometry);
        assert_eq!(back.properties, ann.properties);

        // Concreet sanity-check op de geometry-vorm: het is een array
        // van 3 tuples, ieder met 2 floats.
        let arr = back.geometry.as_array().expect("geometry should be array");
        assert_eq!(arr.len(), 3);
        let first = arr[0].as_array().expect("each entry is a tuple");
        assert_eq!(first.len(), 2);
        assert!((first[0].as_f64().unwrap() - 52.37000).abs() < 1e-9);
        assert!((first[1].as_f64().unwrap() - 4.89000).abs() < 1e-9);
    }

    // ─── IFCX (IFC5 alpha) wire-format tests ───────────────────────

    /// Helper: build a full ProjectFile with every section populated
    /// so round-trip tests can confirm nothing gets dropped.
    fn full_project_file() -> ProjectFile {
        ProjectFile {
            header: Header::new("Open Geotechniek Studio"),
            project: sample_project(),
            cpts: vec![sample_cpt("S01"), sample_cpt("S02")],
            bores: vec![serde_json::json!({
                "id": "BHR-01",
                "x_rd": 100_500.0,
                "y_rd": 400_500.0,
                "layers": []
            })],
            crs: Crs::default(),
            tekening: None,
            title_block: Some(TitleBlock {
                project: "Test project".into(),
                project_number: "2026-001".into(),
                drawing_number: "T-001".into(),
                scale: "1:500".into(),
                date: "2026-05-19".into(),
                drawn_by: "OGS".into(),
                ..Default::default()
            }),
            gis: Some(sample_gis()),
            deliverable: Some(sample_deliverable()),
            calculations: Vec::new(),
        }
    }

    /// All attributes of the node with this IFC class and name.
    fn node<'a>(v: &'a Value, class: &str, name: &str) -> &'a Value {
        v["data"].as_array().unwrap().iter()
            .find(|e| e["attributes"]["bsi::ifc::class"]["code"] == class && e["attributes"]["bsi::ifc::prop::Name"] == name)
            .unwrap_or_else(|| panic!("no {class} {name}"))
    }

    /// (2) The project node carries the shared project data and the full project.
    #[test]
    fn to_ifcx_writes_shared_project_names() {
        let file = full_project_file();
        let v: Value = serde_json::from_str(&to_ifcx_json(&file).unwrap()).unwrap();
        let project = &node(&v, "IfcProject", "Test project")["attributes"];
        assert_eq!(project["openaec::project::metadata"]["number"], "2026-001");
        assert_eq!(project["openaec::project::metadata"]["client"], "ACME bv");
        assert_eq!(project["openaec::geotechniek::project"], json!({ "location": "Amsterdam", "date": "2026-05-15" }));
        assert_eq!(project[PROJECT_FILE]["format"], SCHEMA_VERSION);
        assert_eq!(project[PROJECT_FILE]["content"], serde_json::to_value(&file).unwrap());
    }

    #[test]
    fn to_ifcx_writes_cpt_measurements() {
        let file = full_project_file();
        let v: Value = serde_json::from_str(&to_ifcx_json(&file).unwrap()).unwrap();
        let cpt = &node(&v, "IfcBorehole", "S01")["attributes"];
        assert_eq!(cpt["openaec::cpt"]["sourceId"], "S01");
        assert_eq!(cpt["openaec::cpt"]["x"], 100_000_000.0);
        assert_eq!(cpt["openaec::geotechniek::cpt"]["groundLevel"], 2.5);
        assert_eq!(cpt["openaec::geotechniek::cpt::qc"], json!({ "unit": "MPa", "depth": [0.02, 0.04], "value": [1.5, 1.6] }));
        assert!(cpt.get("openaec::geotechniek::cpt::u2").is_none(), "an empty series stays out");
    }

    /// Every own name has a definition, every child exists and paths are unique.
    #[test]
    fn to_ifcx_is_a_closed_document() {
        let v: Value = serde_json::from_str(&to_ifcx_json(&full_project_file()).unwrap()).unwrap();
        let data = v["data"].as_array().unwrap();
        let paths: std::collections::HashSet<&str> = data.iter().map(|e| e["path"].as_str().unwrap()).collect();
        assert_eq!(paths.len(), data.len());
        for e in data {
            assert!(e.get("type").is_none());
            for child in e["children"].as_object().into_iter().flat_map(|c| c.values()) {
                assert!(paths.contains(child.as_str().unwrap()), "missing child {child}");
            }
            for name in e["attributes"].as_object().into_iter().flat_map(|a| a.keys()) {
                if name.starts_with("openaec::geotechniek::") || name.starts_with("epsg") {
                    assert!(v["schemas"].get(name).is_some(), "no definition for {name}");
                }
            }
        }
    }

    /// The paths match the IFCX export of the app (`stableUuid` there).
    #[test]
    fn stable_uuid_matches_the_app() {
        assert_eq!(stable_uuid("ogs:Test:1:project"), "83512062-8bc0-81ca-9812-36720f79b65a");
        assert_eq!(stable_uuid("ogs:Caf\u{e9} \u{1f3d7}:1:cpt:S01"), "2a2dd53c-d111-82a4-bcb7-e72c151f6b54");
    }

    #[test]
    fn stored_project_can_be_replaced() {
        let mut v: Value = serde_json::from_str(&to_ifcx_json(&full_project_file()).unwrap()).unwrap();
        *embedded_project_mut(&mut v).unwrap() = json!({ "future": 1 });
        assert_eq!(v["data"].as_array().unwrap().iter().find_map(|e| e["attributes"][PROJECT_FILE].get("content")).unwrap(), &json!({ "future": 1 }));
    }
}
