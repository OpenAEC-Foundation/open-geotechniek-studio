//! An OpenAEC tool without a window (docs/opdrachten.md), for its command line, its MCP server and its API.
//!
//! A tool brings a [`Module`]: what its own commands do to its document. [`Session`] does the rest, the same for every
//! tool: opening, saving, undo, the folders an assistant may use, and that nothing is lost (docs/ifcx.md). The module is
//! Rust, or a bundle of the TypeScript of the tool ([`js`]).
//!
//! The open app uses [`save`] for its files too, so there is one way to write a file.
#[cfg(feature = "js")]
pub mod js;

pub use openaec_file::{self as file, save, Opened, Saved, IFCX};
use openaec_command::{check, find, link::Window, settings_dir, Command, Folders, Host};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

/// The document of a tool and what its commands do to it. It knows no window and no files of its own.
pub trait Module {
    /// Start an empty document.
    fn create(&mut self) -> Result<(), String>;
    /// Take the document out of the text of a file. `kind` is its extension in small letters: `ifcx`, or an older format
    /// of the tool; one that is not text comes as `data:;base64,…`. An error leaves the document as it was. A file that is not understood is an error, not an empty document.
    fn open(&mut self, text: &str, kind: &str) -> Result<(), String>;
    /// The document as the text of a file of this kind, with only what the tool itself knows. The same document always
    /// gives the same text: no date of now, no new ids. An `.ifcx` has the definitions of the tool's own terms in `schemas`.
    fn write(&mut self, kind: &str) -> Result<String, String>;
    /// Carry out one of the tool's own commands. It succeeds, or it changes nothing.
    fn run(&mut self, id: &str, params: &Value, folders: &Folders) -> Result<Value, String>;
    /// Attributes whose fields say something each by itself, such as the name and the client of a project: two people may
    /// change one of them each.
    fn separate(&self) -> Vec<String> {
        Vec::new()
    }
}

/// The most text that undo keeps.
const UNDO: usize = 256 << 20;

/// One document in memory. It carries out `file.*`, `edit.undo`, `edit.redo` and `app.folders` itself; everything else
/// goes to the module. To `document.inspect` it adds `path` and `unsaved`.
pub struct Session {
    app: &'static str,
    commands: Vec<Command>,
    module: Box<dyn Module>,
    folders: Folders,
    path: Option<PathBuf>,
    /// The file the person started with: it may be saved, also outside the folders.
    given: Option<PathBuf>,
    opened: Option<Opened>,
    /// The document as it is now, as it was saved, and what can be taken back.
    now: String,
    saved: String,
    undo: Vec<String>,
    redo: Vec<String>,
}

impl Session {
    /// An empty document, or `file`, which the person named and may be anywhere.
    pub fn new(app: &'static str, commands: Vec<Command>, module: Box<dyn Module>, folders: Folders, file: Option<&str>) -> Result<Self, String> {
        let mut session = Self { app, commands, module, folders: Folders::everywhere(), path: None, given: None, opened: None, now: String::new(), saved: String::new(), undo: Vec::new(), redo: Vec::new() };
        match file {
            Some(file) => _ = session.open(file)?,
            None => session.create()?,
        }
        session.given = session.path.clone();
        session.folders = folders.naming(session.path.clone());
        Ok(session)
    }

    fn create(&mut self) -> Result<(), String> {
        self.module.create()?;
        let now = self.module.write(IFCX)?;
        self.opened = None;
        self.shown(None, now);
        Ok(())
    }

    /// The module has another document: from here on it is not changed, and there is nothing to take back.
    fn shown(&mut self, path: Option<PathBuf>, now: String) {
        self.saved = now.clone();
        self.now = now;
        self.path = path;
        self.undo.clear();
        self.redo.clear();
    }

    fn may_drop(&self, params: &Value) -> Result<(), String> {
        if self.now != self.saved && params["discard"] != true {
            return Err("The document has unsaved changes. Save it first, or pass discard: true.".into());
        }
        Ok(())
    }

    fn open(&mut self, path: &str) -> Result<Value, String> {
        let path = self.folders.reading(path)?;
        let text = file::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
        let kind = kind(&path);
        let read = self.module.open(&text, &kind).and_then(|()| Ok((self.module.write(&kind)?, self.module.write(IFCX)?)));
        let base = match read {
            Ok((base, now)) => {
                self.shown(Some(path.clone()), now);
                base
            }
            Err(why) => {
                self.put_back();
                return Err(format!("{}: {why}", path.display()));
            }
        };
        self.opened = Some(Opened::new(&path, text, base));
        Ok(json!({ "path": path }))
    }

    /// Something went wrong halfway: the module gets the document again as it was.
    fn put_back(&mut self) {
        if !self.now.is_empty() {
            // It wrote this text itself. Why it failed before says more than why it would fail now.
            _ = self.module.open(&self.now, IFCX);
        }
    }

    /// The file of the document, to write it again.
    fn own(&self, path: &Path) -> Result<PathBuf, String> {
        if self.given.as_deref() == Some(path) { Ok(path.into()) } else { self.folders.writing(&path.display().to_string(), &kind(path), true) }
    }

    fn save(&mut self, params: &Value) -> Result<Value, String> {
        let overwrite = params["overwrite"] == true;
        let path = match (params["path"].as_str(), &self.path) {
            (Some(path), Some(own)) if file::same(Path::new(path), own) => self.own(own)?,
            (Some(path), _) => {
                let path = if Path::new(path).extension().is_some() { path.to_string() } else { format!("{path}.{IFCX}") };
                self.folders.writing(&path, IFCX, overwrite)?
            }
            (None, Some(own)) => self.own(own)?,
            (None, None) => return Err("path is needed: this document has no file yet.".into()),
        };
        // The person would lose it, or the app would write over this.
        if self.open_in_app(&path) {
            return Err(format!("{} is open in the app. Change it there (send, or MCP without --headless), or close it first.", path.display()));
        }
        let ours = self.module.write(&kind(&path))?;
        let own = self.opened.as_ref().is_some_and(|o| file::same(&o.path, &path));
        let separate = self.module.separate();
        let separate: Vec<&str> = separate.iter().map(String::as_str).collect();
        let saved = save(&path, self.opened.as_ref(), ours, &separate, overwrite).map_err(|why| if own && why.clash { format!("{why} (overwrite: true replaces what is there now.)") } else { why.to_string() })?;
        self.opened = Some(saved.opened);
        self.saved = self.now.clone();
        self.path = Some(path.clone());
        let mut answer = json!({ "path": path });
        if saved.merged {
            answer["merged"] = "Someone else changed this file too. That is kept in it; open the file again to see it.".into();
        }
        Ok(answer)
    }

    /// Whether the open app has this file: it says which files are open.
    fn open_in_app(&self, path: &Path) -> bool {
        let apps = settings_dir(self.app).into_iter().flat_map(|dir| Window::all(&dir));
        apps.filter_map(|mut app| app.execute("document.inspect", &json!({})).ok()).any(|seen| seen["files"].as_array().into_iter().flatten().filter_map(Value::as_str).any(|p| file::same(Path::new(p), path)))
    }

    fn take_back(&mut self, again: bool) -> Result<Value, String> {
        let (from, to) = if again { (&mut self.redo, &mut self.undo) } else { (&mut self.undo, &mut self.redo) };
        let before = from.pop().ok_or(if again { "There is nothing to do again." } else { "There is nothing to take back." })?;
        if let Err(why) = self.module.open(&before, IFCX) {
            from.push(before);
            return Err(why);
        }
        to.push(std::mem::replace(&mut self.now, before));
        Ok(Value::Null)
    }

    fn change(&mut self, id: &str, params: &Value) -> Result<Value, String> {
        let done = self.module.run(id, params, &self.folders).and_then(|answer| Ok((answer, self.module.write(IFCX)?)));
        let (answer, now) = match done {
            Ok(done) => done,
            Err(why) => {
                // A command that fails changes nothing, also when the module got halfway.
                self.put_back();
                return Err(why);
            }
        };
        if now != self.now {
            self.undo.push(std::mem::replace(&mut self.now, now));
            self.redo.clear();
            let mut size: usize = self.undo.iter().map(String::len).sum();
            while size > UNDO && self.undo.len() > 1 {
                size -= self.undo.remove(0).len();
            }
        }
        Ok(answer)
    }
}

fn kind(path: &Path) -> String {
    path.extension().unwrap_or_default().to_string_lossy().to_lowercase()
}

/// The most text that goes to the app when it opens. The link takes lines of 256 MB, and text grows in JSON.
const KEPT: usize = 100 << 20;

impl Host for Session {
    fn kept(&self) -> Option<Value> {
        let size = |texts: &[String]| texts.iter().map(String::len).sum::<usize>();
        let own = self.now.len() + self.saved.len() + self.opened.as_ref().map_or(0, |o| o.text.len() + o.base.len());
        let mut kept = json!({ "path": self.path, "opened": self.opened, "chosen": self.path.is_some() && self.given == self.path, "now": self.now, "saved": self.saved });
        if own + size(&self.undo) + size(&self.redo) <= KEPT {
            (kept["undo"], kept["redo"]) = (json!(self.undo), json!(self.redo));
        }
        (own <= KEPT).then_some(kept)
    }

    fn execute(&mut self, id: &str, params: &Value) -> Result<Value, String> {
        let command = find(&self.commands, id)?;
        check(command, params)?;
        if command.needs_app {
            return Err(format!("{id} works on the screen, so it needs the open app. This session has no window."));
        }
        let changes = command.changes;
        let path = || params["path"].as_str().ok_or_else(|| "path is needed: there is no window to choose a file in.".to_string());
        match id {
            "file.new" | "file.close" => self.may_drop(params).and_then(|()| self.create()).map(|()| Value::Null),
            "file.open" => self.may_drop(params).and_then(|()| self.open(path()?)),
            "file.save" => self.save(params),
            "file.saveAs" => path().and_then(|_| self.save(params)),
            "edit.undo" => self.take_back(false),
            "edit.redo" => self.take_back(true),
            "app.folders" => Ok(json!({ "read": self.folders.read, "write": self.folders.write })),
            _ if changes => self.change(id, params),
            _ => {
                let mut answer = self.module.run(id, params, &self.folders)?;
                if id == "document.inspect" && answer.is_object() {
                    (answer["path"], answer["unsaved"]) = (json!(self.path), json!(self.now != self.saved));
                }
                Ok(answer)
            }
        }
    }
}
