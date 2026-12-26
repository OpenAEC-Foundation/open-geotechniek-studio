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
use openaec_command::{check, find, link, Command, Folders, Front, Host};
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

/// The documents in memory: one, or a tab for each when the tool has the command `document.select`, as its app has then. It
/// carries out `file.*`, `edit.undo`, `edit.redo`, `document.select` and `app.folders` itself; everything else goes to the
/// module. To `document.inspect` it adds `path`, `unsaved` and what is open.
pub struct Session {
    app: &'static str,
    commands: Vec<Command>,
    tabs: bool,
    /// It has the document in front.
    module: Box<dyn Module>,
    folders: Folders,
    /// The files the person named or opened: they may be saved, also outside the folders.
    given: Vec<PathBuf>,
    /// At least one; the others wait here as the text of an `.ifcx`.
    docs: Vec<Doc>,
    front: usize,
}

#[derive(Default)]
struct Doc {
    path: Option<PathBuf>,
    opened: Option<Opened>,
    /// The document as it is now, as it was saved, and what can be taken back.
    now: String,
    saved: String,
    undo: Vec<String>,
    redo: Vec<String>,
    /// The higher, the later it was in front.
    seen: u64,
}

impl Doc {
    fn unsaved(&self) -> bool {
        self.now != self.saved
    }

    /// New, and nobody did anything in it.
    fn untouched(&self) -> bool {
        self.path.is_none() && !self.unsaved() && self.undo.is_empty() && self.redo.is_empty()
    }
}

impl Session {
    /// An empty document, or `file`, which the person named and may be anywhere.
    pub fn new(app: &'static str, commands: Vec<Command>, module: Box<dyn Module>, folders: Folders, file: Option<&str>) -> Result<Self, String> {
        let tabs = commands.iter().any(|c| c.id == "document.select");
        let mut session = Self { app, commands, tabs, module, folders: Folders::everywhere(), given: Vec::new(), docs: vec![Doc::default()], front: 0 };
        match file {
            Some(file) => _ = session.open(file)?,
            None => session.create()?,
        }
        session.given.extend(session.doc().path.clone());
        session.allow(folders);
        Ok(session)
    }

    fn doc(&self) -> &Doc {
        &self.docs[self.front]
    }

    /// Where a document that is opened goes: beside the others, or in the place of a new one that nobody touched.
    fn place(&self) -> usize {
        if !self.tabs || self.doc().untouched() { self.front } else { self.docs.len() }
    }

    fn put(&mut self, place: usize, doc: Doc) {
        if place == self.docs.len() { self.docs.push(doc) } else { self.docs[place] = doc }
        self.to_front(place);
    }

    fn to_front(&mut self, place: usize) {
        self.docs[place].seen = self.docs.iter().map(|doc| doc.seen).max().unwrap_or(0) + 1;
        self.front = place;
    }

    /// What a command of the module may read and write.
    fn reach(&self) -> Folders {
        self.folders.except(self.docs.iter().filter_map(|doc| doc.path.clone()))
    }

    fn create(&mut self) -> Result<(), String> {
        let now = match self.module.create().and_then(|()| self.module.write(IFCX)) {
            Ok(now) => now,
            Err(why) => {
                self.put_back();
                return Err(why);
            }
        };
        let place = if self.tabs && !self.doc().now.is_empty() { self.docs.len() } else { self.front };
        self.put(place, Doc { saved: now.clone(), now, ..Doc::default() });
        Ok(())
    }

    fn close(&mut self) -> Result<(), String> {
        if self.docs.len() == 1 {
            self.docs[0] = Doc::default();
            return self.create();
        }
        // The one that was in front before this one, as in the app.
        let next = (0..self.docs.len()).filter(|&place| place != self.front).max_by_key(|&place| self.docs[place].seen).unwrap_or(0);
        let closed = self.front;
        self.show(next)?;
        self.docs.remove(closed);
        self.front -= usize::from(self.front > closed);
        Ok(())
    }

    /// Bring this document to the front.
    fn show(&mut self, place: usize) -> Result<(), String> {
        let doc = self.docs.get(place).ok_or("There is no tab at this place. document.inspect gives them in documents.")?;
        if place != self.front {
            if let Err(why) = self.module.open(&doc.now, IFCX) {
                self.put_back();
                return Err(why);
            }
            self.to_front(place);
        }
        Ok(())
    }

    fn may_drop(&self, params: &Value) -> Result<(), String> {
        if self.doc().unsaved() && params["discard"] != true {
            return Err("The document has unsaved changes. Save it first, or pass discard: true.".into());
        }
        Ok(())
    }

    fn place_of(&self, path: &Path) -> Option<usize> {
        self.docs.iter().position(|doc| doc.path.as_ref().is_some_and(|own| file::same(own, path)))
    }

    fn open(&mut self, path: &str) -> Result<Value, String> {
        let path = self.folders.reading(path)?;
        let there = self.place_of(&path).filter(|_| self.tabs);
        if let Some(there) = there.filter(|there| self.docs[*there].unsaved()) {
            self.show(there)?;
            return Ok(json!({ "path": path }));
        }
        let text = file::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
        let kind = kind(&path);
        match self.module.open(file::plain(&text), &kind).and_then(|()| Ok((self.module.write(&kind)?, self.module.write(IFCX)?))) {
            Ok((base, now)) => {
                // Opened already and nothing changed here: read it again, for what someone else did.
                let place = there.unwrap_or_else(|| self.place());
                self.put(place, Doc { opened: Some(Opened::new(&path, text, base)), path: Some(path.clone()), saved: now.clone(), now, ..Doc::default() });
                Ok(json!({ "path": path }))
            }
            Err(why) => {
                self.put_back();
                Err(format!("{}: {why}", path.display()))
            }
        }
    }

    /// Something went wrong halfway: the module gets the document again as it was.
    fn put_back(&mut self) {
        let now = &self.docs[self.front].now;
        if !now.is_empty() {
            // It wrote this text itself. Why it failed before says more than why it would fail now.
            _ = self.module.open(now, IFCX);
        }
    }

    /// Go on with a document of another session (`openaec_command::link::CONTINUE`): one of [`Host::kept`], or only the file
    /// that was open. The same as `goOn` in the app.
    fn go_on(&mut self, kept: &Value) -> Result<Value, String> {
        let text = |name: &str| kept[name].as_str().unwrap_or("").to_string();
        let path = kept["path"].as_str().map(PathBuf::from);
        let work = Doc { now: text("now"), saved: text("saved"), ..Doc::default() };
        let there = path.as_deref().and_then(|path| self.place_of(path));
        match (there, &path) {
            (Some(there), _) if !work.unsaved() => return self.show(there).map(|()| Value::Null),
            (Some(there), _) if self.docs[there].unsaved() => return Err("There are other changes in this file here.".into()),
            (None, None) if !work.unsaved() && (!self.tabs || self.doc().untouched()) => return Ok(Value::Null),
            // Saving merges the two, but one of them would be gone from sight.
            (Some(there), _) if kept["opened"]["text"].as_str().is_some_and(|text| self.docs[there].opened.as_ref().is_some_and(|o| o.text != text)) => return Err("This file was saved here in the meantime.".into()),
            _ => {}
        }
        if there.is_none() && !self.tabs && self.doc().unsaved() {
            return Err("Another document is open.".into());
        }
        // As the folders know it: the app may have it through a link.
        let path = path.map(|path| path.canonicalize().ok().and_then(|real| Folders::everywhere().reading(&real.display().to_string()).ok()).unwrap_or(path));
        if let Some(path) = path.as_ref().filter(|_| kept["chosen"] == true) {
            self.given.push(path.clone());
            self.folders = std::mem::take(&mut self.folders).naming([path.clone()]);
        }
        if let (false, Some(path)) = (kept["now"].is_string(), &path) {
            return self.open(&path.display().to_string());
        }
        if let Err(why) = self.module.open(&work.now, IFCX) {
            self.put_back();
            return Err(why);
        }
        let steps = |name: &str| serde_json::from_value(kept[name].clone()).unwrap_or_default();
        let doc = Doc { path, opened: serde_json::from_value(kept["opened"].clone()).ok(), undo: steps("undo"), redo: steps("redo"), ..work };
        let place = there.unwrap_or_else(|| self.place());
        self.put(place, doc);
        Ok(Value::Null)
    }

    /// The file of the document, to write it again.
    fn own(&self, path: &Path) -> Result<PathBuf, String> {
        if self.given.iter().any(|given| file::same(given, path)) { Ok(path.into()) } else { self.folders.writing(&path.display().to_string(), &kind(path), true) }
    }

    fn save(&mut self, params: &Value) -> Result<Value, String> {
        let overwrite = params["overwrite"] == true;
        let path = match (params["path"].as_str(), &self.doc().path) {
            (Some(path), Some(own)) if file::same(Path::new(path), own) => self.own(own)?,
            (Some(path), _) => {
                let path = if Path::new(path).extension().is_some() { path.to_string() } else { format!("{path}.{IFCX}") };
                self.folders.writing(&path, IFCX, overwrite)?
            }
            (None, Some(own)) => self.own(own)?,
            (None, None) => return Err("path is needed: this document has no file yet.".into()),
        };
        link::free(self.app, &path)?;
        let ours = self.module.write(&kind(&path))?;
        let separate = self.module.separate();
        let separate: Vec<&str> = separate.iter().map(String::as_str).collect();
        let doc = &mut self.docs[self.front];
        let own = doc.opened.as_ref().is_some_and(|o| file::same(&o.path, &path));
        let saved = save(&path, doc.opened.as_ref(), ours, &separate, overwrite).map_err(|why| if own && why.clash { format!("{why} (overwrite: true replaces what is there now.)") } else { why.to_string() })?;
        doc.opened = Some(saved.opened);
        doc.saved = doc.now.clone();
        doc.path = Some(path.clone());
        let mut answer = json!({ "path": path });
        if saved.merged {
            answer["merged"] = "Someone else changed this file too. That is kept in it; open the file again to see it.".into();
        }
        Ok(answer)
    }

    fn take_back(&mut self, again: bool) -> Result<Value, String> {
        let doc = &mut self.docs[self.front];
        let (from, to) = if again { (&mut doc.redo, &mut doc.undo) } else { (&mut doc.undo, &mut doc.redo) };
        let before = from.pop().ok_or(if again { "There is nothing to do again." } else { "There is nothing to take back." })?;
        if let Err(why) = self.module.open(&before, IFCX) {
            from.push(before);
            return Err(why);
        }
        to.push(std::mem::replace(&mut doc.now, before));
        Ok(Value::Null)
    }

    fn change(&mut self, id: &str, params: &Value) -> Result<Value, String> {
        let done = self.module.run(id, params, &self.reach()).and_then(|answer| Ok((answer, self.module.write(IFCX)?)));
        let (answer, now) = match done {
            Ok(done) => done,
            Err(why) => {
                // A command that fails changes nothing, also when the module got halfway.
                self.put_back();
                return Err(why);
            }
        };
        let doc = &mut self.docs[self.front];
        if now != doc.now {
            doc.undo.push(std::mem::replace(&mut doc.now, now));
            doc.redo.clear();
            let mut size: usize = doc.undo.iter().map(String::len).sum();
            while size > UNDO && doc.undo.len() > 1 {
                size -= doc.undo.remove(0).len();
            }
        }
        Ok(answer)
    }

    /// A command that makes another document, such as an import: nothing of the one in front goes into it, and it is in no file.
    fn another(&mut self, id: &str, params: &Value) -> Result<Value, String> {
        let mut params = params.clone();
        params.as_object_mut().map(|params| params.remove("discard"));
        let done = self.module.create().and_then(|()| self.module.run(id, &params, &self.reach())).and_then(|answer| Ok((answer, self.module.write(IFCX)?)));
        match done {
            Ok((answer, now)) => {
                let place = self.place();
                self.put(place, Doc { now, ..Doc::default() });
                Ok(answer)
            }
            Err(why) => {
                self.put_back();
                Err(why)
            }
        }
    }

    /// The documents with something in them, the one in front last. When that one is still empty, whoever works here is
    /// about to use it.
    fn in_use(&self) -> Vec<usize> {
        let mut used: Vec<usize> = (0..self.docs.len()).filter(|i| *i != self.front && !self.docs[*i].untouched()).collect();
        if !used.is_empty() || !self.doc().untouched() {
            used.push(self.front);
        }
        used
    }

    fn seen(&self, mut answer: Value) -> Value {
        if answer.is_object() {
            let doc = self.doc();
            (answer["path"], answer["unsaved"]) = (json!(doc.path), json!(doc.unsaved()));
            answer["files"] = self.docs.iter().filter_map(|d| d.path.as_ref()).map(|p| json!(p)).collect();
            if self.tabs {
                answer["documents"] = self.docs.iter().enumerate().map(|(i, d)| json!({ "index": i, "path": d.path, "unsaved": d.unsaved(), "shown": i == self.front })).collect();
            }
        }
        answer
    }
}

fn kind(path: &Path) -> String {
    path.extension().unwrap_or_default().to_string_lossy().to_lowercase()
}

impl Host for Session {
    fn front(&self) -> Front {
        let path = self.doc().path.clone();
        Front { chosen: path.as_ref().is_some_and(|path| self.given.contains(path)), path, unsaved: self.doc().unsaved(), ..Front::default() }
    }

    fn kept(&self) -> Vec<Value> {
        let kept = |doc: &Doc| {
            let chosen = doc.path.as_ref().is_some_and(|path| self.given.contains(path));
            json!({ "path": doc.path, "opened": doc.opened, "chosen": chosen, "now": doc.now, "saved": doc.saved, "unsaved": doc.unsaved(), "undo": doc.undo, "redo": doc.redo })
        };
        self.in_use().into_iter().map(|i| kept(&self.docs[i])).collect()
    }

    fn gave(&mut self, taken: &[bool]) {
        let gone: Vec<usize> = self.in_use().into_iter().zip(taken).filter(|(_, taken)| **taken).map(|(i, _)| i).collect();
        let left: Vec<usize> = (0..self.docs.len()).filter(|i| !gone.contains(i)).collect();
        // One of the others comes to the front; the module wrote its text itself, so it opens.
        if let Some(next) = left.last().filter(|_| gone.contains(&self.front)) {
            let _ = self.show(*next);
        }
        let front = left.iter().position(|i| *i == self.front);
        let mut place = 0..;
        self.docs.retain(|_| !gone.contains(&place.next().unwrap_or(0)));
        self.front = front.unwrap_or(0);
        if self.docs.is_empty() {
            self.docs.push(Doc::default());
            let _ = self.create();
        }
    }

    fn save_all(&mut self) {
        let front = self.front;
        for place in 0..self.docs.len() {
            if self.docs[place].path.is_some() && self.docs[place].unsaved() && self.show(place).is_ok() {
                let _ = self.save(&json!({}));
            }
        }
        let _ = self.show(front);
    }

    fn allow(&mut self, folders: Folders) {
        self.folders = folders.naming(self.given.clone());
    }

    fn execute(&mut self, id: &str, params: &Value) -> Result<Value, String> {
        if id == link::CONTINUE {
            return self.go_on(params);
        }
        let command = find(&self.commands, id)?;
        check(command, params)?;
        if command.needs_app && id != "document.select" {
            return Err(format!("{id} works on the screen, so it needs the open app. This session has no window."));
        }
        let (changes, new_document) = (command.changes, command.new_document);
        let path = || params["path"].as_str().ok_or_else(|| "path is needed: there is no window to choose a file in.".to_string());
        let drops = |session: &Self| if session.tabs { Ok(()) } else { session.may_drop(params) };
        match id {
            "file.new" => drops(self).and_then(|()| self.create()).map(|()| Value::Null),
            "file.close" => self.may_drop(params).and_then(|()| self.close()).map(|()| Value::Null),
            "file.open" => drops(self).and_then(|()| self.open(path()?)),
            "document.select" => self.show(params["index"].as_u64().unwrap_or(u64::MAX) as usize).map(|()| Value::Null),
            "file.save" => self.save(params),
            "file.saveAs" => path().and_then(|_| self.save(params)),
            "edit.undo" => self.take_back(false),
            "edit.redo" => self.take_back(true),
            "app.folders" => Ok(json!({ "read": self.folders.read, "write": self.folders.write })),
            _ if new_document => drops(self).and_then(|()| self.another(id, params)),
            _ if changes => self.change(id, params),
            _ => {
                let answer = self.module.run(id, params, &self.reach())?;
                Ok(if id == "document.inspect" { self.seen(answer) } else { answer })
            }
        }
    }
}
