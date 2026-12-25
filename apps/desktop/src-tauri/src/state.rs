//! Shared application state for Tauri commands.

use std::collections::HashMap;
use std::sync::Mutex;
use cpt_core::Cpt;

#[derive(Default)]
pub struct AppState {
    pub cpts: Mutex<HashMap<String, Cpt>>,
    /// Full source snapshots; the older typed calculation model is a view only.
    pub cpt_snapshots: Mutex<HashMap<String, serde_json::Value>>,
}
