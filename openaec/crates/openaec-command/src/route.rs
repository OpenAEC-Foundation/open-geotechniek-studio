//! Where a call of an assistant goes: to the open app, and when that is closed to whatever the person chose.
use crate::link::{Choice, Front, WhenClosed, Window, CONTINUE};
use crate::{Folders, Host};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::{Duration, Instant};

/// How long a starting app gets. An MCP client gives a call about a minute.
const LAUNCH: Duration = Duration::from_secs(45);
const POLL: Duration = Duration::from_millis(250);
/// How long before the app is asked again to go on with a document that it did not take.
const AGAIN: Duration = Duration::from_secs(10);

type Launch = Box<dyn Fn() -> Result<(), String>>;
type Headless = Box<dyn Fn(Folders, Option<&str>) -> Result<Box<dyn Host>, String>>;

/// Looks before every call where it goes, so the app may start and stop while the assistant stays connected:
///
/// - the person does not let assistants use the app: an error;
/// - the app is open: the call goes there;
/// - it is closed: `when_closed`, otherwise the choice of the person, decides. By default the app starts and the call
///   waits for it.
///
/// The document moves along. When the app opens, it goes on with what the assistant made without a window, unsaved work and
/// all; when it closes, the assistant goes on in the file that was in front. What cannot move is said once, in an error,
/// before anything is done in another document.
pub struct Live {
    pub app: String,
    pub dir: PathBuf,
    pub when_closed: Option<WhenClosed>,
    /// The folders given on the command line; they go before the ones chosen in the app.
    pub folders: Folders,
    pub launch: Launch,
    pub launch_time: Duration,
    pub headless: Headless,
    session: Option<Box<dyn Host>>,
    /// The app that carried out the last command.
    last: Option<u16>,
    /// When the app did not take the document.
    refused: Option<Instant>,
}

impl Live {
    pub fn new(app: &str, dir: PathBuf, launch: Launch, headless: Headless) -> Self {
        Self { app: app.into(), dir, when_closed: None, folders: Folders::default(), launch, launch_time: LAUNCH, headless, session: None, last: None, refused: None }
    }

    fn start(&self) -> Result<Window, String> {
        (self.launch)().map_err(|e| format!("{} is closed and could not be started: {e}", self.app))?;
        let since = Instant::now();
        while since.elapsed() < self.launch_time {
            std::thread::sleep(POLL.min(self.launch_time));
            if let Some(window) = Window::open(&self.dir) {
                return Ok(window);
            }
        }
        Err(format!("{} was started but does not answer yet. Try again in a moment; if a question is open on the screen, the person has to answer it first.", self.app))
    }

    /// The app is open: it goes on with the document. None when the session without a window has to keep it, because the
    /// app would lose something else.
    fn in_app(&mut self, mut window: Window) -> Result<Option<Window>, String> {
        if let Some(session) = &self.session {
            if self.refused.is_some_and(|at| at.elapsed() < AGAIN) {
                return Ok(None);
            }
            if !session.kept().is_some_and(|kept| window.execute(CONTINUE, &kept).is_ok()) {
                self.refused = Some(Instant::now());
                return Ok(None);
            }
            self.session = None;
        }
        // The person closed the app and opened it again, or it was started just now.
        let before = self.last.replace(window.port).filter(|port| *port != window.port);
        if let Some(port) = before {
            let front = Front::of(&self.dir, port);
            if let Some(path) = front.as_ref().and_then(|f| f.path.as_ref()) {
                let chosen = front.as_ref().is_some_and(|f| f.chosen);
                window.execute(CONTINUE, &json!({ "path": path, "chosen": chosen })).map_err(|why| self.moved(&format!("{} is not in front any more: {why}", path.display())))?;
            }
            self.nothing_lost(front)?;
        }
        Ok(Some(window))
    }

    /// The open app. Is it open twice, then the one that the assistant is working in, and otherwise the one started last.
    fn window(&self) -> Option<Window> {
        let mut all = Window::all(&self.dir);
        let Some(last) = self.last else { return all.next() };
        let first = all.next()?;
        if first.port == last { Some(first) } else { all.find(|w| w.port == last).or(Some(first)) }
    }

    fn moved(&self, what: &str) -> String {
        format!("{} was closed since your last command. {what} Nothing was done now. Look at the document with document.inspect before you go on.", self.app)
    }

    fn nothing_lost(&self, front: Option<Front>) -> Result<(), String> {
        match front {
            Some(Front { path: None, elsewhere: true, .. }) => Err(self.moved("The document is not in a file on this computer, so it is not open here; a new one is.")),
            Some(Front { unsaved: false, .. }) => Ok(()),
            Some(Front { path: Some(path), .. }) => Err(self.moved(&format!("{} is open again as it was saved last; what was changed after that is gone.", path.display()))),
            Some(_) => Err(self.moved("The document was never saved, so it is gone; a new one is open.")),
            None => Err(self.moved("Another document may be open.")),
        }
    }

    /// The app is closed: go on without a window, in the file that was in front.
    fn session(&mut self, chosen: Folders) -> Result<(), String> {
        let own = |given: &Vec<PathBuf>, chosen: Vec<PathBuf>| if given.is_empty() { chosen } else { given.clone() };
        let folders = Folders::new(own(&self.folders.read, chosen.read), own(&self.folders.write, chosen.write));
        let front = self.last.map(|port| Front::of(&self.dir, port));
        self.refused = None;
        let Some(Front { path: Some(path), chosen, .. }) = front.clone().flatten() else {
            self.session = Some((self.headless)(folders, None)?);
            self.last = None;
            return front.map_or(Ok(()), |front| self.nothing_lost(front));
        };
        let name = path.display().to_string();
        let opened = if chosen {
            (self.headless)(folders.clone(), Some(&name))
        } else {
            (self.headless)(folders.clone(), None).and_then(|mut session| session.execute("file.open", &json!({ "path": name })).map(|_| session))
        };
        self.last = None;
        match opened {
            Ok(session) => {
                self.session = Some(session);
                self.nothing_lost(front.flatten())
            }
            Err(why) => {
                self.session = Some((self.headless)(folders, None)?);
                Err(self.moved(&format!("{name} does not open again: {why} A new, empty document is open.")))
            }
        }
    }
}

impl Host for Live {
    fn execute(&mut self, id: &str, params: &Value) -> Result<Value, String> {
        let choice = Choice::now(&self.dir);
        choice.check()?;
        let settings = choice.settings;
        if let Some(window) = self.window() {
            if let Some(mut window) = self.in_app(window)? {
                return window.execute(id, params);
            }
        }
        if self.session.is_none() {
            match self.when_closed.unwrap_or(settings.when_app_closed) {
                WhenClosed::Launch => {
                    let window = self.start()?;
                    return self.in_app(window)?.ok_or("The app did not take the document.")?.execute(id, params);
                }
                WhenClosed::Headless => self.session(settings.folders())?,
                WhenClosed::Error => return Err(format!("{} is closed. Open it and try again.", self.app)),
            }
        }
        self.session.as_mut().ok_or("There is no document.")?.execute(id, params)
    }

    /// The person opens the app: they see the work of the assistant there at once, not only at its next command.
    fn idle(&mut self) {
        if self.session.is_some() && Choice::now(&self.dir).check().is_ok() {
            if let Some(window) = self.window() {
                // It only fails for an app that was closed, and then there was no session.
                let _ = self.in_app(window);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::link::{Server, Settings};
    use serde_json::json;
    use std::cell::RefCell;
    use std::path::Path;
    use std::rc::Rc;
    use std::sync::{Arc, Mutex, OnceLock};

    struct Session(Folders);
    impl Host for Session {
        fn execute(&mut self, id: &str, _: &Value) -> Result<Value, String> {
            Ok(json!([id, "headless", self.0.read, self.0.write]))
        }
    }

    #[test]
    fn a_call_goes_to_the_open_app_and_otherwise_to_what_the_person_chose() {
        let dir = std::env::temp_dir().join(format!("openaec-route-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let app: Rc<RefCell<Option<Server>>> = Rc::default();
        let start = {
            let (app, dir) = (app.clone(), dir.clone());
            move || {
                let server = Server::start(&dir, "1", |r| { let id = r.command.clone(); r.answer(Ok(json!([id, "window"]))) }).unwrap();
                server.front(&Front::default()).unwrap();
                *app.borrow_mut() = Some(server);
            }
        };
        let live = |launch: Launch| Live { launch_time: Duration::from_millis(300), ..Live::new("Tool", dir.clone(), launch, Box::new(|folders, _| Ok(Box::new(Session(folders))))) };

        // Closed: it starts and the call waits. Closed again: it starts again.
        let mut calls = live({ let start = start.clone(); Box::new(move || { start(); Ok(()) }) });
        assert_eq!(calls.execute("a", &Value::Null), Ok(json!(["a", "window"])));
        app.take();
        assert_eq!(calls.execute("b", &Value::Null), Ok(json!(["b", "window"])));
        app.take();
        assert!(live(Box::new(|| Err("no such program".into()))).execute("a", &Value::Null).unwrap_err().contains("no such program"));
        assert!(live(Box::new(|| Ok(()))).execute("a", &Value::Null).unwrap_err().contains("does not answer yet"));

        // The choice in the app, and the one on the command line that goes before it.
        Settings { when_app_closed: WhenClosed::Error, read_folder: "/in".into(), write_folder: "/out".into(), ..Settings::default() }.save(&dir).unwrap();
        let never = || -> Launch { Box::new(|| panic!("not started")) };
        assert_eq!(live(never()).execute("a", &Value::Null), Err("Tool is closed. Open it and try again.".into()));
        let mut session = live(never());
        session.when_closed = Some(WhenClosed::Headless);
        session.folders.read = vec!["/given".into()];
        assert_eq!(session.execute("a", &Value::Null), Ok(json!(["a", "headless", ["/given"], ["/out"]])));
        // A session that cannot hand its document over keeps it, also when the app opens.
        start();
        assert_eq!(session.execute("b", &Value::Null).unwrap()[1], "headless");
        app.take();

        // Assistants are not let in: nothing starts, and a session that is there stops.
        Settings { allow: false, ..Settings::default() }.save(&dir).unwrap();
        assert!(live(never()).execute("a", &Value::Null).unwrap_err().contains("does not let assistants"));
        assert!(session.execute("c", &Value::Null).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// A document that is one text, in an app or without one: `add` puts something behind it.
    #[derive(Clone, Default)]
    struct Doc {
        path: Option<String>,
        now: String,
        saved: String,
    }

    impl Host for Doc {
        fn execute(&mut self, id: &str, params: &Value) -> Result<Value, String> {
            match id {
                "add" => self.now += params["text"].as_str().unwrap_or("+"),
                "file.open" | CONTINUE if params["now"].is_null() => {
                    let path = params["path"].as_str().unwrap();
                    let text = std::fs::read_to_string(path).map_err(|e| e.to_string())?;
                    *self = Self { path: Some(path.into()), now: text.clone(), saved: text };
                }
                CONTINUE if self.now != self.saved => return Err("Something else is open.".into()),
                CONTINUE => *self = Self { path: params["path"].as_str().map(String::from), now: params["now"].as_str().unwrap().into(), saved: params["saved"].as_str().unwrap().into() },
                "save" => {
                    std::fs::write(self.path.as_ref().unwrap(), &self.now).unwrap();
                    self.saved = self.now.clone();
                }
                _ => {}
            }
            Ok(json!(self.now))
        }
        fn kept(&self) -> Option<Value> {
            Some(json!({ "path": self.path, "now": self.now, "saved": self.saved }))
        }
    }

    type Opened = (Arc<Server>, Arc<Mutex<Doc>>);

    fn app(dir: &Path) -> Opened {
        let doc = Arc::new(Mutex::new(Doc::default()));
        let link: Arc<OnceLock<std::sync::Weak<Server>>> = Arc::default();
        let (inside, own) = (doc.clone(), link.clone());
        let server = Arc::new(Server::start(dir, "1", move |r| {
            let mut doc = inside.lock().unwrap();
            let answer = doc.execute(&r.command, &r.params);
            own.get().unwrap().upgrade().unwrap().front(&Front { path: doc.path.clone().map(Into::into), chosen: true, elsewhere: false, unsaved: doc.now != doc.saved }).unwrap();
            r.answer(answer);
        }).unwrap());
        link.set(Arc::downgrade(&server)).unwrap();
        (server, doc)
    }

    #[test]
    fn the_document_moves_along_when_the_app_opens_and_closes() {
        let dir = std::env::temp_dir().join(format!("openaec-moves-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("a.txt");
        std::fs::write(&file, "a").unwrap();
        let set = |when_app_closed| Settings { when_app_closed, ..Settings::default() }.save(&dir).unwrap();
        set(WhenClosed::Headless);
        let started: Arc<Mutex<Option<Opened>>> = Arc::default();
        let launch = { let (started, dir) = (started.clone(), dir.clone()); move || { *started.lock().unwrap() = Some(app(&dir)); Ok(()) } };
        let headless: Headless = Box::new(|_, file| {
            let mut doc = Doc::default();
            if let Some(file) = file { doc.execute("file.open", &json!({ "path": file }))?; }
            Ok(Box::new(doc))
        });
        let mut live = Live::new("Tool", dir.clone(), Box::new(launch), headless);
        let add = |live: &mut Live, text: &str| live.execute("add", &json!({ "text": text }));

        // Without a window, and then the person opens the app: the work is there before the assistant asks anything.
        live.execute("file.open", &json!({ "path": file })).unwrap();
        assert_eq!(add(&mut live, "b"), Ok(json!("ab")));
        let first = app(&dir);
        live.idle();
        assert_eq!(first.1.lock().unwrap().now, "ab");
        assert_eq!(add(&mut live, "c"), Ok(json!("abc")));
        assert_eq!(first.1.lock().unwrap().now, "abc");

        // It is saved and the app closes: on without a window, in the same file.
        live.execute("save", &Value::Null).unwrap();
        drop(first);
        assert_eq!(add(&mut live, "d"), Ok(json!("abcd")));

        // An app with other work in it keeps that, and the assistant keeps its own.
        let busy = app(&dir);
        *busy.1.lock().unwrap() = Doc { now: "mine".into(), ..Doc::default() };
        assert_eq!(add(&mut live, "e"), Ok(json!("abcde")));
        assert_eq!(busy.1.lock().unwrap().now, "mine");
        busy.1.lock().unwrap().now.clear();
        live.refused = None;
        assert_eq!(add(&mut live, "f"), Ok(json!("abcdef")));
        assert_eq!(busy.1.lock().unwrap().now, "abcdef");

        // The app closes and what was not saved is gone: that is said once, before anything is done.
        drop(busy);
        set(WhenClosed::Launch);
        let why = add(&mut live, "g").unwrap_err();
        assert!(why.contains("a.txt is open again as it was saved last"), "{why}");
        assert_eq!(add(&mut live, "g"), Ok(json!("abcg")));
        live.execute("save", &Value::Null).unwrap();

        // Closed, and opened again by the person: the document is in front again. A second one that opens changes nothing.
        started.lock().unwrap().take();
        let again = app(&dir);
        assert_eq!(add(&mut live, "h"), Ok(json!("abcgh")));
        let other = app(&dir);
        assert_eq!(add(&mut live, "i"), Ok(json!("abcghi")));
        assert_eq!(other.1.lock().unwrap().now, "");
        live.execute("save", &Value::Null).unwrap();

        // The file is gone.
        drop((again, other));
        set(WhenClosed::Headless);
        std::fs::remove_file(&file).unwrap();
        assert!(add(&mut live, "j").unwrap_err().contains("does not open again"));
        assert_eq!(add(&mut live, "j"), Ok(json!("j")));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
