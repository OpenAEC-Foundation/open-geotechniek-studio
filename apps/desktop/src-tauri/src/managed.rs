//! The app as one of the tools in a shared Linux environment (OpenAEC Linux). The environment
//! gives its settings as variables; without them nothing here changes the app.
use serde::Serialize;
use std::path::Path;
use std::sync::Arc;
use tauri::Emitter;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Managed {
    /// `OPENAEC_BEHEERD=1`: the environment looks after versions.
    pub managed: bool,
    /// `OPENAEC_MAP`: the folder of the user, where the file dialogs open.
    pub folder: Option<String>,
    /// `OPENAEC_TAAL`: the language of the user.
    pub language: Option<String>,
}

pub fn read(get: impl Fn(&str) -> Option<String>) -> Managed {
    let value = |name: &str| get(name).map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    Managed {
        managed: value("OPENAEC_BEHEERD").as_deref() == Some("1"),
        folder: value("OPENAEC_MAP").filter(|v| Path::new(v).is_absolute() && Path::new(v).is_dir()),
        language: value("OPENAEC_TAAL")
            .map(|v| v.split(['-', '_', '.']).next().unwrap_or_default().to_lowercase())
            .filter(|v| v.len() == 2 && v.chars().all(|c| c.is_ascii_lowercase())),
    }
}

/// The fixed port and secret of the MCP bridge. None: a free port and a new secret for every start.
pub fn mcp(get: impl Fn(&str) -> Option<String>) -> Result<Option<(u16, String)>, String> {
    let Some(port) = get("OPENAEC_MCP_POORT").filter(|v| !v.is_empty()) else {
        return Ok(None);
    };
    let port = port.parse::<u16>().ok().filter(|p| *p > 0).ok_or("OPENAEC_MCP_POORT is not a port")?;
    let secret = get("OPENAEC_MCP_GEHEIM").unwrap_or_default();
    if !valid_secret(&secret) {
        return Err("OPENAEC_MCP_GEHEIM must be 16 to 256 visible characters".into());
    }
    Ok(Some((port, secret)))
}

pub fn valid_secret(secret: &str) -> bool {
    (16..=256).contains(&secret.len()) && secret.bytes().all(|b| b.is_ascii_graphic())
}

pub fn env(name: &str) -> Option<String> {
    std::env::var(name).ok()
}

/// Told when the frontend has written its recovery files.
#[derive(Clone, Default)]
pub struct Closing(Arc<tokio::sync::Notify>);

#[tauri::command]
pub fn managed_environment() -> Managed {
    read(env)
}

#[tauri::command]
pub fn closing_done(state: tauri::State<'_, Closing>) {
    state.0.notify_one();
}

/// The environment stops the app with SIGTERM when the user signs out. Unsaved projects first go
/// to `Herstel` in the folder of the user; the files the user opened stay as they are.
#[cfg(unix)]
pub fn save_on_terminate(app: tauri::AppHandle, closing: Closing) {
    let Some(folder) = read(env).folder else { return };
    tauri::async_runtime::spawn(async move {
        use tokio::signal::unix::{signal, SignalKind};
        let Ok(mut terminate) = signal(SignalKind::terminate()) else { return };
        terminate.recv().await;
        let recovery = Path::new(&folder).join("Herstel");
        if std::fs::create_dir_all(&recovery).is_ok()
            && app.emit_to("main", "ogs:closing", recovery.to_string_lossy()).is_ok()
        {
            let _ = tokio::time::timeout(std::time::Duration::from_secs(8), closing.0.notified()).await;
        }
        // Leaves an empty folder out of the user's files.
        let _ = std::fs::remove_dir(&recovery);
        app.exit(0);
    });
}
#[cfg(not(unix))]
pub fn save_on_terminate(_app: tauri::AppHandle, _closing: Closing) {}

#[cfg(test)]
mod tests {
    use super::*;

    fn vars<'a>(list: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |name| list.iter().find(|(n, _)| *n == name).map(|(_, v)| v.to_string())
    }

    #[test]
    fn without_variables_the_app_is_not_managed() {
        assert_eq!(read(vars(&[])), Managed::default());
        assert_eq!(mcp(vars(&[])), Ok(None));
    }

    #[test]
    fn reads_the_folder_and_language_of_the_user() {
        let dir = std::env::temp_dir();
        let dir = dir.to_str().unwrap();
        let m = read(vars(&[("OPENAEC_BEHEERD", "1"), ("OPENAEC_MAP", dir), ("OPENAEC_TAAL", "nl_NL.UTF-8")]));
        assert!(m.managed);
        assert_eq!(m.folder.as_deref(), Some(dir.trim()));
        assert_eq!(m.language.as_deref(), Some("nl"));
        assert_eq!(read(vars(&[("OPENAEC_MAP", "relative")])).folder, None);
        assert_eq!(read(vars(&[("OPENAEC_TAAL", "../x")])).language, None);
    }

    #[test]
    fn a_fixed_port_needs_a_real_secret() {
        let secret = "0123456789abcdef";
        assert_eq!(mcp(vars(&[("OPENAEC_MCP_POORT", "4100"), ("OPENAEC_MCP_GEHEIM", secret)])), Ok(Some((4100, secret.into()))));
        assert!(mcp(vars(&[("OPENAEC_MCP_POORT", "4100")])).is_err());
        assert!(mcp(vars(&[("OPENAEC_MCP_POORT", "4100"), ("OPENAEC_MCP_GEHEIM", "short")])).is_err());
        assert!(mcp(vars(&[("OPENAEC_MCP_POORT", "0"), ("OPENAEC_MCP_GEHEIM", secret)])).is_err());
    }
}
