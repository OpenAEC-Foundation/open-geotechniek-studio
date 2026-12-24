//! A module in TypeScript, bundled to one file and carried inside the program: nobody has to install Node.
//!
//! The bundle is a script that makes a global `openaec` with these functions; esbuild does that with
//! `--bundle --format=iife --global-name=openaec`. Each may be `async`.
//!
//! ```ts
//! export function create(): void                              // start an empty document
//! export function open(text: string, kind: string): void      // read a file; throw when it is not understood
//! export function write(kind: string): string                 // the document as the text of a file
//! export function run(id: string, params: object): unknown    // one of the tool's own commands
//! export const separate = ["openaec::stair::project"];        // may be left out: [`Module::separate`]
//! ```
//!
//! The engine is V8, the one of Chrome and Node, so the language, `Intl` in every language and WebAssembly are the same as
//! in the app. Around it are `console`, timers, `TextEncoder`, `URL`, `btoa`, `structuredClone` and `crypto`. There is no
//! window and no network. Files go through `openaecHost`: `readText(path)`, `readBytes(path)`,
//! `writeText(path, kind, text, overwrite)` and `writeBytes(…)`, which keep to the folders the person chose; writing
//! gives the path. `call(name, input)` asks the part of the tool that is in Rust, such as its calculation.
//!
//! On macOS a signed program needs the entitlement `com.apple.security.cs.allow-jit` for it.
use crate::Module;
use openaec_command::Folders;
use serde_json::Value;
use std::path::Path;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::Once;

const PRELUDE: &str = include_str!("prelude.js");
/// Room for deep recursion. The main thread of a Windows program has 1 MB.
const STACK: usize = 256 << 20;

type Answer = Result<String, String>;

struct Ask {
    function: &'static str,
    args: Vec<String>,
    /// What the command itself says about files that are there already.
    overwrite: bool,
    folders: Folders,
    answer: Sender<Answer>,
}

/// What the tool itself does in Rust, for its module: a name and its input in JSON, and the answer in JSON.
pub type Call = fn(&str, &str) -> Result<String, String>;

/// The bundle of a tool, running on a thread of its own.
pub struct Script {
    asks: Sender<Ask>,
    separate: Vec<String>,
}

impl Script {
    pub fn new(bundle: &'static str, call: Call) -> Result<Self, String> {
        let (asks, asked) = channel();
        let (ready, started) = channel();
        std::thread::Builder::new().name("module".into()).stack_size(STACK).spawn(move || serve(bundle, call, &ready, &asked)).map_err(|e| e.to_string())?;
        started.recv().map_err(|_| STOPPED.to_string())??;
        let mut script = Self { asks, separate: Vec::new() };
        script.separate = serde_json::from_str(&script.call("separate", &[], &Folders::default(), false)?).map_err(|e| format!("separate in the module of this tool is a list of names: {e}"))?;
        Ok(script)
    }

    fn call(&self, function: &'static str, args: &[&str], folders: &Folders, overwrite: bool) -> Answer {
        let (answer, answered) = channel();
        self.asks.send(Ask { function, args: args.iter().map(|a| a.to_string()).collect(), overwrite, folders: folders.clone(), answer }).map_err(|_| STOPPED)?;
        answered.recv().map_err(|_| STOPPED)?
    }
}

const STOPPED: &str = "The module of this tool stopped.";

impl Module for Script {
    fn create(&mut self) -> Result<(), String> {
        self.call("create", &[], &Folders::default(), false).map(|_| ())
    }

    fn open(&mut self, text: &str, kind: &str) -> Result<(), String> {
        self.call("open", &[text, kind], &Folders::default(), false).map(|_| ())
    }

    fn write(&mut self, kind: &str) -> Result<String, String> {
        self.call("write", &[kind], &Folders::default(), false)
    }

    fn run(&mut self, id: &str, params: &Value, folders: &Folders) -> Result<Value, String> {
        let overwrite = params["overwrite"] == true;
        let params = if params.is_null() { "{}".to_string() } else { params.to_string() };
        serde_json::from_str(&self.call("run", &[id, &params], folders, overwrite)?).map_err(|e| e.to_string())
    }

    fn separate(&self) -> Vec<String> {
        self.separate.clone()
    }
}

fn serve(bundle: &'static str, call: Call, ready: &Sender<Result<(), String>>, asked: &Receiver<Ask>) {
    static ENGINE: Once = Once::new();
    ENGINE.call_once(|| {
        _ = v8::icu::set_common_data_78(deno_core_icudata::ICU_DATA);
        v8::V8::set_flags_from_string(&format!("--stack-size={}", (STACK - (8 << 20)) >> 10));
        v8::V8::initialize_platform(v8::new_default_platform(0, false).make_shared());
        v8::V8::initialize();
    });
    let mut isolate = v8::Isolate::new(v8::CreateParams::default());
    isolate.set_microtasks_policy(v8::MicrotasksPolicy::Explicit);
    isolate.set_slot(Asked::default());
    isolate.set_slot(call);
    v8::scope!(let scope, &mut isolate);
    let context = v8::Context::new(scope, Default::default());
    let scope = &mut v8::ContextScope::new(scope, context);
    let loaded = v8::Function::new(scope, host).and_then(|host| {
        let name = v8::String::new(scope, "__host")?;
        context.global(scope).set(scope, name.into(), host.into())
    });
    let loaded = loaded.ok_or_else(|| "The engine does not start.".to_string()).and_then(|_| {
        [("prelude.js", PRELUDE), ("module.js", bundle)].iter().try_for_each(|(name, code)| evaluate(scope, name, code)).map_err(|e| format!("The module of this tool does not start: {e}"))
    });
    let failed = loaded.is_err();
    if ready.send(loaded).is_err() || failed {
        return;
    }
    for ask in asked {
        scope.set_slot(Asked { function: ask.function, args: ask.args, overwrite: ask.overwrite, folders: ask.folders, answer: None });
        let mut step = "__call()";
        let answer = loop {
            if let Err(e) = evaluate(scope, "step", step) {
                break Err(e);
            }
            scope.perform_microtask_checkpoint();
            if let Some(answer) = scope.get_slot_mut::<Asked>().and_then(|asked| asked.answer.take()) {
                break answer;
            }
            // Nobody waits for a clock here: when the module does, its first timer goes off.
            step = "__fire()";
        };
        // Whoever asked may be gone.
        _ = ask.answer.send(answer);
    }
}

fn evaluate(scope: &mut v8::PinScope, name: &str, code: &str) -> Result<(), String> {
    v8::tc_scope!(let scope, scope);
    let done = v8::String::new(scope, name).zip(v8::String::new(scope, code)).and_then(|(name, code)| {
        let origin = v8::ScriptOrigin::new(scope, name.into(), 0, 0, false, 0, None, false, false, false, None);
        v8::Script::compile(scope, code, Some(&origin))?.run(scope)
    });
    if done.is_some() {
        return Ok(());
    }
    let what = scope.exception().map_or("The module of this tool failed.".into(), |e| e.to_rust_string_lossy(scope));
    let place = scope.message().map(|m| (m.get_line_number(scope).unwrap_or(0), m.get_start_column()));
    Err(match place {
        Some((line, column)) if name != "step" => format!("{what} ({name}:{line}:{column})"),
        _ => what,
    })
}

/// What is asked of the module now, and what it answered.
#[derive(Default)]
struct Asked {
    function: &'static str,
    args: Vec<String>,
    overwrite: bool,
    folders: Folders,
    answer: Option<Answer>,
}

/// What the module gets of this computer, as `__host(what, …)`: the files the person allows, random numbers and a place
/// to log. It takes text and bytes, and gives text, bytes or a list of texts.
fn host(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut result: v8::ReturnValue) {
    let text = |scope: &mut v8::PinScope, i: i32| args.get(i).to_rust_string_lossy(scope);
    let bytes = |i: i32| {
        v8::Local::<v8::ArrayBufferView>::try_from(args.get(i)).map_or_else(|_| Vec::new(), |view| {
            let mut bytes = vec![0; view.byte_length()];
            view.copy_contents(&mut bytes);
            bytes
        })
    };
    let what = text(scope, 0);
    let (first, second) = (text(scope, 1), text(scope, 2));
    let (folders, replace) = scope.get_slot::<Asked>().map(|asked| (asked.folders.clone(), asked.overwrite)).unwrap_or_default();
    let answer = match what.as_str() {
        "asked" => scope.get_slot_mut::<Asked>().map_or(Ok(Give::Nothing), |asked| {
            let args = std::mem::take(&mut asked.args);
            Ok(Give::Texts([asked.function.to_string()].into_iter().chain(args).collect()))
        }),
        "answer" => {
            let answer = if args.get(1).is_true() { Ok(second) } else { Err(second) };
            if let Some(asked) = scope.get_slot_mut::<Asked>() {
                asked.answer = Some(answer);
            }
            Ok(Give::Nothing)
        }
        "readText" => read(&folders, &first, |p| std::fs::read(p)).map(|data| Give::Text(String::from_utf8_lossy(data.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&data)).into_owned())),
        "readBytes" => read(&folders, &first, |p| std::fs::read(p)).map(Give::Bytes),
        "writeText" => write(&folders, &first, &second, text(scope, 3).as_bytes(), replace || args.get(4).is_true()).map(Give::Text),
        "writeBytes" => write(&folders, &first, &second, &bytes(3), replace || args.get(4).is_true()).map(Give::Text),
        "call" => scope.get_slot::<Call>().copied().map_or(Ok("null".into()), |call| call(&first, &second)).map(Give::Text),
        // The output of the program belongs to whoever called it.
        "log" => {
            eprintln!("{first}");
            Ok(Give::Nothing)
        }
        "random" => {
            let mut random = vec![0; first.parse().unwrap_or(0)];
            getrandom::fill(&mut random).map(|()| Give::Bytes(random)).map_err(|e| e.to_string())
        }
        "encode" => Ok(Give::Bytes(first.into_bytes())),
        "decode" => Ok(Give::Text(String::from_utf8_lossy(&bytes(1)).into_owned())),
        "url" => url(&first, (!args.get(2).is_undefined()).then_some(&second)).map(Give::Texts),
        _ => Err(format!("The program has no {what}.")),
    };
    let value: Option<v8::Local<v8::Value>> = match answer {
        Ok(Give::Nothing) => return,
        Ok(Give::Text(text)) => v8::String::new(scope, &text).map(Into::into),
        Ok(Give::Texts(texts)) => {
            let texts: Vec<v8::Local<v8::Value>> = texts.iter().filter_map(|t| v8::String::new(scope, t).map(Into::into)).collect();
            Some(v8::Array::new_with_elements(scope, &texts).into())
        }
        Ok(Give::Bytes(bytes)) => {
            let size = bytes.len();
            let store = v8::ArrayBuffer::new_backing_store_from_vec(bytes).make_shared();
            let buffer = v8::ArrayBuffer::with_backing_store(scope, &store);
            v8::Uint8Array::new(scope, buffer, 0, size).map(Into::into)
        }
        Err(why) => {
            let why = v8::String::new(scope, &why).unwrap_or_else(|| v8::String::empty(scope));
            let error = v8::Exception::error(scope, why);
            scope.throw_exception(error);
            return;
        }
    };
    // Only a text of more than half a gigabyte is too much for the engine.
    if let Some(value) = value {
        result.set(value);
    }
}

enum Give {
    Nothing,
    Text(String),
    Texts(Vec<String>),
    Bytes(Vec<u8>),
}

fn read<T>(folders: &Folders, path: &str, how: impl Fn(&Path) -> std::io::Result<T>) -> Result<T, String> {
    let path = folders.reading(path)?;
    how(&path).map_err(|e| format!("{}: {e}", path.display()))
}

fn write(folders: &Folders, path: &str, kind: &str, bytes: &[u8], overwrite: bool) -> Result<String, String> {
    let path = folders.writing(path, kind, overwrite)?;
    std::fs::write(&path, bytes).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(path.display().to_string())
}

/// The parts of an address, in the order prelude.js names them.
fn url(text: &str, base: Option<&String>) -> Result<Vec<String>, String> {
    use url::{quirks, Url};
    let wrong = |e| format!("Invalid URL: {text} ({e})");
    let base = base.map(|b| Url::parse(b)).transpose().map_err(wrong)?;
    let url = Url::options().base_url(base.as_ref()).parse(text).map_err(wrong)?;
    let parts = [quirks::href, quirks::protocol, quirks::username, quirks::password, quirks::host, quirks::hostname, quirks::port, quirks::pathname, quirks::search, quirks::hash];
    Ok(parts.iter().map(|part| part(&url).to_string()).chain([quirks::origin(&url)]).collect())
}
