//! The command line, the MCP server and the API (openaec/GIDS.md): a program next to the app, because an app with a window has
//! no console on Windows. Tauri puts every program in this folder in the installer.
use open_geo_studio_lib::tool;
use openaec_command::{Folders, Host};
use openaec_session::{js::Script, Session};

/// src/module/module.ts and all it imports, bundled by build.rs (openaec_bundle.rs).
const MODULE: &str = include_str!(concat!(env!("OUT_DIR"), "/module.js"));

fn session(folders: Folders, file: Option<&str>) -> Result<Box<dyn Host>, String> {
    Ok(Box::new(Session::new(tool::APP, tool::commands(), Box::new(Script::new(MODULE, tool::call)?), folders, file)?))
}

fn main() {
    std::process::exit(openaec_command::cli::main(&tool::tool(session), std::env::args().skip(1)))
}
