//! What this tool is for the command line, assistants and the API (openaec/GIDS.md). What the commands do is in
//! src/module, in TypeScript.
use openaec_command::{cli::Tool, Command, Folders, Host};

pub const APP: &str = "geo";

/// The same list as the screen has.
pub fn commands() -> Vec<Command> {
    serde_json::from_str(include_str!("../../src/module/commands.json")).expect("src/module/commands.json is a list of commands")
}

/// `headless` is a session without a window; only the program next to the app has one (src/bin).
pub fn tool(headless: fn(Folders, Option<&str>) -> Result<Box<dyn Host>, String>) -> Tool {
    Tool { app: APP, name: "Open Geotechniek Studio", version: env!("CARGO_PKG_VERSION"), commands: commands(), headless, program: &["open-geo-studio"] }
}

/// What the tool does in Rust, such as its calculation, for `host.call(name, input)` in the module: in the app and without
/// a window. Both are JSON.
pub fn call(name: &str, _input: &str) -> Result<String, String> {
    Err(format!("There is no {name} in Rust."))
}
