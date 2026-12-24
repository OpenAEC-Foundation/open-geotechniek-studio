// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
//! Who updates this app (issue #33): the OpenAEC launcher (the OpenAEC
//! Installer) when it keeps this very copy up to date, else the app itself.
//!
//! The rules:
//! - An app looks for its own updates. Only when [`check_installed`] says
//!   [`Route::Launcher`] does it leave that to the launcher.
//! - An app never starts the launcher by itself, not even in the background: an
//!   older one opens its window at every start of the app then. Only a person who
//!   chooses Update does, through [`hand_over`].
//! - "Unknown" is not "up to date". No file, an old file, or a copy the launcher
//!   does not know (portable, .deb, another folder): [`Route::Own`].
//!
//! This file only uses std, serde and serde_json, so it is shared as is: the
//! native apps get it through `openaec_ui::design::update`, the Tauri apps as
//! `openaec_update_core.rs` beside `kit/shared/tauri/openaec_update.rs`
//! (`scripts/take_over.py`). The launcher writes the file; it copies this one with
//! `scripts/sync-openaec.mjs` in openaec-installer. Change the contract here.
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// The argument with which an app opens the launcher on its own update.
pub const INSTALLER_ARGUMENT: &str = "--update";

/// The first version of the status file that says what the launcher can update.
/// A launcher that writes an older one does not reopen the app either.
pub const STATUS_VERSION: u32 = 2;

/// A check older than this no longer counts; the app looks for itself again. The
/// launcher checks four times a day while it runs.
pub const STALE_AFTER: Duration = Duration::from_secs(24 * 60 * 60);

/// The status file the launcher writes. Only installed apps are in it.
///
/// ```json
/// {
///   "version": 2,
///   "checked": "2026-12-23T08:00:00Z",
///   "installer": "C:\\Users\\nino\\AppData\\Local\\OpenAEC Installer\\openaec-installer.exe",
///   "apps": {
///     "open-calc-studio": {
///       "latest": "2026.52.1",
///       "page_url": "https://github.com/OpenAEC-Foundation/open-calc-studio/releases/tag/v2026.52.1",
///       "checked_at": 1798012800,
///       "copies": ["C:\\Users\\nino\\AppData\\Local\\Open Calc Studio\\open-calc-studio.exe"]
///     }
///   }
/// }
/// ```
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct StatusFile {
    #[serde(default)]
    pub version: u32,
    /// The launcher's own executable.
    #[serde(default)]
    pub installer: Option<PathBuf>,
    #[serde(default)]
    pub apps: BTreeMap<String, AppStatus>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct AppStatus {
    pub latest: String,
    #[serde(default)]
    pub page_url: Option<String>,
    /// When the launcher last really fetched this version, in seconds since 1970.
    #[serde(default)]
    pub checked_at: u64,
    /// The executables the launcher can update.
    #[serde(default)]
    pub copies: Vec<PathBuf>,
}

/// A newer version that is ready for this app.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Available {
    /// The app's catalogue id in the launcher, such as `open-calc-studio`.
    pub app: String,
    pub current: String,
    pub latest: String,
    pub page_url: Option<String>,
    pub installer: PathBuf,
}

/// Who updates this copy of the app.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "via", rename_all = "lowercase")]
pub enum Route {
    /// The launcher does. `update` is the newer version, or `None` when this
    /// copy is up to date.
    Launcher { update: Option<Available> },
    /// The app does, with its own updater, as on a computer without the launcher.
    Own,
}

/// Where the launcher writes its status file.
pub fn status_path() -> Option<PathBuf> {
    let base = if cfg!(windows) {
        std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("OpenAEC"))
    } else if cfg!(target_os = "macos") {
        std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Library/Application Support/OpenAEC"))
    } else {
        std::env::var_os("XDG_STATE_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/state")))
            .map(|d| d.join("openaec"))
    };
    base.map(|b| b.join("installer").join("updates.json"))
}

pub fn read_status(path: &Path) -> Result<StatusFile, String> {
    let text = std::fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

/// Who updates the running copy of `app`, by the launcher's status file. It reads
/// one small file, so ask again whenever it matters.
pub fn check_installed(app: &str, current: &str) -> Route {
    let status = status_path().and_then(|path| read_status(&path).ok());
    match (status, own_program()) {
        (Some(status), Some(program)) if status.installer.as_deref().is_some_and(is_launcher) => route(&status, app, current, &program, SystemTime::now()),
        _ => Route::Own,
    }
}

/// [`check_installed`] for the copy at `program`, at the time `now`.
pub fn route(status: &StatusFile, app: &str, current: &str, program: &Path, now: SystemTime) -> Route {
    let (Some(installer), Some(entry)) = (&status.installer, status.apps.get(app)) else { return Route::Own };
    let checked = UNIX_EPOCH + Duration::from_secs(entry.checked_at);
    let stale = now.duration_since(checked).is_ok_and(|age| age > STALE_AFTER);
    if status.version < STATUS_VERSION || stale || !entry.copies.iter().any(|copy| same_file(copy, program)) {
        return Route::Own;
    }
    let update = (compare(&entry.latest, current) == Ordering::Greater).then(|| Available {
        app: app.to_string(),
        current: current.to_string(),
        latest: entry.latest.clone(),
        page_url: entry.page_url.clone(),
        installer: installer.clone(),
    });
    Route::Launcher { update }
}

/// Compares versions such as `2026.44.1`, `v1.10.0` or `2026.43.0-beta`: the
/// numbers part by part, and a version with a suffix before the same version
/// without one.
pub fn compare(a: &str, b: &str) -> Ordering {
    fn parts(v: &str) -> (Vec<u64>, bool) {
        let v = v.trim().trim_start_matches(['v', 'V']);
        let (core, suffix) = v.split_once(['-', '+']).map_or((v, false), |(core, _)| (core, true));
        (core.split('.').map(|p| p.chars().take_while(char::is_ascii_digit).collect::<String>().parse().unwrap_or(0)).collect(), suffix)
    }
    let ((mut na, sa), (mut nb, sb)) = (parts(a), parts(b));
    let len = na.len().max(nb.len());
    na.resize(len, 0);
    nb.resize(len, 0);
    na.cmp(&nb).then(sb.cmp(&sa))
}

/// Hands the update to the launcher. It downloads the new version, waits until
/// this app is closed, updates it and opens it again, also when the update fails.
///
/// Call it only when a person chose Update and the close plan is done: all work
/// saved, or thrown away on purpose. Close the app after `Ok`. After an `Err` the
/// launcher did not start: stay open.
pub fn hand_over(available: &Available) -> Result<(), String> {
    if !is_launcher(&available.installer) {
        return Err("The OpenAEC Installer is no longer on this computer.".into());
    }
    let mut command = std::process::Command::new(&available.installer);
    command.arg(INSTALLER_ARGUMENT).arg(&available.app);
    // The launcher outlives this app, and is not part of its AppImage.
    for name in ["APPIMAGE", "APPDIR", "ARGV0", "LD_LIBRARY_PATH"] {
        command.env_remove(name);
    }
    let null = std::process::Stdio::null;
    command.stdin(null()).stdout(null()).stderr(null());
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);
    command.spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// The path in the status file is only run when it is a program called OpenAEC
/// Installer.
fn is_launcher(path: &Path) -> bool {
    let name: String = path.file_name().map(|n| n.to_string_lossy().chars().filter(char::is_ascii_alphanumeric).collect()).unwrap_or_default();
    path.is_absolute() && path.is_file() && name.to_ascii_lowercase().starts_with("openaecinstaller")
}

/// The program people start: the AppImage itself when this runs from one.
fn own_program() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let var = |name| std::env::var_os(name).map(PathBuf::from);
    match (var("APPIMAGE"), var("APPDIR")) {
        (Some(image), Some(dir)) if exe.starts_with(&dir) => Some(image),
        _ => Some(exe),
    }
}

fn same_file(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_compare_part_by_part() {
        assert_eq!(compare("2026.44.1", "2026.43.9"), Ordering::Greater);
        assert_eq!(compare("v1.10.0", "1.9.3"), Ordering::Greater);
        assert_eq!(compare("2026.43", "2026.43.0"), Ordering::Equal);
        assert_eq!(compare("2026.43.0-beta", "2026.43.0"), Ordering::Less);
        assert_eq!(compare("0.4.0", "0.4.0"), Ordering::Equal);
    }

    const NOW: u64 = 1_798_012_800;

    /// A status file that lists this test program as Open Calc Studio.
    fn status(version: u32, checked_at: u64) -> StatusFile {
        let copies = vec![std::env::current_exe().expect("own path")];
        let json = serde_json::json!({
            "version": version,
            "checked": "2026-12-23T08:00:00Z",
            "installer": "/opt/openaec-installer",
            "apps": { "open-calc-studio": { "latest": "2026.52.1", "checked_at": checked_at, "copies": copies, "later": 1 } },
        });
        serde_json::from_value(json).expect("status")
    }

    fn ask(status: &StatusFile, current: &str) -> Route {
        route(status, "open-calc-studio", current, &std::env::current_exe().expect("own path"), UNIX_EPOCH + Duration::from_secs(NOW))
    }

    #[test]
    fn the_launcher_updates_a_copy_it_knows() {
        let Route::Launcher { update: Some(update) } = ask(&status(2, NOW - 60), "2026.51.0") else { panic!("an update") };
        assert_eq!((update.latest.as_str(), update.installer.as_path()), ("2026.52.1", Path::new("/opt/openaec-installer")));
        assert_eq!(ask(&status(2, NOW - 60), "2026.52.1"), Route::Launcher { update: None });
    }

    #[test]
    fn in_every_other_case_the_app_updates_itself() {
        assert_eq!(ask(&status(1, NOW - 60), "2026.51.0"), Route::Own, "a launcher from before this contract");
        assert_eq!(ask(&status(2, NOW - 25 * 60 * 60), "2026.51.0"), Route::Own, "the check is too old");
        assert_eq!(ask(&StatusFile::default(), "2026.51.0"), Route::Own, "not in the file");
        let elsewhere = route(&status(2, NOW - 60), "open-calc-studio", "2026.51.0", Path::new("/portable/calc"), UNIX_EPOCH + Duration::from_secs(NOW));
        assert_eq!(elsewhere, Route::Own, "a copy the launcher does not know");
        // A file from before this contract still reads.
        assert!(serde_json::from_str::<StatusFile>(r#"{"checked":"x","installer":"/i","apps":{"a":{"latest":"1"}}}"#).is_ok());
    }

    #[test]
    fn only_the_openaec_installer_is_started() {
        let other = std::env::current_exe().expect("own path");
        let update = Available { app: "open-calc-studio".into(), current: "1".into(), latest: "2".into(), page_url: None, installer: other };
        assert!(hand_over(&update).is_err());
        assert!(hand_over(&Available { installer: "/gone/openaec-installer".into(), ..update }).is_err());
    }

    #[test]
    fn a_frontend_reads_who_updates() {
        assert_eq!(serde_json::to_value(Route::Own).expect("json"), serde_json::json!({ "via": "own" }));
        assert_eq!(serde_json::to_value(Route::Launcher { update: None }).expect("json"), serde_json::json!({ "via": "launcher", "update": null }));
    }
}
