// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
// The module of the tool for the program without a window. In build.rs:
//
//     mod openaec_bundle;
//     fn main() {
//         openaec_bundle::module("..");
//         tauri_build::build()
//     }

/// Bundle src/module/module.ts in the folder `web` to one file. Only building needs Node, with `npm ci` done there.
pub fn module(web: &str) {
    let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").expect("cargo gives OUT_DIR")).join("module.js");
    for watched in ["src", "package.json"] {
        println!("cargo:rerun-if-changed={web}/{watched}");
    }
    let done = std::process::Command::new("node").current_dir(web).args(["src/openaec-kit/bundle.mjs", "src/module/module.ts"]).arg(&out).status();
    match done {
        Ok(status) => assert!(status.success(), "The module of the tool was not bundled: see above. When esbuild is missing, run `npm ci` in {web}."),
        Err(why) => panic!("Node did not start ({why}). Building needs it; the program itself does not."),
    }
}
