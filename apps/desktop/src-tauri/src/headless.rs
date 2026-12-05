//! Headless use of the installed application, without opening a window.
//!
//! The headless core (`@openaec/geotechniek-core`: every calculation module, the reports, files,
//! projects, BRO, HTTP API and MCP server) ships with the application as the stand-alone program
//! `ogs` (a Node single executable application, see `scripts/build-ogs-exe.mjs`). Tauri installs it
//! next to the application binary (`bundle.externalBin`). This module forwards to it:
//!
//! - `open-geo-studio --headless <ogs command...>`: runs `ogs <command...>` and exits with its code;
//! - `open-geo-studio --mcp`: the MCP server of the core (`ogs mcp`), on stdio.
//!
//! The older Rust MCP server stays available as `--mcp-legacy`, and `--mcp` falls back to it (with a
//! note on stderr) when `ogs` is not installed, so existing client configurations keep working.
//! Nothing here creates a window or needs a display; it also runs on a server without one.

use std::path::{Path, PathBuf};
use std::process::{Command, ExitStatus, Stdio};

/// File name of the program next to the application binary.
pub const OGS_NAME: &str = if cfg!(windows) { "ogs.exe" } else { "ogs" };

/// Where `ogs` is: `OGS_BIN` when set, next to the application binary (installed app: Windows
/// install folder, macOS `Contents/MacOS`, Linux `/usr/bin` or the AppImage), otherwise on `PATH`.
pub fn ogs_path() -> Option<PathBuf> {
    if let Some(p) = std::env::var_os("OGS_BIN").map(PathBuf::from) {
        return p.is_file().then_some(p);
    }
    if let Some(p) = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.join(OGS_NAME)))
        .filter(|p| p.is_file())
    {
        return Some(p);
    }
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).map(|dir| dir.join(OGS_NAME)).find(|p| p.is_file())
}

/// The arguments after `--headless` (empty: the help of `ogs`).
pub fn headless_args(args: &[String]) -> Option<Vec<String>> {
    let at = args.iter().position(|a| a == "--headless")?;
    Some(args[at + 1..].to_vec())
}

/// Runs `ogs` with these arguments and the standard streams of this process; returns its exit code.
pub fn run_ogs(ogs: &Path, args: &[String]) -> std::io::Result<i32> {
    let (stdin, stdout, stderr) = stdio();
    let status: ExitStatus = Command::new(ogs)
        .args(args)
        .stdin(stdin)
        .stdout(stdout)
        .stderr(stderr)
        .env("OGS_LAUNCHED_BY", "open-geo-studio")
        .status()?;
    Ok(status.code().unwrap_or(1))
}

/// `--headless ...`: forward to `ogs` and exit with its code.
pub fn run_headless(args: Vec<String>) -> ! {
    let code = match ogs_path() {
        Some(ogs) => run_ogs(&ogs, &args).unwrap_or_else(|e| {
            eprintln!("open-geo-studio --headless: cannot start {}: {e}", ogs.display());
            1
        }),
        None => {
            eprintln!(
                "open-geo-studio --headless: the headless program `{OGS_NAME}` is not installed next to the application \
                 (or set OGS_BIN). It is part of the installers from release 2026.49; it is also available as a \
                 separate download (ogs-<version>-<platform>) on the release page."
            );
            127
        }
    };
    std::process::exit(code)
}

/// `--mcp`: the MCP server of the headless core; without `ogs` the older Rust server (`--mcp-legacy`).
pub fn run_mcp_core_or_legacy(legacy: impl FnOnce()) {
    match ogs_path() {
        Some(ogs) => {
            let code = run_ogs(&ogs, &["mcp".to_string()]).unwrap_or_else(|e| {
                eprintln!("open-geo-studio --mcp: cannot start {}: {e}", ogs.display());
                1
            });
            std::process::exit(code)
        }
        None => {
            eprintln!("open-geo-studio --mcp: `{OGS_NAME}` not found; starting the older MCP server (--mcp-legacy).");
            legacy()
        }
    }
}

/// Standard streams for the child. A Windows release build is a GUI program: started from a
/// terminal it has no standard streams of its own. Then it attaches to the console of the parent
/// and gives the child that console, so `open-geo-studio --headless ...` prints in the terminal.
/// When the streams are redirected (pipes of an MCP client, `> file`) they are passed on as they are.
#[cfg(windows)]
fn stdio() -> (Stdio, Stdio, Stdio) {
    use std::ffi::c_void;
    use std::fs::OpenOptions;
    #[link(name = "kernel32")]
    extern "system" {
        fn GetStdHandle(n: u32) -> *mut c_void;
        fn AttachConsole(pid: u32) -> i32;
    }
    const STD_INPUT: u32 = -10i32 as u32;
    const STD_OUTPUT: u32 = -11i32 as u32;
    const STD_ERROR: u32 = -12i32 as u32;
    const ATTACH_PARENT_PROCESS: u32 = u32::MAX;
    let missing = |n: u32| {
        let h = unsafe { GetStdHandle(n) };
        h.is_null() || h as isize == -1
    };
    let (no_in, no_out, no_err) = (missing(STD_INPUT), missing(STD_OUTPUT), missing(STD_ERROR));
    if !(no_in || no_out || no_err) {
        return (Stdio::inherit(), Stdio::inherit(), Stdio::inherit());
    }
    unsafe { AttachConsole(ATTACH_PARENT_PROCESS) };
    let console = |name: &str, write: bool, absent: bool| -> Stdio {
        if !absent {
            return Stdio::inherit();
        }
        OpenOptions::new()
            .read(!write)
            .write(write)
            .open(name)
            .map(Stdio::from)
            .unwrap_or_else(|_| Stdio::null())
    };
    (console("CONIN$", false, no_in), console("CONOUT$", true, no_out), console("CONOUT$", true, no_err))
}

#[cfg(not(windows))]
fn stdio() -> (Stdio, Stdio, Stdio) {
    (Stdio::inherit(), Stdio::inherit(), Stdio::inherit())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn headless_takes_everything_after_the_flag() {
        let a = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(headless_args(&a(&["app", "--headless", "compute", "x", "--mcp"])), Some(a(&["compute", "x", "--mcp"])));
        assert_eq!(headless_args(&a(&["app", "--headless"])), Some(vec![]));
        assert_eq!(headless_args(&a(&["app", "file.gef"])), None);
    }

    #[test]
    fn ogs_bin_overrides_the_search() {
        let dir = std::env::temp_dir().join(format!("ogs-headless-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let fake = dir.join(OGS_NAME);
        std::fs::write(&fake, b"").unwrap();
        std::env::set_var("OGS_BIN", &fake);
        assert_eq!(ogs_path(), Some(fake.clone()));
        std::env::set_var("OGS_BIN", dir.join("missing"));
        assert_eq!(ogs_path(), None);
        std::env::remove_var("OGS_BIN");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
