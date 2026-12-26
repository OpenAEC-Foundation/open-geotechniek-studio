//! A tool in TypeScript, as another repository would build it (docs/opdrachten.md).
use openaec_command::{Command, Folders, Host};
use openaec_session::{js::Script, Session};
use serde_json::{json, Value};

const BUNDLE: &str = include_str!("bundle.js");

fn commands() -> Vec<Command> {
    let text = |what: &str| json!({ "type": "string", "description": what });
    let path = || text("Where.");
    vec![
        Command::new("file.new", "Start a new document.").param("discard", json!({ "type": "boolean" })),
        Command::new("file.open", "Open a file.").required("path", path()).param("discard", json!({ "type": "boolean" })),
        Command::new("file.save", "Save the document.").param("path", path()).param("overwrite", json!({ "type": "boolean" })),
        Command::new("edit.undo", "Take back the last change."),
        Command::new("edit.redo", "Do it again."),
        Command::new("document.inspect", "Read the document."),
        Command::new("wall.add", "Add a wall.").required("length", json!({ "type": "number" })).param("name", text("Its name.")).changes(),
        Command::new("wall.update", "Change a wall.").required("id", text("Which.")).param("length", json!({ "type": "number" })).param("name", text("Its name.")).changes(),
        Command::new("wall.export", "Write a list.").required("path", path()).param("overwrite", json!({ "type": "boolean" })),
        Command::new("wall.import", "Read a list.").required("path", path()).changes(),
        Command::new("list.open", "Make a document of a list.").required("path", path()).param("discard", json!({ "type": "boolean" })).new_document(),
        Command::new("view.fit", "All in view.").needs_app(),
    ]
}

fn call(name: &str, input: &str) -> Result<String, String> {
    if name == "double" { Ok((input.parse::<i32>().unwrap() * 2).to_string()) } else { Err(format!("There is no {name}.")) }
}

fn session(folders: Folders, file: Option<&str>) -> Session {
    Session::new("openaec-session-test", commands(), Box::new(Script::new(BUNDLE, call).unwrap()), folders, file).unwrap()
}

#[test]
fn a_tool_in_typescript_works_without_a_window() {
    let dir = std::env::temp_dir().join(format!("openaec-session-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let dir = dir.canonicalize().unwrap();
    let path = |name: &str| dir.join(name).display().to_string();
    let read = |name: &str| std::fs::read_to_string(path(name)).unwrap();
    let mut s = session(Folders::new(vec![dir.clone()], vec![dir.clone()]), None);
    let mut does = |id: &str, params: Value| s.execute(id, &params);

    let id = does("wall.add", json!({ "length": 2.5, "name": "Gevel é" })).unwrap()["id"].as_str().unwrap().to_string();
    assert_eq!(id.len(), 36);
    // What fails changes nothing, also halfway.
    assert_eq!(does("wall.add", json!({ "length": -1 })).unwrap_err(), "A wall has a length.");
    let seen = does("document.inspect", json!({})).unwrap();
    assert_eq!((seen["walls"].as_array().unwrap().len(), &seen["unsaved"], &seen["bytes"], &seen["round"], &seen["coded"], &seen["copy"]), (1, &json!(true), &json!(5), &json!("é€"), &json!("abcd"), &json!(true)));
    // Dates, numbers and languages, and a kernel in WebAssembly, are as in the app.
    assert_eq!((seen["money"].as_str().unwrap().replace('\u{a0}', " "), &seen["day"], &seen["page"], &seen["sum"], &seen["rust"]), ("€ 1.234,50".to_string(), &json!("يناير"), &json!("1"), &json!(7), &json!(42)));
    does("edit.undo", json!({})).unwrap();
    assert_eq!(does("document.inspect", json!({})).unwrap()["walls"], json!([]));
    does("edit.redo", json!({})).unwrap();
    assert!(does("file.new", json!({})).unwrap_err().contains("unsaved"));
    // The app opens: this is what it goes on with.
    let kept = s.kept().remove(0);
    assert_eq!((&kept["path"], &kept["chosen"], kept["now"] != kept["saved"], kept["undo"].as_array().unwrap().len()), (&Value::Null, &json!(false), true, 1));
    let mut does = |id: &str, params: Value| s.execute(id, &params);
    assert!(does("view.fit", json!({})).unwrap_err().contains("needs the open app"));
    assert!(does("wall.export", json!({ "path": "/x.csv" })).unwrap_err().contains("outside the folders"));
    does("wall.export", json!({ "path": path("lijst.csv") })).unwrap();
    assert_eq!(read("lijst.csv"), "Gevel é;2.5");
    assert!(does("wall.export", json!({ "path": path("lijst.csv") })).unwrap_err().contains("overwrite: true"));
    does("wall.export", json!({ "path": path("lijst.csv"), "overwrite": true })).unwrap();
    does("file.save", json!({ "path": path("huis") })).unwrap();

    // Other software and a colleague put something in the file; saving without a change leaves every byte.
    let theirs = read("huis.ifcx").replace("\"data\":[", "\"data\": [ {\"path\":\"other\",\"attributes\":{\"x::y\":1.10000000000000000001}},");
    std::fs::write(path("huis.ifcx"), &theirs).unwrap();
    let mut s = session(Folders::everywhere(), Some(&path("huis.ifcx")));
    s.execute("file.save", &json!({})).unwrap();
    assert_eq!(read("huis.ifcx"), theirs);
    // Someone else saves while it is open here: both stay.
    s.execute("wall.update", &json!({ "id": id, "length": 3 })).unwrap();
    std::fs::write(path("huis.ifcx"), theirs.replace("0000001}", "0000002}")).unwrap();
    assert!(s.execute("file.save", &json!({})).unwrap()["merged"].is_string());
    assert!(read("huis.ifcx").contains("1.10000000000000000002") && read("huis.ifcx").contains("3") && !read("huis.ifcx").contains("2.5"));
    // The same place: nothing is written.
    s.execute("wall.update", &json!({ "id": id, "length": 4 })).unwrap();
    let clash = read("huis.ifcx").replace("\"length\":3", "\"length\":5").replace("\"length\": 3", "\"length\": 5");
    std::fs::write(path("huis.ifcx"), &clash).unwrap();
    assert!(s.execute("file.save", &json!({})).unwrap_err().contains("overwrite: true"));
    assert_eq!(read("huis.ifcx"), clash);

    // A file of other software, with an older schema: ours goes into it as a whole, with what it belongs to, and nothing of
    // theirs changes.
    let foreign = r#"{ "header": {"id":"x"}, "imports": [{"uri":"https://github.com/OpenAEC-Foundation/ifcx-schema/releases/download/v2026.50.0/openaec.ifcx"}], "schemas": {}, "data": [ {"path":"site","attributes":{"x::y":1.10000000000000000001}} ] }"#;
    std::fs::write(path("vreemd.ifcx"), foreign).unwrap();
    let mut s = session(Folders::everywhere(), Some(&path("vreemd.ifcx")));
    s.execute("file.save", &json!({})).unwrap();
    assert_eq!(read("vreemd.ifcx"), foreign);
    let id = s.execute("wall.add", &json!({ "length": 1 })).unwrap()["id"].as_str().unwrap().to_string();
    s.execute("file.save", &json!({})).unwrap();
    let file: Value = serde_json::from_str(&read("vreemd.ifcx")).unwrap();
    assert!(read("vreemd.ifcx").contains("1.10000000000000000001") && !read("vreemd.ifcx").contains("2026.52.1") && read("vreemd.ifcx").contains("2026.50.0"));
    assert!(file["schemas"]["test::building"].is_object(), "{file}");
    assert_eq!(file["data"].as_array().unwrap().iter().find(|n| n["path"] == "building").unwrap()["children"][&id], json!(id));
    // Open it again and save: still not one byte.
    let after = read("vreemd.ifcx");
    let mut s = session(Folders::everywhere(), Some(&path("vreemd.ifcx")));
    assert_eq!(s.execute("document.inspect", &json!({})).unwrap()["walls"][0]["id"], json!(id));
    s.execute("file.save", &json!({})).unwrap();
    assert_eq!(read("vreemd.ifcx"), after);

    // A mark before the text, as some programs on Windows put there, is not for the module, and stays in the file.
    std::fs::write(path("merk.ifcx"), format!("\u{feff}{after}")).unwrap();
    let mut s = session(Folders::everywhere(), Some(&path("merk.ifcx")));
    s.execute("wall.update", &json!({ "id": id, "length": 8 })).unwrap();
    s.execute("file.save", &json!({})).unwrap();
    assert!(read("merk.ifcx").starts_with('\u{feff}') && read("merk.ifcx").contains('8'));

    // A file in an older format of the tool keeps it, and may become an .ifcx.
    std::fs::write(path("oud.walls"), "{\"walls\": [{\"id\":\"a\",\"length\":1}]}").unwrap();
    let mut s = session(Folders::everywhere(), Some(&path("oud.walls")));
    s.execute("file.save", &json!({})).unwrap();
    assert_eq!(read("oud.walls"), "{\"walls\": [{\"id\":\"a\",\"length\":1}]}");
    s.execute("wall.update", &json!({ "id": "a", "length": 9 })).unwrap();
    s.execute("file.save", &json!({})).unwrap();
    assert_eq!(read("oud.walls"), "{\"walls\":[{\"id\":\"a\",\"length\":9}]}");
    s.execute("file.save", &json!({ "path": path("nieuw.ifcx") })).unwrap();
    assert!(read("nieuw.ifcx").contains("test::wall"));
    // A list out of Excel starts with a mark that is no text.
    std::fs::write(path("in.csv"), "\u{feff}Gevel").unwrap();
    s.execute("wall.import", &json!({ "path": path("in.csv") })).unwrap();
    assert_eq!(s.execute("document.inspect", &json!({})).unwrap()["walls"][0]["name"], "Gevel");
    s.execute("edit.undo", &json!({})).unwrap();
    // An import that makes another document is in no file, so saving it does not write over the one that was open.
    let saved = read("nieuw.ifcx");
    s.execute("wall.add", &json!({ "length": 2 })).unwrap();
    assert!(s.execute("list.open", &json!({ "path": path("in.csv") })).unwrap_err().contains("unsaved"));
    assert!(s.execute("list.open", &json!({ "path": path("geen.csv"), "discard": true })).is_err());
    assert_eq!(s.execute("document.inspect", &json!({})).unwrap()["walls"].as_array().unwrap().len(), 2);
    s.execute("list.open", &json!({ "path": path("in.csv"), "discard": true })).unwrap();
    let seen = s.execute("document.inspect", &json!({})).unwrap();
    assert_eq!((&seen["path"], &seen["unsaved"], seen["walls"].as_array().unwrap().len()), (&Value::Null, &json!(true), 1));
    assert!(s.execute("file.save", &json!({})).is_err());
    assert_eq!(read("nieuw.ifcx"), saved);
    s.execute("file.open", &json!({ "path": path("nieuw.ifcx"), "discard": true })).unwrap();
    // An export does not go over the file that is open.
    assert!(s.execute("wall.export", &json!({ "path": path("nieuw.ifcx"), "overwrite": true })).unwrap_err().contains("is open here"));
    assert_eq!(read("nieuw.ifcx"), saved);
    // It opens, or it changes, and then cannot be written: the document is as it was, and works.
    std::fs::write(path("x.old"), "{}").unwrap();
    assert!(s.execute("file.open", &json!({ "path": path("x.old"), "discard": true })).unwrap_err().contains("cannot be written"));
    assert_eq!(s.execute("wall.update", &json!({ "id": "a", "name": "stuk" })).unwrap_err(), "This cannot be written.");
    assert_eq!(s.execute("document.inspect", &json!({})).unwrap()["walls"][0]["length"], 9);
    // Not understood: an error, and the document stays.
    std::fs::write(path("stuk.ifcx"), "{}").unwrap();
    assert!(s.execute("file.open", &json!({ "path": path("stuk.ifcx") })).unwrap_err().contains("not an IFCX file"));
    assert_eq!(s.execute("document.inspect", &json!({})).unwrap()["walls"][0]["length"], 9);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn documents_have_tabs_and_go_to_another_session() {
    let dir = std::env::temp_dir().join(format!("openaec-tabs-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let dir = dir.canonicalize().unwrap();
    let path = |name: &str| dir.join(name).display().to_string();
    let tabs = || {
        let close = Command::new("file.close", "Close the tab.").param("discard", json!({ "type": "boolean" }));
        let select = Command::new("document.select", "Another tab.").required("index", json!({ "type": "integer" })).needs_app();
        let commands = commands().into_iter().chain([close, select]).collect();
        Session::new("openaec-session-test", commands, Box::new(Script::new(BUNDLE, call).unwrap()), Folders::new(vec![dir.clone()], vec![dir.clone()]), None).unwrap()
    };
    let walls = |s: &mut Session| {
        let seen = s.execute("document.inspect", &json!({})).unwrap();
        (seen["walls"].as_array().unwrap().len(), seen["documents"].as_array().map_or(0, Vec::len), seen["unsaved"] == true)
    };
    let add = |s: &mut Session| s.execute("wall.add", &json!({ "length": 1 })).unwrap();
    let mut s = tabs();
    assert_eq!((s.kept(), walls(&mut s)), (Vec::<Value>::new(), (0, 1, false)));
    add(&mut s);
    s.execute("file.save", &json!({ "path": path("a.ifcx") })).unwrap();
    add(&mut s);
    s.execute("file.new", &json!({})).unwrap();
    add(&mut s);
    assert_eq!(walls(&mut s), (1, 2, true));
    s.execute("document.select", &json!({ "index": 0 })).unwrap();
    assert_eq!(walls(&mut s), (2, 2, true));
    assert!(s.execute("document.select", &json!({ "index": 2 })).unwrap_err().contains("no tab"));
    // A file that is open already comes to the front with its changes.
    s.execute("document.select", &json!({ "index": 1 })).unwrap();
    s.execute("file.open", &json!({ "path": path("a.ifcx") })).unwrap();
    assert_eq!(walls(&mut s), (2, 2, true));

    // An import that makes another document gets a tab of its own.
    std::fs::write(path("in.csv"), "Gevel").unwrap();
    s.execute("list.open", &json!({ "path": path("in.csv") })).unwrap();
    assert_eq!(walls(&mut s), (1, 3, true));
    s.execute("file.close", &json!({ "discard": true })).unwrap();
    s.execute("file.open", &json!({ "path": path("a.ifcx") })).unwrap();
    assert_eq!(walls(&mut s), (2, 2, true));

    // Closing shows the one that was in front before, not the one beside it.
    s.execute("document.select", &json!({ "index": 0 })).unwrap();
    s.execute("list.open", &json!({ "path": path("in.csv") })).unwrap();
    s.execute("file.close", &json!({ "discard": true })).unwrap();
    assert_eq!(s.front().path, Some(path("a.ifcx").into()));

    // Another session goes on with both, the same one in front, and can take the last change back.
    let mut other = tabs();
    let kept = s.kept();
    assert_eq!(kept.len(), 2);
    for one in &kept {
        other.execute("document.continue", one).unwrap();
    }
    assert_eq!(walls(&mut other), (2, 2, true));
    assert_eq!(other.front().path, Some(path("a.ifcx").into()));
    other.execute("edit.undo", &json!({})).unwrap();
    assert_eq!(walls(&mut other), (1, 2, false));
    other.execute("edit.redo", &json!({})).unwrap();
    // It has changes of its own in that file, so it does not take it again; and what was given is gone here.
    assert!(other.execute("document.continue", &kept[1]).unwrap_err().contains("other changes"));
    s.gave(&[true, false]);
    assert_eq!(walls(&mut s), (2, 1, true));
    // A new document next to it goes along, as whoever made it is about to use it.
    s.execute("file.new", &json!({})).unwrap();
    assert_eq!(s.kept().len(), 2);
    s.execute("file.close", &json!({})).unwrap();
    s.gave(&[true]);
    assert_eq!((s.kept().len(), walls(&mut s)), (0, (0, 1, false)));

    // Nobody uses it any more: what has a file is saved in it.
    other.save_all();
    let left: Vec<_> = other.kept().iter().map(|one| (one["path"].is_string(), one["unsaved"] == true)).collect();
    assert_eq!(left, [(false, true), (true, false)]);
    let mut again = session(Folders::everywhere(), Some(&path("a.ifcx")));
    assert_eq!(walls(&mut again).0, 2);
    // Only the file, as after a stop.
    let mut last = tabs();
    last.execute("document.continue", &json!({ "path": path("a.ifcx"), "chosen": false })).unwrap();
    assert_eq!(walls(&mut last), (2, 1, false));
    // Closing shows another one, and the last one leaves an empty document.
    other.execute("file.close", &json!({})).unwrap();
    assert_eq!(walls(&mut other), (1, 1, true));
    other.execute("file.close", &json!({ "discard": true })).unwrap();
    assert_eq!(walls(&mut other), (0, 1, false));
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_bundle_that_does_not_start_says_why() {
    assert!(Script::new("window.x = 1", call).err().unwrap().contains("window is not defined"));
}
