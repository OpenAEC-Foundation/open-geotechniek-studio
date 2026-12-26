//! DWG/DXF-export van de situatietekening. De opbouw staat in de crate
//! `ogs-dwg` (packages/dwg), die ook als WebAssembly in de browser draait.

pub use ogs_dwg::{build_document, export_dwg_bytes, export_files, BuiltDocument, DwgEntity, DwgImage, DwgPayload};

/// Tauri-command: de tekening ("dxf" of "dwg", zonder naam) en de
/// afbeeldingen die ernaast horen (met naam), als base64. Het scherm schrijft
/// ze, zodat een assistent alleen in zijn eigen mappen komt.
#[tauri::command(async)]
pub fn export_dwg(payload: DwgPayload, format: String) -> Result<Vec<(String, String)>, String> {
    export_files(&payload, &format)
}
