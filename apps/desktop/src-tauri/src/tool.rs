//! What this tool is for the command line, assistants and the API (openaec/GIDS.md). What the commands do is in
//! src/module, in TypeScript.
use crate::commands::bro_api;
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

/// What the tool does in Rust, for `host.call(name, input)` in the module: in the app and without a window. Both are JSON.
pub fn call(name: &str, input: &str) -> Result<String, String> {
    let input: serde_json::Value = serde_json::from_str(input).map_err(|e| e.to_string())?;
    let id = input["id"].as_str().unwrap_or_default().to_owned();
    // The number goes into an address, so nothing else may be in it.
    if !id.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return Err(format!("{id} is not a BRO number."));
    }
    let xml = match name {
        "bro.cpt" => wait(async move { bro_api::fetch_bro_cpt_core(&id).await }),
        "bro.bore" => wait(async move { bro_api::fetch_bro_bore_core(&id).await }),
        _ => Err(format!("There is no {name} in Rust.")),
    }?;
    serde_json::to_string(&xml).map_err(|e| e.to_string())
}

/// On a thread of its own, because whoever asks may be in a runtime already.
fn wait<T: Send + 'static>(work: impl std::future::Future<Output = Result<T, String>> + Send + 'static) -> Result<T, String> {
    std::thread::spawn(move || tokio::runtime::Builder::new_current_thread().enable_all().build().map_err(|e| e.to_string())?.block_on(work))
        .join()
        .unwrap_or_else(|_| Err("The request stopped halfway.".into()))
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_a_number_goes_into_an_address() {
        assert!(super::call("bro.cpt", r#"{"id":"../secret"}"#).unwrap_err().contains("not a BRO number"));
        assert!(super::call("something", r#"{"id":"CPT1"}"#).unwrap_err().contains("There is no"));
    }
}
