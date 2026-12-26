// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
//! Updating the app: the OpenAEC launcher does it when it keeps this copy up to date, and otherwise the app itself, with the
//! signed `latest.json` of its releases. The screen's side is src/openaec-kit/update.ts; the settings are in tauri.conf.json:
//!
//! ```json
//! "plugins": {
//!   "openaec-update": { "id": "open-stair-studio" },
//!   "updater": { "pubkey": "…", "endpoints": ["https://github.com/OpenAEC-Foundation/open-stair-studio/releases/latest/download/latest.json"] }
//! }
//! ```
//!
//! and in lib.rs `.plugin(tauri_plugin_updater::Builder::new().build())`, `.manage(openaec_update::Ready::default())` and the
//! three commands in `generate_handler!`. They are not in the list of commands: only a person updates.
//!
//! The launcher also has the theme, text size and language for every app: `launcher_look`, the fourth command, for
//! src/openaec-kit/look.ts.
#[allow(dead_code)]
#[path = "openaec_update_core.rs"]
mod rules;

use rules::{check_installed, hand_over, LauncherLook, Route};
use serde::Serialize;
use std::sync::Mutex;
use tauri::utils::config::BundleType;
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};

/// What the app downloaded itself, until the person is ready for it.
#[derive(Default)]
pub struct Ready(Mutex<Option<(Update, Vec<u8>)>>);

#[derive(Serialize)]
pub struct Newer {
    latest: String,
    current: String,
}

fn route(app: &AppHandle) -> Result<Route, String> {
    let settings = app.config().plugins.0.get("openaec-update");
    let id = settings.and_then(|s| s["id"].as_str()).ok_or("tauri.conf.json has no id in plugins.openaec-update.")?;
    Ok(check_installed(id, &app.package_info().version.to_string()))
}

async fn own(app: &AppHandle) -> Result<Option<Update>, String> {
    // The system or a shop keeps these up to date; `latest.json` does not have them.
    let packaged = matches!(tauri::utils::platform::bundle_type(), Some(BundleType::Deb | BundleType::Rpm));
    if packaged || ["SNAP", "FLATPAK_ID"].iter().any(|name| std::env::var_os(name).is_some()) {
        return Err("This copy is updated where it was installed from.".into());
    }
    app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())
}

/// The newer version, or none. An error means that nobody knows, for example without internet.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<Newer>, String> {
    Ok(match route(&app)? {
        Route::Launcher { update } => update.map(|u| Newer { latest: u.latest, current: u.current }),
        Route::Own => own(&app).await?.map(|u| Newer { latest: u.version, current: u.current_version }),
    })
}

/// Everything that takes long, while the person goes on working. The launcher downloads by itself.
#[tauri::command]
pub async fn update_prepare(app: AppHandle, ready: State<'_, Ready>) -> Result<(), String> {
    let own = match route(&app)? {
        Route::Launcher { .. } => None,
        Route::Own => {
            let update = own(&app).await?.ok_or("There is no newer version.")?;
            let setup = update.download(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
            Some((update, setup))
        }
    };
    *ready.0.lock().unwrap_or_else(|e| e.into_inner()) = own;
    Ok(())
}

/// Close the app and come back as the new version. After an error the app stays open.
#[tauri::command(async)]
pub fn update_now(app: AppHandle, ready: State<'_, Ready>) -> Result<(), String> {
    if let Some((update, setup)) = ready.0.lock().unwrap_or_else(|e| e.into_inner()).take() {
        update.install(setup).map_err(|e| e.to_string())?;
        app.request_restart();
        return Ok(());
    }
    let Route::Launcher { update: Some(update) } = route(&app)? else { return Err("There is no newer version.".into()) };
    hand_over(&update)?;
    app.exit(0);
    Ok(())
}

/// The theme, text size and language chosen in the launcher; none without it.
#[tauri::command(async)]
pub fn launcher_look() -> Option<LauncherLook> {
    rules::launcher_look()
}
