// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
//! The way in for AI assistants and scripts in the open app, and the files of its document. A command goes to the web view
//! as an event, which carries it out like a click on the button and answers with `agent_reply` (src/openaec-kit/agent.ts).
//! What the tool is, is in tool.rs.
use crate::tool::{commands, tool, APP};
use base64::{engine::general_purpose::STANDARD, Engine};
use openaec_command::link::{Choice, Front, Request, Server, Settings, CONTINUE};
use openaec_command::{check, cli, find, Folders};
use openaec_file::{Opened, Saved};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, State};

type Waiting = Arc<Mutex<HashMap<u64, Request>>>;

#[derive(Default)]
pub struct AgentState {
    link: Mutex<Option<Server>>,
    /// The commands that the web view is carrying out.
    waiting: Waiting,
}

impl AgentState {
    /// The app closes: nobody comes in any more.
    pub fn stop(&self) {
        lock(&self.link).take();
    }
}

fn lock<T>(of: &Mutex<T>) -> MutexGuard<'_, T> {
    of.lock().unwrap_or_else(|e| e.into_inner())
}

fn dir() -> Result<PathBuf, String> {
    openaec_command::settings_dir(APP).ok_or_else(|| "There is no settings folder.".into())
}

fn folders() -> Result<Folders, String> {
    Ok(Choice::now(&dir()?).settings.folders())
}

/// Open the link for assistants; it looks itself whether they may come in. The web view calls this once it listens; a
/// page that loaded again starts over, and what the old page was doing gets an error.
#[tauri::command]
pub fn agent_start(app: AppHandle, state: State<'_, AgentState>) -> Result<(), String> {
    /// Numbers are never used twice, so an answer of an old page goes nowhere.
    static TICKET: AtomicU64 = AtomicU64::new(0);
    let mut link = lock(&state.link);
    *link = None;
    lock(&state.waiting).clear();
    let (waiting, commands) = (state.waiting.clone(), commands());
    let version = app.package_info().version.to_string();
    let server = Server::start(&dir()?, &version, move |request| {
        let known = request.command == CONTINUE;
        if let Err(error) = if known { Ok(()) } else { find(&commands, &request.command).and_then(|command| check(command, &request.params)) } {
            return request.answer(Err(error));
        }
        let ticket = TICKET.fetch_add(1, Ordering::Relaxed);
        let event = json!({ "ticket": ticket, "command": request.command, "params": request.params });
        lock(&waiting).insert(ticket, request);
        if let Err(error) = app.emit("agent-command", event) {
            if let Some(request) = lock(&waiting).remove(&ticket) {
                request.answer(Err(error.to_string()));
            }
        }
    });
    *link = Some(server.map_err(|e| e.to_string())?);
    Ok(())
}

#[tauri::command]
pub fn agent_reply(ticket: u64, ok: Option<Value>, error: Option<String>, state: State<'_, AgentState>) {
    let request = lock(&state.waiting).remove(&ticket);
    if let Some(request) = request {
        request.answer(error.map_or_else(|| Ok(ok.unwrap_or_default()), Err));
    }
}

/// Which document is in front: an assistant goes on in it when the app closes.
#[tauri::command]
pub fn agent_front(front: Front, state: State<'_, AgentState>) -> Result<(), String> {
    lock(&state.link).as_ref().map_or(Ok(()), |link| link.front(&front)).map_err(|e| e.to_string())
}

/// What the window "Verbinden met AI" shows.
#[derive(Serialize)]
pub struct AgentInfo {
    #[serde(flatten)]
    choice: Choice,
    /// The line for an assistant that connects itself, and the block for the settings of a client.
    connect: String,
    json: String,
}

#[tauri::command]
pub fn agent_info() -> Result<AgentInfo, String> {
    let (program, args) = cli::registration(&tool(|_, _| Err("Only the program next to the app works without a window.".into())));
    let (connect, json) = cli::registration_texts(&format!("openaec-{APP}"), &program, &args);
    Ok(AgentInfo { choice: Choice::now(&dir()?), connect, json })
}

/// Keep what the person chose, unless the launcher decides. An assistant has no command for this.
#[tauri::command]
pub fn agent_settings(settings: Settings) -> Result<(), String> {
    let dir = dir()?;
    if Choice::now(&dir).launcher { Err("The OpenAEC launcher decides this.".into()) } else { settings.save(&dir) }
}

#[tauri::command]
pub fn agent_folders() -> Result<Value, String> {
    let folders = folders()?;
    Ok(json!({ "read": folders.read, "write": folders.write }))
}

fn reading(path: &str, assistant: bool) -> Result<PathBuf, String> {
    if assistant { folders()?.reading(path) } else { Ok(path.into()) }
}

/// The document in a file, as [`openaec_file::read`] gives it. A person chose the file on the screen, so it may be anywhere.
#[tauri::command(async)]
pub fn document_read(path: String, assistant: bool) -> Result<String, String> {
    let path = reading(&path, assistant)?;
    openaec_file::read(&path).map_err(|e| format!("{}: {e}", path.display()))
}

#[derive(Serialize)]
pub struct Done {
    path: PathBuf,
    #[serde(flatten)]
    saved: Saved,
}

/// Save the document, with what someone else put in the file.
#[tauri::command(async)]
pub fn document_save(path: String, opened: Option<Opened>, ours: String, separate: Vec<String>, overwrite: bool, chosen: bool, assistant: bool) -> Result<Done, String> {
    let path = PathBuf::from(path);
    let own = opened.as_ref().is_some_and(|o| openaec_file::same(&o.path, &path));
    // A person opened that file to change it, so an assistant may save it too. One it opened itself has to be in its folder.
    let path = if !assistant || (own && chosen) {
        path
    } else if own {
        let kind = path.extension().unwrap_or_default().to_string_lossy().into_owned();
        folders()?.writing(&path.display().to_string(), &kind, true)?
    } else {
        let path = if path.extension().is_some() { path } else { path.with_extension(openaec_file::IFCX) };
        folders()?.writing(&path.display().to_string(), openaec_file::IFCX, overwrite)?
    };
    let separate: Vec<&str> = separate.iter().map(String::as_str).collect();
    let saved = openaec_file::save(&path, opened.as_ref(), ours, &separate, overwrite).map_err(|e| e.to_string())?;
    Ok(Done { path, saved })
}

#[tauri::command(async)]
pub fn host_read(path: String, assistant: bool) -> Result<String, String> {
    let path = reading(&path, assistant)?;
    std::fs::read(&path).map(|data| STANDARD.encode(data)).map_err(|e| format!("{}: {e}", path.display()))
}

#[tauri::command(async)]
pub fn host_write(path: String, kind: String, data: String, overwrite: bool, assistant: bool, open: Vec<PathBuf>) -> Result<String, String> {
    if open.iter().any(|open| openaec_file::same(open, Path::new(&path))) {
        return Err(format!("{path} is open here. Save it with file.save, or choose another name."));
    }
    let bytes = STANDARD.decode(data).map_err(|e| e.to_string())?;
    let path = if assistant { folders()?.writing(&path, &kind, overwrite)? } else { Path::new(&path).to_path_buf() };
    std::fs::write(&path, bytes).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(path.display().to_string())
}

/// What the tool does in Rust, for its module (`host.call` in src/openaec-kit/host.ts).
#[tauri::command(async)]
pub fn host_call(name: String, input: String) -> Result<String, String> {
    crate::tool::call(&name, &input)
}
