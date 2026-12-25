//! Reads a project whose parts are nodes of their own. The app writes that layout in
//! `src/ifcx/projectNodes.ts`; change them together. The result is the project as the older formats have it.

use std::collections::BTreeMap;

use serde_json::{json, Map, Value};

const G: &str = "openaec::geotechniek::";
const CHANNELS: [(&str, &str); 6] = [
    ("depth_nap", "cpt::depthNap"), ("qc", "cpt::qc"), ("fs", "cpt::fs"), ("rf", "cpt::rf"), ("u2", "cpt::u2"), ("inclination", "cpt::inclination"),
];
const DRAWING_LISTS: [(&str, &str); 6] = [
    ("markers", "marker"), ("rasters", "raster"), ("lines", "line"), ("coord_tags", "coordTag"), ("vlakken", "area"), ("notes", "note"),
];

fn own<'a>(attributes: &'a Map<String, Value>, term: &str) -> Option<&'a Value> {
    attributes.get(&format!("{G}{term}"))
}

fn cpt(attributes: &Map<String, Value>) -> Option<Value> {
    let mut cpt = own(attributes, "cpt::record")?.as_object()?.clone();
    let depths = own(attributes, "cpt::depth")?["value"].as_array()?;
    let mut points: Vec<Map<String, Value>> = depths.iter().map(|d| Map::from_iter([("depth".into(), d.clone())])).collect();
    for (field, term) in CHANNELS {
        let Some(series) = own(attributes, term) else { continue };
        for (i, value) in series["value"].as_array().into_iter().flatten().enumerate() {
            let at = series["index"].get(i).and_then(Value::as_u64).map_or(i, |at| at as usize);
            if let Some(point) = points.get_mut(at) {
                point.insert(field.into(), value.clone());
            }
        }
    }
    for item in own(attributes, "cpt::points").and_then(Value::as_array).into_iter().flatten() {
        let at = item["index"].as_u64().map(|at| at as usize);
        if let (Some(point), Some(fields)) = (at.and_then(|at| points.get_mut(at)), item["fields"].as_object()) {
            point.extend(fields.clone());
        }
    }
    cpt.insert("points".into(), json!(points));
    Some(cpt.into())
}

/// The project in `raw`, or nothing when no node of it is ours.
pub fn project(raw: &Value) -> Option<Value> {
    let mut nodes: Vec<Map<String, Value>> = Vec::new();
    let mut at: BTreeMap<&str, usize> = BTreeMap::new();
    for node in raw.get("data")?.as_array()? {
        let Some(attributes) = node.get("attributes").and_then(Value::as_object) else { continue };
        // The same path twice is one node; the last value counts.
        let i = *at.entry(node.get("path")?.as_str()?).or_insert_with(|| { nodes.push(Map::new()); nodes.len() - 1 });
        nodes[i].extend(attributes.clone());
    }
    let root = nodes.iter().find(|a| own(a, "project").is_some())?;
    let info = &own(root, "project")?;
    let meta = root.get("openaec::project::metadata").cloned().unwrap_or(Value::Null);
    let carried = own(root, "carriedOver").and_then(Value::as_object).cloned().unwrap_or_default();
    let text = |value: &Value| value.as_str().unwrap_or_default().to_string();
    let mut about = carried.get("project").and_then(Value::as_object).cloned().unwrap_or_default();
    about.insert("type".into(), "OpenGeoProject".into());
    for (field, value) in [
        ("title", &meta["name"]), ("project_number", &meta["number"]), ("client", &meta["client"]), ("author", &meta["author"]),
        ("location", &info["location"]), ("date", &info["date"]),
    ] {
        about.insert(field.into(), text(value).into());
    }
    let texts: Map<String, Value> = ["introduction", "levelling", "groundwater"].into_iter()
        .filter_map(|key| Some((key.to_string(), info.get(key)?.clone()))).collect();
    if !texts.is_empty() {
        about.insert("report_texts".into(), texts.into());
    }
    let all = |term: &str| nodes.iter().filter_map(|a| own(a, term).cloned()).collect::<Vec<_>>();

    let mut project = carried;
    project.entry("header").or_insert_with(|| json!({ "schema": "ifcgis-0.4", "originating_system": "Open Geotechniek Studio", "timestamp": "" }));
    project.entry("crs").or_insert_with(|| json!({ "epsg": 28992, "name": "Amersfoort / RD New" }));
    project.insert("project".into(), about.into());
    project.insert("cpts".into(), nodes.iter().filter_map(cpt).collect());
    project.insert("bores".into(), all("bore").into());
    project.insert("calculations".into(), all("calculation").into());
    if let Some(map) = own(root, "map") {
        project.insert("gis".into(), map.clone());
    }
    if let Some(mut drawing) = all("drawing").into_iter().next() {
        let objects = all("drawingObject");
        let of = |kind: &str| objects.iter().filter(|o| o["objectType"] == kind).map(|o| {
            let mut object = o.clone();
            object.as_object_mut().map(|o| o.remove("objectType"));
            object
        }).collect::<Vec<_>>();
        for (field, kind) in DRAWING_LISTS {
            drawing[field] = of(kind).into();
        }
        drawing["overlay"] = of("overlay").into_iter().next().unwrap_or(Value::Null);
        project.insert("tekening".into(), drawing);
    }
    if let Some(block) = all("titleBlock").into_iter().next() {
        project.insert("title_block".into(), block);
    }
    if let Some(node) = nodes.iter().find(|a| own(a, "subsurface").is_some()) {
        let mut subsurface = own(node, "subsurface")?.clone();
        for part in ["regis", "geotop", "wells"] {
            subsurface[part] = own(node, &format!("subsurface::{part}")).cloned().unwrap_or(Value::Null);
        }
        project.insert("subsurface".into(), subsurface);
    }
    Some(project.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `everything.ifcx` and `everything.json` are made and compared by src/store/projectSave.test.ts.
    #[test]
    fn reads_what_the_app_writes() {
        let file: Value = serde_json::from_str(include_str!("../../src/store/__fixtures__/everything.ifcx")).unwrap();
        let expected: Value = serde_json::from_str(include_str!("../../src/store/__fixtures__/everything.json")).unwrap();
        let project = project(&file).unwrap();
        for (key, value) in expected.as_object().unwrap() {
            assert_eq!(&project[key], value, "{key}");
        }
    }

    #[test]
    fn a_file_of_other_software_has_no_project() {
        assert!(project(&json!({ "header": {}, "data": [{ "path": "wall", "attributes": { "acme::cost": 1 } }] })).is_none());
    }
}
