//! Writing the file of a document without losing what someone else put in it (docs/ifcx.md). [`save`] writes it on this
//! computer; [`merged`] makes the text only, for a browser. A tool in TypeScript has `file.ts` in front of both.
#[cfg(target_arch = "wasm32")]
mod browser;

use base64::{engine::general_purpose::STANDARD, Engine};
use ifcx_save::SaveError;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// The kind of file every tool saves.
pub const IFCX: &str = "ifcx";

/// The file a document came from. It belongs to the file, not to undo: keep it as it is when the person takes a change back.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Opened {
    pub path: PathBuf,
    /// The text of the file when it was opened.
    pub text: String,
    /// What the tool itself would have written right after opening it.
    pub base: String,
}

impl Opened {
    pub fn new(path: &Path, text: String, base: String) -> Self {
        Self { path: path.into(), text, base }
    }
}

/// How a file that is not text, such as an older format that is a zip, goes through [`read`] and [`save`].
const BINARY: &str = "data:;base64,";

/// The text of a file. One that is not text comes as `data:;base64,…`, and [`save`] writes that as bytes again.
pub fn read(path: &Path) -> std::io::Result<String> {
    Ok(String::from_utf8(std::fs::read(path)?).unwrap_or_else(|e| format!("{BINARY}{}", STANDARD.encode(e.as_bytes()))))
}

/// Some programs on Windows start a text with this. It says nothing and is no JSON.
const MARK: char = '\u{feff}';

/// The text as a tool reads it. Keep the one with the mark in [`Opened`]: the file has it too.
pub fn plain(text: &str) -> &str {
    text.strip_prefix(MARK).unwrap_or(text)
}

/// What [`save`] did.
#[derive(Debug, Serialize)]
pub struct Saved {
    /// Keep this for the next time.
    pub opened: Opened,
    /// Someone else changed the file too. That is kept in it, and shows once the file is opened again.
    pub merged: bool,
}

/// Why nothing was saved.
#[derive(Debug, PartialEq, Serialize)]
pub struct Refused {
    pub why: String,
    /// Someone else changed the same place in the meantime.
    pub clash: bool,
}

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.why)
    }
}

fn refused(why: impl ToString) -> Refused {
    Refused { why: why.to_string(), clash: false }
}

fn merging(error: SaveError) -> Refused {
    Refused { why: error.to_string(), clash: matches!(error, SaveError::Clash(_)) }
}

/// Whether these are one file.
pub fn same(a: &Path, b: &Path) -> bool {
    a == b || a.canonicalize().is_ok_and(|a| b.canonicalize().is_ok_and(|b| a == b))
}

/// Write a document to `path`. `ours` is the text the tool makes of it now, `opened` the file it came from, if any. In the
/// file only what the person changed is changed; what someone else saved there in the meantime stays, and what both
/// changed is an error, unless `overwrite`. `separate` names attributes whose fields say something each by itself.
///
/// A file that is not IFCX, whatever it is called, cannot be merged: when someone else saved it in the meantime, nothing is written.
pub fn save(path: &Path, opened: Option<&Opened>, ours: String, separate: &[&str], overwrite: bool) -> Result<Saved, Refused> {
    let at = |e: std::io::Error| refused(format!("{}: {e}", path.display()));
    let ifcx = path.extension().is_some_and(|e| e.eq_ignore_ascii_case(IFCX)) || is_ifcx(&ours);
    let from = opened.filter(|o| same_kind(&o.path, path));
    let current = match from.filter(|o| !overwrite && same(&o.path, path)) {
        Some(_) => match read(path) {
            Ok(text) => Some(text),
            // Taken away or moved: the document makes it again.
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => return Err(at(e)),
        },
        None => None,
    };
    let (file, known) = match from {
        Some(o) if ifcx || o.base == ours => merged(&o.text, &o.base, &ours, current.as_deref(), separate)?,
        Some(o) if current.as_ref().is_some_and(|now| *now != o.text) => return Err(Refused { why: format!("Nothing was saved. Someone else changed {} in the meantime.", path.display()), clash: true }),
        _ => (ours.clone(), ours.clone()),
    };
    if current.as_ref() != Some(&file) {
        write(path, &file).map_err(at)?;
    }
    Ok(Saved { merged: file != known, opened: Opened::new(path, known, ours) })
}

/// The text of an `.ifcx` file: the one the tool opened (`text`), with what the person changed since. `base` is what the tool
/// made of the document then, `ours` what it makes of it now. `current` is the file as it is now, when it is to be written
/// again; without it this is a new file beside it. The second text is the file without what someone else changed since:
/// keep that one as `text` for the next time.
pub fn merged(text: &str, base: &str, ours: &str, current: Option<&str>, separate: &[&str]) -> Result<(String, String), Refused> {
    // Nothing changed, so not one byte does.
    if base == ours {
        return Ok((current.unwrap_or(text).into(), text.into()));
    }
    let marked = current.unwrap_or(text).starts_with(MARK);
    let again = |text: String| if marked { format!("{MARK}{text}") } else { text };
    let (text, current) = (plain(text), current.map(plain));
    let (mut base, mut ours) = (json(base)?, json(ours)?);
    prepare(&json(text)?, current.map(json).transpose()?.as_ref(), &mut base, &mut ours);
    match current {
        Some(now) => Ok((again(ifcx_save::save_onto(now, text, &base, &ours, separate).map_err(merging)?), again(ifcx_save::save(text, &base, &ours).map_err(merging)?))),
        None => ifcx_save::save_copy(text, &base, &ours).map(again).map(|text| (text.clone(), text)).map_err(merging),
    }
}

/// By what is in it: an older format of a tool can be IFCX too, such as `.ifcenergy`.
fn is_ifcx(text: &str) -> bool {
    #[derive(Deserialize)]
    #[allow(dead_code)]
    struct File {
        header: serde::de::IgnoredAny,
        data: Vec<serde::de::IgnoredAny>,
    }
    text.trim_start().starts_with('{') && serde_json::from_str::<File>(text).is_ok()
}

fn same_kind(a: &Path, b: &Path) -> bool {
    a.extension().unwrap_or_default().eq_ignore_ascii_case(b.extension().unwrap_or_default())
}

/// The releases of the shared schema. A file names one in `imports`, and keeps it: the rest was written with it.
const RELEASES: &str = "https://github.com/OpenAEC-Foundation/ifcx-schema/releases/";

fn release(import: &Value) -> bool {
    import["uri"].as_str().is_some_and(|uri| uri.starts_with(RELEASES))
}

/// [`ifcx_save`] writes only what is different in `ours` than in `base`. What the tool made up when it opened the file, such
/// as the project of a file of other software, is the same in both, and would never get into `file` while the new things
/// refer to it. So take out of `base` what is not in the file: nodes and definitions, and an attribute once it changes.
/// `now` is the file as someone else saved it since.
fn prepare(file: &Value, now: Option<&Value>, base: &mut Value, ours: &mut Value) {
    let list = |value: &Value| value.as_array().cloned().unwrap_or_default();
    let has = |part: &Value, key: &str| part.get(key).is_some();
    let imports = list(&file["imports"]);
    let named = imports.iter().chain(now.into_iter().flat_map(|now| now["imports"].as_array().into_iter().flatten())).any(release);
    if let Some(all) = base["imports"].as_array_mut() {
        all.retain(|i| !(named && release(i)) && imports.iter().any(|there| there["uri"] == i["uri"]));
    }
    if let Some(all) = ours["imports"].as_array_mut().filter(|_| named) {
        all.retain(|i| !release(i));
        // The one of the file, as it was: nothing changed there.
        let own: Vec<Value> = imports.iter().filter(|i| release(i)).cloned().collect();
        if let Some(before) = base["imports"].as_array_mut() {
            before.extend(own.clone());
        }
        all.extend(own);
    }
    if let Some(all) = base["schemas"].as_object_mut() {
        all.retain(|name, _| has(&file["schemas"], name));
    }
    let mut there: HashMap<&str, Vec<&Value>> = HashMap::new();
    for node in file["data"].as_array().into_iter().flatten() {
        there.entry(node["path"].as_str().unwrap_or_default()).or_default().push(node);
    }
    let after: HashMap<&str, &Value> = ours["data"].as_array().into_iter().flatten().filter_map(|n| Some((n["path"].as_str()?, n))).collect();
    let Some(nodes) = base["data"].as_array_mut() else { return };
    nodes.retain_mut(|node| {
        let path = node["path"].as_str().unwrap_or_default().to_string();
        let Some(there) = there.get(path.as_str()) else { return false };
        let Some(after) = after.get(path.as_str()) else { return true };
        for part in ["attributes", "children", "inherits"] {
            let links = part != "attributes" && node[part] != after[part];
            if let Some(all) = node.get_mut(part).and_then(Value::as_object_mut) {
                all.retain(|key, was| there.iter().any(|n| has(&n[part], key)) || !(links || after[part].get(key) != Some(was)));
            }
        }
        true
    });
}

fn json(text: &str) -> Result<Value, Refused> {
    serde_json::from_str(text).map_err(|e| refused(format!("Nothing was saved. The tool did not write JSON: {e}")))
}

/// How many older versions of a file are kept.
const BACKUPS: usize = 20;
/// The last ones of those, which always stay.
const NEWEST: usize = 5;

/// Where the older versions are: a folder for each file, in `~/.config/openaec/backups` next to the settings of the tools.
pub fn backups() -> Option<PathBuf> {
    openaec_command::settings_dir("backups")
}

/// Keep the file as it is now, before it is written again. It has the time of when that version was saved.
fn back_up(folder: &Path, path: &Path) -> std::io::Result<()> {
    let name = |of: Option<&std::ffi::OsStr>| of.unwrap_or_default().to_string_lossy().into_owned();
    let (stem, kind) = (name(path.file_stem()), name(path.extension()));
    // Two files with one name are two files. It only has to be the same every time (FNV-1a).
    let number = path.to_string_lossy().bytes().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3));
    let folder = folder.join(format!("{stem} {number:016x}"));
    std::fs::create_dir_all(&folder)?;
    let at = |time: std::time::SystemTime| time.duration_since(std::time::UNIX_EPOCH).map_or(0, |t| t.as_millis());
    let saved = std::fs::metadata(path)?.modified()?;
    let copy = folder.join(format!("{stem} {:013}.{kind}", at(saved)));
    std::fs::copy(path, &copy)?;
    std::fs::File::options().write(true).open(&copy)?.set_modified(saved)?;
    let time = |file: &std::fs::DirEntry| file.metadata().and_then(|m| m.modified()).map_or(0, at);
    let mut all: Vec<(u128, PathBuf)> = std::fs::read_dir(&folder)?.flatten().map(|f| (time(&f), f.path())).collect();
    all.sort();
    // An assistant may save every few seconds. The versions close to each other go, so the ones of before that stay.
    while all.len() > BACKUPS {
        let least = (1..all.len() - NEWEST).min_by_key(|i| all[i + 1].0 - all[i - 1].0).unwrap_or(0);
        std::fs::remove_file(all.remove(least).1)?;
    }
    Ok(())
}

/// Half a file is no file: write it beside the old one and put it in its place. A link stays a link. The old one is kept
/// in [`backups`], whoever saves: a person, a script or an assistant.
pub fn write(path: &Path, text: &str) -> std::io::Result<()> {
    let path = path.canonicalize().unwrap_or_else(|_| path.into());
    // A temporary file is nobody's work. Without room for a backup saving still goes before.
    if let Some(folder) = backups().filter(|_| path.is_file() && !path.starts_with(std::env::temp_dir())) {
        let _ = back_up(&folder, &path);
    }
    let new = path.with_extension(format!("{}.new", std::process::id()));
    let bytes = text.strip_prefix(BINARY).and_then(|data| STANDARD.decode(data).ok());
    let done = std::fs::write(&new, bytes.as_deref().unwrap_or(text.as_bytes())).and_then(|()| match std::fs::metadata(&path) {
        Ok(old) => std::fs::set_permissions(&new, old.permissions()),
        Err(_) => Ok(()),
    });
    done.and_then(|()| std::fs::rename(&new, &path)).inspect_err(|_| _ = std::fs::remove_file(&new))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_versions_before_this_one_are_kept() {
        let dir = std::env::temp_dir().join(format!("openaec-backup-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (path, kept) = (dir.join("huis.é.ifcx"), dir.join("kept"));
        let start = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_700_000_000);
        // One on each of three days, and then an assistant that saves every second.
        let time = |i: u64| start + std::time::Duration::from_secs(if i < 3 { i * 86400 } else { 3 * 86400 + i });
        for i in 0..100 {
            std::fs::write(&path, i.to_string()).unwrap();
            std::fs::File::options().write(true).open(&path).unwrap().set_modified(time(i)).unwrap();
            back_up(&kept, &path).unwrap();
        }
        let folder = std::fs::read_dir(&kept).unwrap().next().unwrap().unwrap().path();
        let mut all: Vec<PathBuf> = std::fs::read_dir(folder).unwrap().flatten().map(|f| f.path()).collect();
        all.sort();
        let versions: Vec<u64> = all.iter().map(|f| std::fs::read_to_string(f).unwrap().parse().unwrap()).collect();
        assert_eq!((versions.len(), &versions[..3], &versions[BACKUPS - 5..]), (BACKUPS, &[0, 1, 2][..], &[95, 96, 97, 98, 99][..]), "{versions:?}");
        assert_eq!(std::fs::metadata(&all[1]).unwrap().modified().unwrap(), time(1));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_older_format_that_is_ifcx_keeps_what_others_put_in_it() {
        let folder = std::env::temp_dir().join(format!("openaec-file-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("house.ifcenergy");
        let ours = |rooms: u32| json!({ "header": { "id": "a" }, "imports": [], "schemas": {}, "data": [{ "path": "x", "attributes": { "test::rooms": rooms } }] });
        let mut there = ours(1);
        there["data"][0]["attributes"]["other::color"] = json!("red");
        write(&path, &there.to_string()).unwrap();

        let opened = Opened::new(&path, read(&path).unwrap(), ours(1).to_string());
        save(&path, Some(&opened), ours(2).to_string(), &[], false).unwrap();
        let after: Value = serde_json::from_str(&read(&path).unwrap()).unwrap();
        assert_eq!(after["data"][0]["attributes"], json!({ "test::rooms": 2, "other::color": "red" }));

        // A mark before the text, as some programs on Windows put there, is no JSON. It stays.
        write(&path, &format!("{MARK}{there}")).unwrap();
        let opened = Opened::new(&path, read(&path).unwrap(), ours(1).to_string());
        assert!(!save(&path, Some(&opened), ours(3).to_string(), &[], false).unwrap().merged);
        let after = read(&path).unwrap();
        assert_eq!(serde_json::from_str::<Value>(after.strip_prefix(MARK).unwrap()).unwrap()["data"][0]["attributes"], json!({ "test::rooms": 3, "other::color": "red" }));

        // What is not IFCX is written whole, and not over the work of someone else.
        let path = folder.join("list.csv");
        write(&path, "a;b").unwrap();
        let opened = Opened::new(&path, "a;b".into(), "a;b".into());
        let done = save(&path, Some(&opened), "a;c".into(), &[], false).unwrap();
        assert_eq!(read(&path).unwrap(), "a;c");
        write(&path, "z").unwrap();
        assert!(save(&path, Some(&done.opened), "a;d".into(), &[], false).unwrap_err().clash);
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
