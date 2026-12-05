# @openaec/geotechniek-core

Headless Open Geotechniek Studio: CPT parsing and validation, **every calculation module of the app**, their PDF reports and the CPT report (sonderingsrapport), and **everything else the app does without a window**: reading every file the app opens, exports (GEF, CSV, GeoJSON, BRO-XML, IFCX), measurement edits with a log, BRO search, the capacity table and whole projects (open, save in the app's format, compute, report). Which app function is available where: [docs/API-dekking.md](../../docs/API-dekking.md). ESM for Node.js 22+ (`dist/index.mjs`) and for a browser or webview (`dist/browser.mjs`, no Node built-ins). No Tauri, desktop session or network dependency. Beta release: results are indicative.

The modules are not re-implemented: the package bundles the app's own module code (`apps/desktop/src/calc/modules/*/headless.ts`, listed in `calc/framework/headlessRegistry.ts`), so defaults, numbers, checks and reports are those of the app. `test/parity.json` pins this: the app test suite (`coreParity.test.ts`) computes it in the app, `test.mjs` checks the built package against it.

Build from the repository root:

```sh
npm --prefix apps/desktop ci
node scripts/build-core.mjs        # also regenerates src/generated/schemas.json
node --test packages/core/test.mjs
cd packages/core && npm pack
```

## Modules

| id | Module | CPTs | Report | In app |
| --- | --- | --- | --- | --- |
| `pile-bearing-capacity` | Paaldraagvermogen (NEN 9997-1 / NEN 6743, version per input) | required (`input.cptId`; the report also uses the other CPTs) | module | yes |
| `tension-pile` | Trekpalen (NEN 9997-1 art. 7.6.3) | required | module | yes |
| `laterally-loaded-pile` | Horizontale paalbelasting (CUR 166 bedding, N–M check) | none | module | yes |
| `driving-assessment` | Beoordeling kalendering (rule of thumb) | required | generic sheet | yes |
| `spread-foundation` | Fundering op staal (NEN 9997-1 art. 6.5) | layer proposal in the defaults | module | yes |
| `sheet-pile-wall` | Damwand en beschoeiing (NEN 9997-1, CUR 166) | layer proposal in the defaults | module | yes |
| `foundation-advice` | Funderingsadvies (bundles CPTs and calculations) | all CPTs + `calculations` | module | yes |
| `pad-foundation` | Poer op staal (EN 1997-1 Annex D) | none | generic sheet | no |
| `settlement` | Zetting van één laag (1D) | none | generic sheet | no |
| `kalendering` | Kalendering (empirical formula) | none | generic sheet | no |

"module": the PDF the app exports. "generic sheet": the app has no report for this module; the core writes a calculation sheet (input, checks, status) in the same house style. All modules: `listModules`, `moduleSchema`, `defaultInput`, `compute` and `report`.

## Contract

```js
import { listModules, moduleSchema, defaultInput, compute, report, cptReport, parseDocument } from '@openaec/geotechniek-core';

const cpt = parseDocument(gefText, 'S01.gef');           // or pass {content, filename}
listModules({ lang: 'en' });                              // [{id, name:{nl,en}, label, norm, status:'Beta release', version, inputVersion, cpts, report, inApp}]
moduleSchema('tension-pile');                             // JSON Schema 2020-12 with default values, descriptions and units (x-unit)
const input = { ...defaultInput('tension-pile', { cpts: [cpt] }), ftDKn: 100 };
const r = compute('tension-pile', input, { cpts: [cpt], lang: 'nl' });
// r = {moduleId, moduleVersion, inputVersion, ok, error?, status:{text,ok,pending}, checks:[{label,value,uc?,passes?}],
//      governingUc, passes, result (JSON-safe), validation:{valid,errors}, messages}
const pdf = await report('tension-pile', input, { cpts: [cpt], project: { title: 'Hal', project_number: 'P-12' }, lang: 'en' });
const cptPdf = await cptReport([cpt], { project: { title: 'Hal' }, sections: { testReport: true } });
```

| Function | Purpose |
| --- | --- |
| `listModules({lang})`, `getModule(id)`, `MODULE_IDS` | Module list with Dutch and English name, norm, status, package version and input version |
| `moduleSchema(id, {lang, cpt})` | Input JSON Schema, generated from the module's TypeScript input type (`scripts/gen-module-schemas.mjs`); defaults from `defaultInput` |
| `defaultInput(id, {cpts, cpt, project})` | The input the app makes for a new calculation (from the CPT when given) |
| `validateInput(id, input)` | Schema check; `compute` reports it in `validation`, `{strict:true}` rejects |
| `compute(id, input, {cpts, project, calculations, lang})` | Result, checks (unity check `uc`, passes at ≤ 1), governing u.c. and status line |
| `computeRaw` | The module's own result object (Maps, non-finite numbers) for in-process use |
| `report(id, input, {cpts, project, calculations, lang, brand, result})`, `reportSync` | PDF bytes (`Uint8Array`) |
| `cptReport(cpts, {project, sections, bores, lang, brand})` | The CPT report; offline by default (`sections.basemap: true` fetches the PDOK aerial photo as the app does) |
| `migrateInput(id, input, fromVersion)` | Brings stored input to the current input version and fills missing required fields from the defaults |
| `newCalculation(id, {cpts})` | `{moduleId, moduleVersion, inputVersion, input, cpts}`: what an integrating application stores |
| `cptLayers(cpt)`, `soilModel(cpts)`, `analyzeLayers` | Layer interpretation and the 3D soil model the modules use |
| `openApi()` | OpenAPI 3.1 description of the HTTP API (also `dist/openapi.json`) |
| `capacityTable(input, {cpts, config})`, `pilePlan` | Capacity table of a pile calculation; the two pile plan CSV files |

## Files, projects and BRO

```js
import { readFile, exportCpt, editCpt, broXml, broSearch, saveProject, computeProject, projectReports } from '@openaec/geotechniek-core';

readFile({ content, filename });                 // {kind: cpt|bore|gwp|dissipation|project, cpts|bore|gwp|..., validation}
exportCpt(cpt, 'gef' | 'csv' | 'json');           // {filename, mimeType, text, warnings}
editCpt(cpt, [{ op: { kind: 'trim-bottom', depth: 20 }, by: 'JB', reason: 'conus defect' }]);   // {cpt, log}
broXml([cpt], { supplement: { deliveryAccountableParty: '12345678', ... } });                  // {files, issues, supplements}
await broSearch({ min_lat, min_lon, max_lat, max_lon }, 'cpt');                                 // network
const text = saveProject({ meta: { title: 'Hal' }, cpts: [gef], bores: [bhr], calculations: [{ moduleId: 'pile-bearing-capacity', name: 'Paal', input }] });
computeProject(text);                             // every calculation with the project as context
await projectReports(text);                       // [{filename, bytes}]: CPT report (with bore logs) + per calculation
```

| Function | Purpose |
| --- | --- |
| `readFile(file)`, `parseCpts`, `parseBore`, `toBore` | Read a file as the app opens it (same routing, `types/sourceKind.ts`); BRO CPT XML, BHR-GT and GMW XML are read in Node with an XML reader (`src/dom-node.ts`) |
| `exportCpt`, `cptGeoJson`, `broXml` | GEF, CSV, snapshot, GeoJSON and BRO registration requests (with the checks of the export screen) |
| `editCpt`, `layerInterpretation`, `applyCoordinates` | Measurement edits with log; stored layer interpretation; coordinates file |
| `dissipation`, `magnetometer` | Dissipation tests (attach GEF tests, choices per test) and magnetometer analysis |
| `broSearch`, `broFetch` | BRO search in an area and fetch of CPT, BHR-GT and GMW objects (network) |
| `readProject`, `loadProject`, `saveProject`, `projectSummary` | The project file of the app (ifcgis-0.4 `.ifcgeo`; also `.ifcgis` and the IFCX form of the desktop app) |
| `computeProject`, `projectReports`, `projectIfcx`, `projectPlacements` | Compute and report a whole project; IFC5 (IFCX) model and subsurface; placed calculations as CAD entities |
| `OPERATIONS`, `runOperation(name, args)` | The operations table behind HTTP, MCP and `ogs call` |

A project is the text of the project file, `{content}`, or `{meta, cpts, bores, calculations, layout?, subsurface?}` where CPTs and bores may be sources (`{content, filename}`) and calculations are `{id, moduleId, name, input, placement?}`. Saving keeps what the core does not change (drawing, map layers, subsurface) as it was.

- **CPTs** are snapshots (`parseDocument`) or `{content, filename}` with GEF/JSON source text. A module with `cpts: "required"` uses `input.cptId`; without it the first supplied CPT is taken (reported in `messages`).
- **Language**: `lang` is one of `nl en de fr es it pt pl da sv` (the app's translations are bundled). Checks, status texts and number formats follow it; report texts are translated as far as the app translates them (much of the reports is Dutch, as in the app).
- **House style**: `brand` (`organization`, `accent`, `logoDataUrl`, `coverImage`, …) as in the app's report settings; default OpenAEC.
- **Versions**: `moduleVersion` is the package version (= app version). `inputVersion` is 1 for all modules; a later change of meaning gets a migration in `migrateInput`. Optional input fields keep a documented default, so input of older releases still computes.
- **Types**: `dist/index.d.ts`. Module inputs and results are typed as JSON; their shape is the module schema.

### Reports in Node: what differs from the app

The report code is the app's (jsPDF, vector figures, embedded symbol font, "BETA RELEASE" label). It uses no canvas, DOM or fetch on these paths, except:
- **Foundation advice, 3D soil model figure**: rendered with WebGL. In Node there is no WebGL, so these two figures and their legend are left out (the rest of the advice is complete). In a browser or webview with WebGL they are included.
- **CPT report, overview map**: offline by default (RD grid). With `sections.basemap: true` the PDOK aerial photo and cadastral map are fetched, as the app does.
- **House style images** (logo, cover, letterhead) must be PNG/JPEG data URLs; converting SVG or PDF to an image needs a canvas and is not done headless.
- PDF metadata (creation date, document id) differ per run, as in the app.

The bundle is large (about 7 MB unminified): it holds jsPDF, three.js (soil model), i18next and the translations of all ten languages.

## Command line: `ogs`

```sh
npx ogs modules [--lang en]
npx ogs schema tension-pile -o schema.json
npx ogs default tension-pile --cpt S01.gef -o input.json
npx ogs compute tension-pile input.json --cpt S01.gef [--project project.json] [--lang en] [-o result.json]
npx ogs report tension-pile input.json --cpt S01.gef -o rapport.pdf [--lang en]
npx ogs cpt-report S01.gef S02.gef -o sonderingen.pdf [--bore B1.xml] [--sondeerrapport] [--company bedrijf.json] [--basemap]
npx ogs read B1.xml                                   # any file the app opens
npx ogs export S01.gef --to csv -o S01.csv            # gef | csv | json
npx ogs bro search 51.812,4.659,51.816,4.664          # network
npx ogs project new --title Hal --cpt S01.gef --calc paal.json -o hal.ifcgeo
npx ogs project compute hal.ifcgeo
npx ogs project report hal.ifcgeo -o rapporten/
npx ogs ops                                           # every operation: HTTP path, MCP tool
npx ogs call project_ifcx args.json -o hal.ifcx       # any operation with the JSON of HTTP/MCP
npx ogs serve        # HTTP API
npx ogs mcp          # MCP server on stdio
```

`ogs help` lists every command. Without Node: the stand-alone program `ogs` (below).

`input.json` can also be a stored calculation `{moduleId, inputVersion, input, cpts}`; it is migrated first. `--calcs calcs.json` gives the other calculations of the project for the foundation advice. Exit code 2 when the module could not compute, 3 for `--strict` schema errors.

## Custom importers (#3)

`.modgru` is not a documented standard supported by this package. Map the actual file specification in trusted application code; no guessed format or uploaded executable is accepted.

```js
import { registerImporter, parseDocument } from '@openaec/geotechniek-core';
registerImporter({
  id: 'your-company-modgru-v1',
  matches: (_text, name) => name.toLowerCase().endsWith('.modgru'),
  parse: (text, filename) => yourDocumentedConverter(text, filename),
});
const cpt = parseDocument(sourceText, 'test.modgru');
```

The converter returns `{ id, metadata: { source_file }, points: [{ depth, qc?, fs?, rf?, u2?, inclination? }], position? }`. Depth is metres below the reference surface, qc/fs/u2 are MPa, rf is percent; position requires explicit RD metres. Preserve original metadata/quantities and report conversions. `parseDocument` validates the returned snapshot. Importer registration is process-local, trusted code only. HTTP/MCP clients cannot install plugins. A converter can alternatively write GEF or `.ifcgeo` for the existing file-open workflow.

Supported inputs: GEF-CPT text, BRO CPT XML and CPT JSON snapshots (`.ifcgeo`, `.json`); `readFile` also reads bores, wells, dissipation tests and project files. In Node the XML is read with `@xmldom/xmldom` behind the browser `DOMParser` interface; `test/file-parity.json` pins that the result equals the app's. GEF-BORE is available separately as `parseGefBore`; `decodeSource(Uint8Array)` decodes UTF-8/Windows-1252 with explicit conversion diagnostics. Validation diagnostics describe recovery; structural errors throw. `validateCpt` checks the snapshot contract, not geotechnical design suitability.

## HTTP API (v1 and v2)

```sh
node packages/core/dist/server.mjs          # or: npx ogs serve
# 127.0.0.1:8788, no auth unless OGS_API_TOKEN is set
OGS_API_TOKEN=your-existing-token node packages/core/dist/server.mjs
```

Configuration: `PORT` (8788), `OGS_HOST` (127.0.0.1), `OGS_API_TOKEN`. Any bind outside loopback requires a token. Use a TLS proxy for remote access; there is no CORS allowance. All endpoints are stateless and write no files. JSON bodies are limited to 8 MiB (v1) and 32 MiB (v2); request timeout is 120 seconds. Logs contain startup configuration, never imported file contents or tokens. The full description is `GET /openapi.json` (also `dist/openapi.json`). v1 is unchanged.

| Method | Path | Input / output |
| --- | --- | --- |
| GET | `/health` | Public `{status,version}` for runtime probes |
| GET | `/version` | `{version,api:1,apiVersions:[1,2]}` |
| GET | `/openapi.json` | OpenAPI 3.1 description |
| POST | `/parse` | v1: `{content,filename}` → `{cpt,validation}` |
| POST | `/validate` | v1: CPT snapshot → `{valid,errors}` |
| POST | `/pad-foundation` | v1: explicit design values and resistance factor → concept drained EC7 Annex D resistance |
| POST | `/settlement` | v1: `{thicknessM,stressIncreaseKpa,constrainedModulusMpa}` → result |
| GET | `/modules?lang=` | v2: module list |
| GET | `/modules/{id}` | v2: one module |
| GET | `/modules/{id}/schema?lang=` | v2: input JSON Schema with defaults and units |
| POST | `/modules/{id}/default` | v2: `{cpts?, cpt?}` → default input |
| POST | `/modules/{id}/compute[?strict=1]` | v2: `{input, cpts?, project?, calculations?, lang?}` → compute result (200 also when `ok:false`; 422 for schema errors with `strict`) |
| POST | `/modules/{id}/report` | v2: as compute, plus `brand?` → `application/pdf` |
| POST | `/cpt/report` | v2: `{cpts, bores?, project?, sections? ("sondeerrapport"), company?, lang?, brand?}` → `application/pdf` (bores only is allowed) |
| POST | `/cpt/layers` | v2: `{cpt, settings?}` → indicative layer interpretation |
| POST | `/files/read`, `/cpt/export`, `/cpt/geojson`, `/cpt/bro-xml`, `/cpt/edit`, `/cpt/coordinates`, `/cpt/dissipation`, `/cpt/layer-interpretation`, `/cpt/magnetometer`, `/cpt/soil-model` | v2 operations: files, exports and CPT edits |
| POST | `/bro/search`, `/bro/fetch` | v2 operations: BRO (network; 502 when BRO fails) |
| POST | `/pile/capacity-table`, `/pile/pile-plan` | v2 operations: capacity table, pile plan CSV |
| POST | `/project/read`, `/project/save`, `/project/compute`, `/project/report`, `/project/ifcx`, `/project/placements` | v2 operations: projects |

An operation answers JSON, one file (with its content type; warnings in `x-ogs-warnings`), or `{files: [{filename, mimeType, text | base64}], ...}` for several files. The request body is the JSON of the MCP tool with the same name; `GET /version` lists the operation paths.

When configured, supply `Authorization: Bearer …` except for health. Errors: 400 malformed JSON/input/unsupported format, 401 missing/invalid token, 404 unknown endpoint or module, 413 oversized input, 422 out-of-model calculation input, or a report of a calculation that cannot be computed. Validation of an invalid snapshot returns 200 with `valid:false`. These are model inputs, not a code-execution API.

Reproducible external HTTP, CLI and MCP client tests: `node --test packages/core/test.mjs` after building. Tests spawn the servers without opening a desktop UI.

## MCP / Claude

Transport: newline-delimited JSON-RPC over stdio, MCP 2024-11-05. Tools: `parse_gef`, `validate_cpt`, `settlement`, `pad_foundation`, and for all modules `list_modules`, `module_schema`, `default_input`, `compute_module` (checks and status; `full: true` adds the result object), `module_report` and `cpt_report` (PDF as an embedded `application/pdf` resource, base64), `cpt_layers`, plus one tool per operation (`ogs ops`): `read_file`, `cpt_export`, `cpt_geojson`, `bro_xml`, `cpt_edit`, `cpt_coordinates`, `cpt_dissipation`, `cpt_layer_interpretation`, `cpt_magnetometer`, `soil_model`, `bro_search`, `bro_fetch`, `capacity_table`, `pile_plan`, `project_read`, `project_save`, `project_compute`, `project_report`, `project_ifcx`, `project_placements`. Files come back as embedded resources (text or base64 blob). No prompts, file access, persistent state, mutation or undo: every tool takes its data as arguments. Launch permissions come from the host OS account; only `bro_search` and `bro_fetch` (and `cpt_report` with `sections.basemap`) use the network; their tools say so (`openWorldHint`).

Claude Desktop `claude_desktop_config.json` example (replace both absolute paths):

```json
{"mcpServers":{"geotechniek":{"command":"/absolute/path/to/node","args":["/absolute/path/to/open-geotechniek-studio/packages/core/dist/mcp.mjs"]}}}
```

Claude Code, from a checkout with built `dist`:

```sh
claude mcp add --transport stdio geotechniek -- node /absolute/path/to/packages/core/dist/mcp.mjs
```

The external stdio client is tested in CI. Claude Code 2.1.312 also connected successfully using `claude mcp list` in an isolated configuration on 2026-10-29. This health check establishes host connectivity; it does not establish Claude Desktop UI or an interactive connector. No installable Claude bundle or interactive MCP App is delivered.

With the installed app: `open-geo-studio --mcp` starts this MCP server (through the program `ogs` installed next to the app); the older Rust server is `--mcp-legacy`. `--mcp-studio` works in the open window and can add calculations of every app module. Use in Open CalcSheet Studio: see [docs/integratie-open-calcsheet-studio.md](../../docs/integratie-open-calcsheet-studio.md).

## Without Node: the program `ogs` and the installed app

The release has the stand-alone program `ogs` per platform (`ogs-<version>-windows-x64.zip`, `-linux-x64.tar.gz`, `-macos-universal.tar.gz`): the Node.js runtime and this package in one file (a Node single executable application, no native addons), so no Node installation or checkout is needed. The installers put it next to the application: Windows `C:\Program Files\Open Geotechniek Studio\ogs.exe`, Linux `/usr/bin/ogs` (deb; also in the AppImage), macOS `Open Geotechniek Studio.app/Contents/MacOS/ogs`. The installed application forwards to it, without opening a window (also on a server without a display):

```sh
open-geo-studio --headless compute pile-bearing-capacity input.json --cpt S01.gef
open-geo-studio --headless project report hal.ifcgeo -o rapporten
open-geo-studio --headless serve
open-geo-studio --mcp                      # MCP server of the core
```

On Windows the application is a GUI program: in a terminal `cmd` and PowerShell do not wait for it, so call `ogs.exe` directly for interactive use (or `start /wait`); MCP clients and scripts with redirected output can use either. `OGS_BIN` points the application to another `ogs`.

Build it yourself: `node scripts/build-ogs-exe.mjs [--smoke]` (after `build-core.mjs`) writes `packages/core/dist-bin/ogs[.exe]`; `--tauri` also places it as the Tauri sidecar (`apps/desktop/src-tauri/binaries/ogs-<target triple>`), which `tauri.ogs.conf.json` adds to the bundle (`bundle.externalBin`). `scripts/smoke-ogs.mjs <ogs> [--headless]` is the smoke test the release runs on every platform.

## Docker

`deploy/Dockerfile` builds an image with the HTTP API and the `ogs` command: `docker build -f deploy/Dockerfile -t geotechniek-core .`, then `docker run -p 8788:8788 -e OGS_API_TOKEN=… geotechniek-core` (a token is required, the container binds outside loopback) or `docker run --rm -v "$PWD:/work" -w /work geotechniek-core ogs compute …`. Releases publish it as `ghcr.io/openaec-foundation/geotechniek-core:<version>`.

## Calculation scope

`computePad` / `/pad-foundation` / `pad_foundation` implement the drained analytical
resistance method in EN 1997-1 Annex D for a rectangular horizontal foundation,
centric vertical compression, homogeneous soil and level ground. All input soil
parameters, surcharge and vertical load are **design values**. The caller supplies
`resistanceFactor`; there is no automatically selected Dutch National Annex factor
set. The 1.4 example value is a numerical example, not a Dutch preset. Inputs are
`widthM`, `lengthM`, `verticalDesignLoadKn`, `frictionDesignDeg`,
`cohesionDesignKpa`, `surchargeDesignKpa`, `effectiveUnitWeightKnM3`,
`resistanceFactor`. The model does not check concrete, settlement, sliding,
eccentricity, inclination or global stability. See the worksheet's explicit
norm/NA and factor notes before using results. `normalizeCpt` provides the
separate fixed-n=1 Qt/Fr/Bq/Ic reference analysis, not variable-exponent Qtn.

The scope, sources and limitations of the other modules are those of the app; see the `VERIFICATIE.md` and related notes next to each module in `apps/desktop/src/calc/modules/`.

## Source-preserving export and layer interpretation (2026.44.3)

`exportGef(cpt)` returns `{text,warnings}` using CUR GEF-CPT-Report 1.1.2 headers,
explicit separators, per-column voids, measured/corrected depth and GEF RD/NAP code
31000. Original numeric GEF columns are retained with normalized known units.
Invalid/ambiguous source layouts, invalid numeric tokens and omitted records stop
export rather than silently emitting a partial dataset. For a normalized BRO/JSON
snapshot the GEF export contains the core curve channels and explicitly warns
that the JSON snapshot retains the full original source metadata. No predrill
depth is inferred from the first sample. Differential CI reads both source and
exported synthetic/public examples with Bedrock 0.4.2 and pygef 0.14.1.

`analyzeLayers(cpt)` returns `{layers,provenance,warnings}`. Default minimum layer
thickness and depth hysteresis are 0.1 m; with hysteresis enabled a new class also
requires two consecutive points. Layer boundaries use adjacent depth midpoints;
void intervals remain gaps. `withLayerInterpretation(cpt,settings,manualLayers?)`
stores a separate interpretation in metadata; it never edits measurement points.
Manual ranges are validated for depth bounds, ordering, overlap and known zones.
The JSON export records source CPT/file, method, software version, settings and
edit time. These are indicative qc/Rf zones, not a verified soil description.

Legacy desktop-binary raw GEF/BRO import and GEF writing have been disabled.
Submit a validated `.ifcgeo` snapshot to that service; use this library or the
shared desktop exporter for GEF. The desktop window never starts Node; only
`open-geo-studio --headless` and `--mcp` start the separate program `ogs`.
