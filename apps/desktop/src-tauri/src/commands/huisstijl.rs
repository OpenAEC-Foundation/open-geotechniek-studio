//! De huisstijl van het bedrijf voor de rapporten, met de gedeelde crate `openaec-huisstijl`.
//!
//! De keuze (`actief.json`) geldt voor elke OpenAEC-tool op de computer en werkt zonder internet: een huisstijl uit
//! de SuperCloud staat na het ophalen als map met `brand.yaml` op schijf. Zonder account werkt een eigen map met
//! `brand.yaml`. Het token blijft aan deze kant en gaat alleen naar de gekozen omgeving.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use openaec_huisstijl::{active, clear_active, default_root, fetch, install, open_folder, set_active, trade_names, Installed, Source, TradeName, ORIGIN_CLOUD};
use serde::Serialize;
use serde_json::Value;
use tauri::AppHandle;

use super::cloud::{controleer_host, geldig_token};

const MAX_BESTAND: u64 = 25 * 1024 * 1024;

/// De gekozen huisstijl met de bestanden die een rapport nodig heeft.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Huisstijl {
    #[serde(flatten)]
    pub installed: Installed,
    /// De inhoud van `brand.yaml`.
    pub brand: Value,
    /// Alleen als de omgeving het geeft (hangt af van de rol).
    pub kvk: Option<String>,
    /// Pad uit `brand.yaml` -> data-URL: logo's, voorblad, briefpapier en de lettertypen van de lopende tekst.
    pub files: BTreeMap<String, String>,
}

fn soort(pad: &str) -> Option<&'static str> {
    Some(match pad.rsplit('.').next()?.to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "ttf" => "font/ttf",
        _ => return None,
    })
}

/// Een bestand uit de map als data-URL; nooit van buiten de map.
fn data_url(map: &Path, pad: &str) -> Option<String> {
    let soort = soort(pad)?;
    let bestand = map.join(pad).canonicalize().ok()?;
    if !bestand.starts_with(map.canonicalize().ok()?) || bestand.metadata().ok()?.len() > MAX_BESTAND {
        return None;
    }
    Some(format!("data:{soort};base64,{}", STANDARD.encode(std::fs::read(bestand).ok()?)))
}

fn lees(installed: Installed) -> Result<Huisstijl, String> {
    let map = installed.dir.clone();
    let tekst = std::fs::read_to_string(map.join("brand.yaml")).map_err(|e| format!("brand.yaml: {e}"))?;
    let brand: Value = serde_yaml::from_str(&tekst).map_err(|e| format!("brand.yaml: {e}"))?;
    let veld = |p: &str| brand.pointer(p).and_then(Value::as_str);
    let mut paden: BTreeSet<&str> = brand.get("logos").and_then(Value::as_object).into_iter().flatten().filter_map(|(_, v)| v.as_str()).collect();
    paden.extend(["cover", "content"].iter().filter_map(|p| veld(&format!("/stationery/{p}/source"))));
    let lettertypen = brand.get("font_files").and_then(Value::as_object);
    paden.extend(["/fonts/body", "/fonts/body_bold"].iter().filter_map(|rol| lettertypen?.get(veld(rol)?)?.as_str()));
    let files = paden.into_iter().filter_map(|p| Some((p.to_string(), data_url(&map, p)?))).collect();
    let kvk = std::fs::read(map.join("huisstijl.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|h| h.pointer("/handelsnaam/kvk")?.as_str().map(str::to_string));
    Ok(Huisstijl { installed, kvk, files, brand })
}

/// Leest de huisstijl en kiest hem. Staat dezelfde versie al klaar, dan hoeven de bestanden niet opnieuw.
fn haal_op(bron: &Source, handelsnaam: Option<&str>, opnieuw: bool, root: &Path) -> Result<Huisstijl, String> {
    let h = fetch(bron, handelsnaam)?;
    let tekst = |p: &str| h.pointer(p).and_then(Value::as_str);
    if let Some(nu) = active(root).filter(|_| !opnieuw) {
        let s = &nu.summary;
        if s.origin == ORIGIN_CLOUD && s.host == bron.host() && s.updated.is_some() && s.updated.as_deref() == tekst("/bijgewerkt") && Some(s.trade_name.as_str()) == tekst("/handelsnaam/naam") {
            return lees(nu);
        }
    }
    let installed = install(bron, &h, root)?;
    set_active(root, &installed)?;
    lees(installed)
}

async fn apart<T: Send + 'static>(werk: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(werk).await.map_err(|e| e.to_string())?
}

async fn bron(app: &AppHandle, host: &str) -> Result<Source, String> {
    Ok(Source::new(&controleer_host(host)?, geldig_token(app).await?))
}

#[tauri::command]
pub async fn huisstijl_status() -> Result<Option<Huisstijl>, String> {
    apart(|| active(&default_root()).map(lees).transpose()).await
}

#[tauri::command]
pub async fn huisstijl_trade_names(app: AppHandle, host: String) -> Result<Vec<TradeName>, String> {
    let bron = bron(&app, &host).await?;
    apart(move || trade_names(&bron)).await
}

#[tauri::command]
pub async fn huisstijl_fetch(app: AppHandle, host: String, trade_name: Option<String>, force: bool) -> Result<Huisstijl, String> {
    let bron = bron(&app, &host).await?;
    apart(move || haal_op(&bron, trade_name.as_deref(), force, &default_root())).await
}

/// Een map met `brand.yaml`; `path` mag ook het bestand zelf zijn.
#[tauri::command]
pub async fn huisstijl_open_folder(path: String) -> Result<Huisstijl, String> {
    apart(move || {
        let pad = PathBuf::from(path);
        let map = if pad.is_file() { pad.parent().map(Path::to_path_buf).unwrap_or(pad) } else { pad };
        lees(open_folder(&default_root(), &map)?)
    })
    .await
}

/// Terug naar de OpenAEC-huisstijl, voor elke OpenAEC-tool.
#[tauri::command]
pub fn huisstijl_clear() -> Result<(), String> {
    clear_active(&default_root())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 13, 10, 26, 10];
    const TTF: &[u8] = &[0, 1, 0, 0, 7];

    fn map(naam: &str) -> PathBuf {
        let map = std::env::temp_dir().join(format!("ogs-huisstijl-{naam}-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&map).unwrap();
        map
    }

    /// Een omgeving die het antwoord en de bestanden geeft; houdt per verzoek het pad en het token bij.
    fn omgeving() -> (String, Arc<Mutex<Vec<(String, bool)>>>) {
        let luister = TcpListener::bind("127.0.0.1:0").unwrap();
        let basis = format!("http://{}", luister.local_addr().unwrap());
        let verzoeken = Arc::new(Mutex::new(Vec::new()));
        let gezien = verzoeken.clone();
        let antwoord = serde_json::json!({ "message": {
            "schema": "huisstijl/1", "weergave": "publiek", "bijgewerkt": "2026-12-01 10:00:00",
            "handelsnaam": { "naam": "Voorbeeldbouw B.V.", "website": "https://voorbeeld.nl", "kvk": null },
            "merk": { "naam": "Voorbeeldbouw", "slug": "voorbeeldbouw", "tagline": null },
            "logos": { "main": { "png": "/files/logo.png" }, "white": { "png": "https://elders.example/wit.png" } },
            "kleuren": { "primary": { "hex": "#1E5AA8" } },
            "fonts": { "rollen": { "body": "Huis" }, "bestanden": { "Huis": { "url": "/files/huis.ttf", "bestandsnaam": "huis.ttf" } } },
        }}).to_string();
        std::thread::spawn(move || {
            for verbinding in luister.incoming() {
                let mut verbinding = verbinding.unwrap();
                let mut buffer = [0u8; 8192];
                let n = verbinding.read(&mut buffer).unwrap_or(0);
                let vraag = String::from_utf8_lossy(&buffer[..n]).to_string();
                let pad = vraag.split_whitespace().nth(1).unwrap_or("").to_string();
                let (soort, inhoud) = match pad.as_str() {
                    "/files/logo.png" => ("image/png", PNG),
                    "/files/huis.ttf" => ("font/ttf", TTF),
                    _ => ("application/json", antwoord.as_bytes()),
                };
                gezien.lock().unwrap().push((pad, vraag.contains("Bearer geheim")));
                let _ = write!(verbinding, "HTTP/1.1 200 OK\r\nContent-Type: {soort}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", inhoud.len());
                let _ = verbinding.write_all(inhoud);
            }
        });
        (basis, verzoeken)
    }

    #[test]
    fn huisstijl_uit_een_omgeving_blijft_gekozen_en_werkt_zonder_internet() {
        let root = map("cloud");
        let (basis, verzoeken) = omgeving();
        let bron = Source::new(&basis, "geheim");
        let h = haal_op(&bron, Some("Voorbeeldbouw B.V."), false, &root).unwrap();
        assert_eq!(h.brand.pointer("/brand/name").unwrap(), "Voorbeeldbouw");
        assert_eq!(h.kvk, None);
        assert!(h.files["logos/main.png"].starts_with("data:image/png;base64,"));
        assert!(h.files["fonts/huis.ttf"].starts_with("data:font/ttf;base64,"));
        // Het logo op een andere host is overgeslagen: het token gaat alleen naar de eigen omgeving.
        assert_eq!(h.files.len(), 2);
        assert!(verzoeken.lock().unwrap().iter().all(|(_, token)| *token));
        assert_eq!(verzoeken.lock().unwrap().len(), 3);
        // Dezelfde versie: alleen kijken, niets opnieuw ophalen.
        haal_op(&bron, Some("Voorbeeldbouw B.V."), false, &root).unwrap();
        assert_eq!(verzoeken.lock().unwrap().len(), 4);
        // De omgeving is onbereikbaar: de keuze blijft staan.
        assert!(haal_op(&Source::new("http://127.0.0.1:1", "geheim"), None, true, &root).is_err());
        assert_eq!(lees(active(&root).unwrap()).unwrap().files.len(), 2);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn huisstijl_uit_een_map_zonder_account() {
        let (root, huis) = (map("root"), map("huis"));
        std::fs::write(huis.parent().unwrap().join("buiten.png"), PNG).unwrap();
        std::fs::write(huis.join("logo.png"), PNG).unwrap();
        std::fs::write(huis.join("brief.pdf"), b"%PDF-1.7").unwrap();
        std::fs::write(huis.join("brand.yaml"), "brand:\n  name: Voorbeeldbouw\nlogos:\n  main: logo.png\n  white: ../buiten.png\n  dark: weg.png\nstationery:\n  content:\n    source: brief.pdf\n").unwrap();
        open_folder(&root, &huis).unwrap();
        let h = lees(active(&root).unwrap()).unwrap();
        assert_eq!(h.files.keys().collect::<Vec<_>>(), ["brief.pdf", "logo.png"]);
        clear_active(&root).unwrap();
        assert!(active(&root).is_none());
        std::fs::remove_dir_all(root).unwrap();
        std::fs::remove_dir_all(huis).unwrap();
    }
}
