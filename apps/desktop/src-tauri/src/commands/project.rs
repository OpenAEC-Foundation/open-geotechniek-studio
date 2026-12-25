//! Een projectbestand als IFCX, voor de REST-server zonder venster. De app zelf opent en bewaart projecten met
//! `openaec_agent`, dat ook het werk van anderen bewaart.

use crate::ifcgis;

pub fn preview_project_ifcx_core(payload: serde_json::Value) -> Result<String, String> {
    // Validate the known schema, but retain the complete source payload in the
    // project node of the IFCX file. Typed rendering entities must not own the source data.
    let file: ifcgis::ProjectFile = serde_json::from_value(payload.clone())
        .map_err(|e| format!("invalid ifcgis payload: {e}"))?;
    let text = ifcgis::to_ifcx_json(&file).map_err(|e| format!("ifcgis serialize: {e}"))?;
    let mut value: serde_json::Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    *ifcgis::embedded_project_mut(&mut value).ok_or("IFCX without project data")? = payload;
    serde_json::to_string_pretty(&value).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_whole_project_is_in_the_ifcx() {
        let cpt = serde_json::json!({"id":"PROJECT-CPT","metadata":{"source_file":"source.gef","pre_excavated_depth_m":0.5},"points":[{"depth":1,"qc":2,"parameters":{"future":42}}]});
        let payload = serde_json::json!({"header":{"schema":"ifcgis-0.4","originating_system":"Open Geotechniek Studio","timestamp":"2026-10-29T00:00:00Z"},"project":{"type":"OpenGeoProject","title":"Synthetic","client":"","location":"","project_number":"","author":"","date":"2026-10-29"},"cpts":[cpt],"bores":[],"futureProjectField":{"retain":true},"calculations":[]});
        let mut preview = serde_json::from_str(&preview_project_ifcx_core(payload.clone()).unwrap()).unwrap();
        assert_eq!(ifcgis::embedded_project_mut(&mut preview).unwrap(), &payload);
    }
}
