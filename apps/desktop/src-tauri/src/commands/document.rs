//! Reading and writing a project file for the frontend. Saving goes through `openaec-file`: only what the user changed
//! changes in the file, and what someone else saved there in the meantime stays.

use std::path::Path;

use openaec_file::{Opened, Saved};

/// The text of the file exactly as it is: a byte order mark or other line endings belong to it.
#[tauri::command(async)]
pub fn document_read(path: String) -> Result<String, String> {
    openaec_file::read(Path::new(&path)).map_err(|e| format!("{path}: {e}"))
}

#[tauri::command(async)]
pub fn document_save(path: String, opened: Option<Opened>, ours: String, separate: Vec<String>, overwrite: bool) -> Result<Saved, String> {
    let separate: Vec<&str> = separate.iter().map(String::as_str).collect();
    openaec_file::save(Path::new(&path), opened.as_ref(), ours, &separate, overwrite).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A project as the app writes it, see src/store/projectSave.test.ts.
    const EVERYTHING: &str = include_str!("../../../src/store/__fixtures__/everything.ifcx");
    const SEPARATE: [&str; 1] = ["openaec::project::metadata"];

    fn saving(name: &str, meanwhile: &str, ours: &str) -> (Result<Saved, String>, String) {
        let path = std::env::temp_dir().join(format!("ogs-{name}-{}.ifcx", std::process::id()));
        let place = path.display().to_string();
        std::fs::write(&path, meanwhile).unwrap();
        let opened = Opened::new(&path, EVERYTHING.into(), EVERYTHING.into());
        let done = document_save(place.clone(), Some(opened), ours.into(), SEPARATE.map(String::from).to_vec(), false);
        let after = document_read(place).unwrap();
        std::fs::remove_file(path).unwrap();
        (done, after)
    }

    #[test]
    fn what_someone_else_saved_in_the_meantime_stays() {
        let change = |text: &str, from: &str, to: &str| { assert!(text.contains(from), "{from}"); text.replace(from, to) };
        let meanwhile = change(EVERYTHING, "\"data\": [", "\"data\": [\n    {\"path\":\"wall\",\"attributes\":{\"acme::cost\":12345678901234567890}},");
        let meanwhile = change(&meanwhile, "\"client\":\"Klant\"", "\"client\":\"Van een ander\"");
        let ours = change(EVERYTHING, "\"author\":\"AB\"", "\"author\":\"Van ons\"");

        let (done, after) = saving("merge", &meanwhile, &ours);
        assert!(done.unwrap().merged);
        let both = change(&meanwhile, "\"author\":\"AB\"", "\"author\":\"Van ons\"");
        // The changed node is written anew, so its layout may differ; what another tool wrote stays literally the same.
        let read = |text: &str| serde_json::from_str::<serde_json::Value>(text).unwrap();
        assert_eq!(read(&after), read(&both));
        assert!(after.contains("{\"path\":\"wall\",\"attributes\":{\"acme::cost\":12345678901234567890}}"));

        // Both changed the same field: nothing is written, and the message names the place.
        let theirs = change(EVERYTHING, "\"author\":\"AB\"", "\"author\":\"Van een ander\"");
        let (done, after) = saving("clash", &theirs, &ours);
        assert!(done.unwrap_err().contains("author"));
        assert_eq!(after, theirs);
    }
}
