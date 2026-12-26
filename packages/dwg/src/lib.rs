//! DWG/DXF-export van de situatietekening via de `acadrust`-crate.
//!
//! De frontend stelt alle geometrie samen — sonderingen, boringen,
//! rasters, lijnen, maatlijnen, coördinaatpunten, vlakken én de GIS-lagen
//! (BAG-gebouwen, kadastrale percelen) — in RD-coördinaten (meters,
//! EPSG:28992), of desgewenst verschoven naar een lokale oorsprong. Het
//! levert een platte lijst entities aan, gegroepeerd per laag. Deze crate
//! bouwt daar een CAD-document van en geeft het als bytes terug: DXF
//! (ASCII) of DWG (binair).
//!
//! De desktop-app, de REST-API en de opdrachtregel gebruiken hem direct; de
//! browser gebruikt dezelfde code als WebAssembly (zie `browser` onderaan).

use std::collections::{HashMap, HashSet};

use acadrust::entities::{
    BoundaryEdge, BoundaryPath, EntityType, Hatch, Line, LwPolyline, Point, PolylineEdge,
    RasterImage, Text,
};
use acadrust::objects::{ImageDefinition, ObjectType};
use acadrust::tables::Layer;
use acadrust::types::{Color, Handle, Vector2, Vector3};
use acadrust::{CadDocument, DwgWriter, DxfWriter};
use base64::Engine;
use serde::Deserialize;

/// Eén tekenobject in het door de frontend aangeleverde CAD-model.
#[derive(Deserialize)]
pub struct DwgEntity {
    /// Laagnaam, bv. "SONDERINGEN", "LIJNEN", "GIS_GEBOUWEN".
    pub layer: String,
    /// Objecttype: "line" | "polyline" | "point" | "text" | "hatch".
    #[serde(rename = "type")]
    pub kind: String,
    /// RD-punten als [easting, northing]. line = 2 punten, polyline/hatch
    /// = n, point/text = 1.
    #[serde(default)]
    pub points: Vec<[f64; 2]>,
    /// Tekstinhoud (alleen bij kind == "text").
    #[serde(default)]
    pub text: Option<String>,
    /// Sluit de polyline (vlakken / percelen / gebouwen).
    #[serde(default)]
    pub closed: bool,
    /// Teksthoogte in tekeningeenheden (meters). Default 1.0.
    #[serde(default)]
    pub height: Option<f64>,
    /// Tekstrotatie in graden (tegen de klok in, CAD-conventie).
    #[serde(default)]
    pub rotation: Option<f64>,
}

/// Eén georefereerde afbeelding (image-overlay) in de export. De bytes
/// worden als sidecar-bestand naast de DWG/DXF geschreven; het CAD-bestand
/// verwijst er relatief naar (net als een externe xref).
#[derive(Deserialize)]
pub struct DwgImage {
    /// Bestandsnaam-stam voor het sidecar-bestand (zonder pad/extensie).
    pub name: String,
    /// Extensie zonder punt ("png" / "jpg").
    #[serde(default)]
    pub ext: String,
    /// Ruwe base64 (zonder `data:`-URL-prefix).
    pub data_base64: String,
    /// Invoegpunt (linksonder) in RD [easting, northing].
    pub insertion: [f64; 2],
    /// Breedte en hoogte in tekeningeenheden (meters).
    pub world_width: f64,
    pub world_height: f64,
    /// Rotatie in graden (tegen de klok in). Draait om het invoegpunt.
    #[serde(default)]
    pub rotation: f64,
    /// Pixelafmetingen (metadata + aspect).
    pub px_w: f64,
    pub px_h: f64,
}

/// Volledige export-payload.
#[derive(Deserialize)]
pub struct DwgPayload {
    pub entities: Vec<DwgEntity>,
    /// Laagnaam → ACI-kleurindex (1=rood, 3=groen, 5=blauw, 7=wit…),
    /// zodat de lagen in CAD een herkenbare kleur krijgen. Optioneel.
    #[serde(default)]
    pub layer_colors: HashMap<String, i16>,
    /// Georefereerde afbeeldingen (image-overlays). Optioneel.
    #[serde(default)]
    pub images: Vec<DwgImage>,
}

/// Resultaat van [`build_document`]: het CAD-document plus de afbeelding-
/// sidecars (bestandsnaam → bytes) waar het document relatief naar verwijst.
pub struct BuiltDocument {
    pub doc: CadDocument,
    pub sidecars: Vec<(String, Vec<u8>)>,
}

/// Bouw het CAD-document uit de payload. Gedeeld door het Tauri-command
/// (schrijft naar een pad + sidecars ernaast) en de REST-API (geeft bytes
/// terug). Layers worden vooraf aangemaakt zodat elke CAD-lezer ze kent.
pub fn build_document(payload: &DwgPayload) -> Result<BuiltDocument, String> {
    let mut doc = CadDocument::new();

    let mut seen: HashSet<&str> = HashSet::new();
    for ent in &payload.entities {
        if seen.insert(ent.layer.as_str()) {
            let mut layer = Layer::new(ent.layer.clone());
            if let Some(idx) = payload.layer_colors.get(&ent.layer) {
                layer.color = Color::from_index(*idx);
            }
            doc.layers.add(layer).ok();
        }
    }

    for ent in &payload.entities {
        match ent.kind.as_str() {
            "line" => {
                if ent.points.len() >= 2 {
                    let a = ent.points[0];
                    let b = ent.points[1];
                    let mut line = Line::from_coords(a[0], a[1], 0.0, b[0], b[1], 0.0);
                    line.common.layer = ent.layer.clone();
                    doc.add_entity(EntityType::Line(line))
                        .map_err(|e| e.to_string())?;
                }
            }
            "polyline" => {
                if ent.points.len() >= 2 {
                    let mut pl = LwPolyline::new();
                    for p in &ent.points {
                        pl.add_point(Vector2::new(p[0], p[1]));
                    }
                    if ent.closed {
                        pl.close();
                    }
                    pl.common.layer = ent.layer.clone();
                    doc.add_entity(EntityType::LwPolyline(pl))
                        .map_err(|e| e.to_string())?;
                }
            }
            "point" => {
                if let Some(p) = ent.points.first() {
                    let mut pt = Point::from_coords(p[0], p[1], 0.0);
                    pt.common.layer = ent.layer.clone();
                    doc.add_entity(EntityType::Point(pt))
                        .map_err(|e| e.to_string())?;
                }
            }
            "text" => {
                if let (Some(p), Some(t)) = (ent.points.first(), ent.text.as_ref()) {
                    let mut txt = Text::with_value(t.clone(), Vector3::new(p[0], p[1], 0.0))
                        .with_height(ent.height.unwrap_or(1.0));
                    if let Some(r) = ent.rotation {
                        txt = txt.with_rotation(r);
                    }
                    txt.common.layer = ent.layer.clone();
                    doc.add_entity(EntityType::Text(txt))
                        .map_err(|e| e.to_string())?;
                }
            }
            "hatch" => {
                // Gevuld vlak ("arcering"): solid hatch met de punten als
                // gesloten polyline-rand.
                if ent.points.len() >= 3 {
                    let mut hatch = Hatch::new();
                    let verts: Vec<Vector2> =
                        ent.points.iter().map(|p| Vector2::new(p[0], p[1])).collect();
                    let mut bp = BoundaryPath::new();
                    bp.add_edge(BoundaryEdge::Polyline(PolylineEdge::new(verts, true)));
                    hatch.paths.push(bp);
                    hatch.common.layer = ent.layer.clone();
                    doc.add_entity(EntityType::Hatch(hatch))
                        .map_err(|e| e.to_string())?;
                }
            }
            _ => {}
        }
    }

    // Georefereerde afbeeldingen: RasterImage + ImageDefinition die
    // relatief naar het sidecar-bestand verwijzen. De bytes zelf gaan
    // als sidecars terug naar de caller (pad-schrijven of client).
    let mut sidecars: Vec<(String, Vec<u8>)> = Vec::new();
    if !payload.images.is_empty() {
        doc.layers.add(Layer::new("AFBEELDINGEN")).ok();
    }
    for (idx, im) in payload.images.iter().enumerate() {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(im.data_base64.trim())
            .map_err(|e| format!("afbeelding {idx}: base64-fout: {e}"))?;
        let ext = if im.ext.is_empty() { "png" } else { im.ext.as_str() };
        let fname = format!("{}_afb{}.{}", im.name, idx + 1, ext);
        let px_w = im.px_w.max(1.0);
        let px_h = im.px_h.max(1.0);
        let mut img = RasterImage::with_size(
            &fname,
            Vector3::new(im.insertion[0], im.insertion[1], 0.0),
            px_w,
            px_h,
            im.world_width.max(0.01),
            im.world_height.max(0.01),
        );
        if im.rotation.abs() > 1e-6 {
            let r = im.rotation.to_radians();
            let (c, s) = (r.cos(), r.sin());
            let uw = im.world_width.max(0.01) / px_w;
            let vh = im.world_height.max(0.01) / px_h;
            img.u_vector = Vector3::new(uw * c, uw * s, 0.0);
            img.v_vector = Vector3::new(-vh * s, vh * c, 0.0);
        }
        let def_handle = Handle::new(doc.next_handle());
        let mut def = ImageDefinition::new(fname.clone());
        def.set_size_pixels(px_w as u32, px_h as u32);
        img.definition_handle = Some(def_handle);
        img.common.layer = "AFBEELDINGEN".to_string();
        doc.objects.insert(def_handle, ObjectType::ImageDefinition(def));
        doc.add_entity(EntityType::RasterImage(img))
            .map_err(|e| e.to_string())?;
        sidecars.push((fname, bytes));
    }

    Ok(BuiltDocument { doc, sidecars })
}

/// Bouw het document en geef het CAD-bestand als bytes terug ("dxf" of
/// "dwg"). De afbeeldingen ontbreken hier — de caller (REST-client) bezit
/// de afbeeldingsbytes zelf al.
pub fn export_dwg_bytes(payload: &DwgPayload, format: &str) -> Result<Vec<u8>, String> {
    document_bytes(&build_document(payload)?.doc, format)
}

fn document_bytes(doc: &CadDocument, format: &str) -> Result<Vec<u8>, String> {
    if format.eq_ignore_ascii_case("dwg") {
        DwgWriter::write_to_vec(doc).map_err(|e| e.to_string())
    } else {
        DxfWriter::new(doc).write_to_vec().map_err(|e| e.to_string())
    }
}

/// De tekening ("dxf" of "dwg", zonder naam) en de afbeeldingen die ernaast
/// horen (met naam), als base64. Wie ze krijgt, schrijft ze zelf weg.
pub fn export_files(payload: &DwgPayload, format: &str) -> Result<Vec<(String, String)>, String> {
    let built = build_document(payload)?;
    let drawing = document_bytes(&built.doc, format)?;
    let encode = |bytes: &[u8]| base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(std::iter::once((String::new(), encode(&drawing))).chain(built.sidecars.iter().map(|(name, bytes)| (name.clone(), encode(bytes)))).collect())
}

/// De browser: dezelfde export als WebAssembly (`apps/desktop/src/dwg/ogs-dwg.wasm`).
/// De aanroeper vraagt geheugen, zet er `{"payload": …, "format": "dxf"}` in als
/// JSON en krijgt het adres van een antwoord terug: vier bytes lengte en dan JSON,
/// `{"files": [[naam, base64], …]}` of `{"error": "…"}`.
#[cfg(target_arch = "wasm32")]
mod browser {
    use super::{export_files, DwgPayload};

    #[derive(serde::Deserialize)]
    struct Request {
        payload: DwgPayload,
        format: String,
    }

    #[no_mangle]
    pub extern "C" fn ogs_dwg_alloc(size: usize) -> *mut u8 {
        let mut buffer = Vec::<u8>::with_capacity(size.max(1));
        let at = buffer.as_mut_ptr();
        std::mem::forget(buffer);
        at
    }

    /// # Safety
    /// `at` en `size` komen van `ogs_dwg_alloc`, en het geheugen is helemaal gevuld.
    #[no_mangle]
    pub unsafe extern "C" fn ogs_dwg_export(at: *mut u8, size: usize) -> *mut u8 {
        let input = Vec::from_raw_parts(at, size, size.max(1));
        let answer = match serde_json::from_slice::<Request>(&input).map_err(|e| e.to_string()).and_then(|r| export_files(&r.payload, &r.format)) {
            Ok(files) => serde_json::json!({ "files": files }),
            Err(error) => serde_json::json!({ "error": error }),
        }
        .to_string();
        let mut out = Vec::with_capacity(4 + answer.len());
        out.extend_from_slice(&(answer.len() as u32).to_le_bytes());
        out.extend_from_slice(answer.as_bytes());
        let at = out.as_mut_ptr();
        std::mem::forget(out);
        at
    }

    /// Zonder besturingssysteem is er geen toeval; de bibliotheek vraagt het alleen voor de volgorde in tabellen.
    fn no_random(buffer: &mut [u8]) -> Result<(), getrandom::Error> {
        for (i, byte) in buffer.iter_mut().enumerate() {
            *byte = (i as u8).wrapping_mul(31).wrapping_add(7);
        }
        Ok(())
    }
    getrandom::register_custom_getrandom!(no_random);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn payload() -> DwgPayload {
        serde_json::from_value(serde_json::json!({
            "entities": [
                { "layer": "LIJNEN", "type": "line", "points": [[0.0, 0.0], [10.0, 5.0]] },
                { "layer": "VLAKKEN", "type": "polyline", "points": [[0.0, 0.0], [4.0, 0.0], [4.0, 3.0]], "closed": true },
                { "layer": "TEKST", "type": "text", "points": [[1.0, 1.0]], "text": "S01", "height": 0.5 }
            ],
            "layer_colors": { "LIJNEN": 1 }
        }))
        .unwrap()
    }

    #[test]
    fn writes_a_dxf_with_the_layers_and_the_text() {
        let text = String::from_utf8(export_dwg_bytes(&payload(), "dxf").unwrap()).unwrap();
        for part in ["LIJNEN", "VLAKKEN", "TEKST", "S01", "LWPOLYLINE", "EOF"] {
            assert!(text.contains(part), "{part} is missing");
        }
    }

    #[test]
    fn writes_a_dwg() {
        let bytes = export_dwg_bytes(&payload(), "dwg").unwrap();
        assert_eq!(&bytes[..2], b"AC");
        assert!(bytes.len() > 1000);
    }

    #[test]
    fn gives_the_drawing_first_and_without_a_name() {
        let files = export_files(&payload(), "dxf").unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].0, "");
    }
}
