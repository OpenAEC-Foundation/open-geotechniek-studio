# ogs-dwg

The DWG and DXF export of the site drawing of Open Geotechniek Studio.

The screen puts the drawing together as a flat list of entities per layer. This crate turns that list into a CAD
document and gives it back as bytes. It reads no files and uses no network, so the same code runs in two places:

- the desktop app, the REST API and the command line use it as a Rust library (`apps/desktop/src-tauri`);
- the browser uses it as WebAssembly (`apps/desktop/src/dwg/ogs-dwg.wasm`, loaded by `dwgExport.ts`).

After a change here, build the WebAssembly file again and commit it:

```
rustup target add wasm32-unknown-unknown
node scripts/build-dwg-wasm.mjs
```

CI checks that the committed file was built from these sources (`node scripts/build-dwg-wasm.mjs --check`), and
builds it once more to run the tests of the screen against it.
