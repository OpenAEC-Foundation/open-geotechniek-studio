**English** · [Nederlands](README.nl.md)

<div align="center">

# Open Geotechniek Studio

**Read Dutch CPTs and boreholes, place them on the map and the site plan, and turn them into reports and pile calculations you can check line by line.**

[![Release](https://img.shields.io/github/v/release/OpenAEC-Foundation/open-geotechniek-studio?label=release&color=D97706)](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/releases/latest)
[![CI](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/OpenAEC-Foundation/open-geotechniek-studio)](#license)
![Languages](https://img.shields.io/badge/languages-10-informational)

### [Download](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/releases/latest)

![A CPT opened on the Home tab: cone resistance, sleeve friction and friction ratio against depth in m NAP, with the indicative soil zones and the location map](docs/images/readme/hero.png)

</div>

Open Geotechniek Studio is a desktop app for geotechnical engineers and consultants in the Netherlands. It reads CPTs (GEF and BRO-XML) and boreholes (BRO BHR-GT), fetches them from the national subsurface register on a map, places them on a site plan, and produces PDF reports and concept pile calculations.

It runs as a desktop app on Windows, macOS and Linux.

## Try it

[Download the installer](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/releases/latest) for your platform and start the app. Open a `.gef` or BRO `.xml` file, or go to **Map** and choose **Load area** to fetch every CPT and borehole around you from the BRO.

## Download

Every release is on the [releases page](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/releases/latest).

| Platform | Installer |
|----------|-----------|
| **Windows** | `.exe` installer (x64, NSIS) |
| **macOS** | `.dmg` (universal: Apple silicon and Intel) |
| **Linux** | `.deb`, `.AppImage` (x64) |

The OpenAEC launcher keeps the app up to date; without it, install a new version over the old one. Your projects are ordinary files and stay where they are. Every file is signed: Windows with Authenticode and a timestamp, macOS with a Developer ID and notarized by Apple, Linux with the OpenAEC OpenPGP key and a build attestation. `SHA256SUMS.txt` lists the checksum of every file.

## Why use it?

- **Free and open.** MIT licence. No licence fees, no account, no lock-in.
- **Open formats.** GEF and BRO-XML in, GEF, CSV and GeoJSON out; a whole project is one `.ifcx` file (IFC5 JSON) that you can read yourself.
- **BRO and PDOK on the map.** Load the CPTs and boreholes in an area with one click, on aerial photos, buildings, parcels and elevation.
- **Reports you can hand over.** Cover, coordinate table, overview map and one page per CPT, in the OpenAEC house style.
- **Calculations you can check.** Every pile calculation shows its formula, the filled-in values and the outcome, next to the input.
- **Verified where it counts.** The lateral pile kernel matches closed-form solutions and an independent solver to within 0.005 %.
- **Works with an AI assistant.** Whatever you do with a button, an assistant can do too, in the open window. You see what it does and take it back with Ctrl+Z.

## Screenshots

| | |
|---|---|
| ![A CPT with qc, fs and Rf against depth and the indicative soil zones](docs/images/readme/hero.png) **A CPT with indicative soil zones** | ![A BRO borehole with soil layers, admixtures and humus content](docs/images/readme/borehole.png) **A BRO borehole with its soil layers** |
| ![The PDF report with cover, coordinate table and a page per CPT](docs/images/readme/report.png) **The PDF CPT report** | ![A site plan on A3 paper with a grid of CPTs and the title block](docs/images/readme/site-plan.png) **A site plan with a CPT grid** |
| ![A 3D soil model interpolated between seven CPTs, with an NAP scale](docs/images/readme/soil-model-3d.png) **A 3D soil model from the CPTs** | ![The 3D soil model cut open, with the CPT columns, cone resistance and bearing layer](docs/images/readme/soil-model-3d-section.png) **The 3D model cut open at the CPTs** |

The screenshots show the Dutch interface.

## CPTs and boreholes

- **GEF 1.x and BRO-XML.** CPT_O and CPT_O_DP, and boreholes from BHR-GT. Dissipation tests (GEF-DISS) join their CPT, with the pore pressure decay and t50. Import messages stay with the project and can be exported as CSV or JSON.
- **The CPT chart.** Cone resistance qc, sleeve friction fs, friction ratio Rf and pore pressure u2 against depth in m NAP, with indicative qc/Rf soil zones. The zones are indicative; they are not a normalised classification.
- **Many CPTs side by side.** Scale the columns with the zoom, or fit them to the window.

## Map and site plan

- **Map.** PDOK background maps, aerial photos 2016–2025, BAG buildings, cadastral parcels, zoning plans, BGT and elevation, with a live measuring tool. Load the BRO CPTs and boreholes in the visible area.
- **Site plan.** A fixed A2 or A3 sheet at a true scale, with CPT markers, a CPT grid, dimension lines, RD coordinate tags, overlays from PDF or images, snapping to buildings and parcels, and a title block.

**Ground on camera** (on a phone: open the web app with `#grondcamera` after the address) shows the
camera image with the soil column of GeoTOP at your position, with the accuracy of the position and
of the model. With **Shaft** you look into a round shaft under your feet: its wall shows the layers at
their depth and follows the tilt of the phone. Its place in the image is approximate.

## 3D soil model

- **Built from the CPTs.** Every CPT with RD coordinates becomes a column in its layer colours, with the cone resistance beside it. Between the CPTs the soil type per cell is interpolated by inverse-distance weighted voting. The model is indicative: between CPTs the layering is an assumption.
- **Bearing layer and pile toes.** The top of the bearing layer per CPT, as an interpolated surface, and the pile toe levels from the pile calculations.
- **Look inside.** Vertical exaggeration, opacity, a section along either axis, cutting away from the top, and soil types on and off.
- **Views and export.** 3D, top, front and side views, and the image as PNG.

## IFC5 (IFCX) export

- **The whole site investigation in one open file.** The IFC tab or the 3D model exports the project as IFC5 (IFCX alpha), the JSON format of the next IFC generation, following the geotechnical examples of buildingSMART.
- **CPTs** as `IfcBorehole` with their metadata, the full qc, fs, Rf and u2 series and the layer interpretation, each layer in its soil colour.
- **3D ground model** as `IfcGeomodel` with one `IfcGeotechnicalStratum` per soil type, linked to the CPT layers it is based on, plus the top of the bearing layer and the piles from the pile calculations.
- **Georeferenced** in RD (EPSG:28992), NAP (EPSG:5709) and WGS84, so an openBIM platform places it on the map.

![The exported IFCX in the buildingSMART IFC5 viewer: CPTs, soil strata and model tree](docs/images/readme/ifcx-viewer.png)

## Pile calculations

The calculations are **concept**: they show every step but do not replace a checked design.

- **Bearing capacity of a single pile.** Steel, concrete and timber piles, including timber with a concrete extension. The sheet shows the input and the CPT next to the worked-out output, with a print preview and PDF.
- **Capacity table.** Rc;net;d per CPT for a range of pile sizes and toe levels. Enter the capacity you need, such as 500–1000 kN, and see per size the shortest pile that reaches it and how much the toe level varies between CPTs. The report takes a few worked examples followed by the tables.
- **Laterally loaded pile.** A beam on linear or non-linear soil springs, with layer correction. The input is a drawing of the section with its reinforcement and levels in m NAP. The output has the diagrams of displacement, moment (on the tension side) and shear, the soil reaction per layer, the N–M interaction and a PDF report. See the [verification](apps/desktop/src/calc/modules/laterally-loaded-pile/VERIFICATIE.md).
- **Driving record assessment.** The expected blow count per interval from the CPT, the pile size and the hammer energy (rule of thumb N = interval · D² · qc / E), next to the blows counted on site. It checks whether the driving record fits the CPT; it is not a bearing capacity calculation, and a difference of up to about 50 % is normal.
- **Settings per calculation.** Pile factors (table or project value), standard size series, subgrade values and pu profiles per soil type.

The supported pile systems and their limits are in [PAALSOORTEN.md](apps/desktop/src/calc/modules/pile-bearing-capacity/PAALSOORTEN.md) and [HISTORISCHE-NORMEN.md](apps/desktop/src/calc/modules/pile-bearing-capacity/HISTORISCHE-NORMEN.md).

## Interoperability

| Format | Open | Save / export |
|--------|------|---------------|
| **GEF** (`.gef`) | Yes | Yes, GEF-CPT 1.1.2 |
| **BRO-XML** CPT and BHR-GT | Yes | No |
| **Project** (`.ifcx`) | Yes | Yes |
| **IFCX** | Yes | Yes, experimental snapshot |
| **IFC4x3** (STEP) | Yes, to inspect | No: the old export was not schema-valid and is switched off |
| **CSV**, **GeoJSON** | No | Yes |
| **PDF** | No | Yes: CPT report, site plan, pile reports |

A project file keeps the CPTs, the import messages, the site plan and the calculations, each as a node of its own. What other software put in the file stays when you save, and so do changes someone else saved in the meantime. Older `.ifcgeo` and `.ifcgis` projects still open and keep their format; **Save as** turns them into `.ifcx`.

## Connect to AI

An AI assistant uses the same commands as the buttons: open files, add and change calculations, make reports and save. With the app open it works in the document in front; you see every change and can undo it.

1. Click **AI** in the status bar and copy the line for your assistant, or run `geo-cli connect`.
2. Choose there too whether an assistant may come in, which folders it may use and what happens when the app is closed.

The link works on your own computer only, with a key that is new at every start. With the OpenAEC launcher installed, the choice you made there counts. See [docs/API.md](docs/API.md).

## Shared Linux environment

The Linux app also runs in a shared, streamed environment such as OpenAEC Linux in the
SuperCloud. One image holds all tools there, so this app has no Docker image of its own: the
AppImage of each release is unpacked with `--appimage-extract` and started with `AppRun [file]`.
It needs no FUSE, GPU, tray, keyring or notification service. Every release is started this way
before it is published; the release notes give its memory use at rest.

| Variable | Meaning |
|---|---|
| `OPENAEC_BEHEERD=1` | The environment looks after versions. The app itself never checks for updates |
| `OPENAEC_MAP` | Folder of the user; the file dialogs start here |
| `OPENAEC_TAAL` | Language, such as `nl` or `en` |
| `OPENAEC_MCP_POORT`, `OPENAEC_MCP_GEHEIM` | Fixed port on `127.0.0.1` and secret (16 characters or more) with which the environment reaches the open app: `/v1/tools/{command}` and `/mcp`, with `Authorization: Bearer <secret>`. Requests from a web page are refused |

On `SIGTERM` the app writes every changed project to `Herstel` in `OPENAEC_MAP` and stops. The
files the user opened stay as they are.

The app sends no usage statistics. It connects only for what the user asks for: BRO and PDOK
(CPTs, boreholes, maps, addresses), the map backgrounds, the subsurface models, the feedback form
and, after signing in, the company environment.

## Command line

`geo-cli` is installed next to the app and does its work without a window: read GEF and BRO-XML, add and change calculations, and write reports and `.ifcx`. A script, an AI assistant and another program use the same commands; `geo-cli commands` lists them.

```
geo-cli commands
geo-cli run --in project.ifcx --cmd 'calculation.add={"module":"tension-pile"}' --cmd 'report.export={"path":"C:/work/report.pdf"}' --out project.ifcx --overwrite
geo-cli mcp --headless --read-root C:/work --write-root C:/work
geo-cli serve
```

`mcp` and `serve` only read and write in the folders you name. Without `--headless`, `mcp` works in the open app, and so does `serve`; `geo-cli send` gives the open app one command. While the app is closed they share one server without a window, and the app takes over what is open there when it starts. `geo-cli headless --stop` saves and stops that server. The overview map in a report shows the RD grid without an aerial photo, because the module has no network access.

## Testing and reliability

- **707 unit and component tests in 86 files** in `apps/desktop/src`, run with Vitest on every pull request and push to `main`.
- **35 comparisons for the lateral pile kernel** against closed-form solutions (Hetényi, Matlock & Reese) and an independent finite-difference solver, in `verification.test.ts`.
- **Bearing capacity regression** against an external reference calculation (`984.pdf`) and 100 public reference cases, in the `verification-984*` and `public-reference` tests.
- **Release checks**: synchronised versions, Blueprint assets, signatures of every installer and the native SDK on Windows, macOS and Linux.

Count sources: `npx vitest run` in `apps/desktop` on `main`, and the files named above.

## Current limitations

- **The calculations are concept.** They are indicative and carry a concept mark on screen and in every PDF.
- **The lateral pile has no standard p-y curves for clay and sand.** It uses linear springs or a hyperbolic project law; the published reference cases that need those curves are listed but not yet compared.
- **The calculation modules and their reports are in Dutch only.** The rest of the interface is available in ten languages.
- **Updates come through the OpenAEC launcher.** Without the launcher, install a new version over the old one.
- **IFC4x3 export is switched off.** Use the IFCX snapshot until a schema-valid export is back.

Found something? [Open an issue](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/issues).

## Under the hood

A Tauri 2 desktop app with a React and TypeScript interface; the CPT parsers, plots and native reports are Rust crates from [crates-warehouse](https://github.com/OpenAEC-Foundation/crates-warehouse). The same GEF/BRO parser also runs as a headless [Node core with HTTP API and MCP](packages/core/README.md) and a [native C ABI SDK](packages/native/README.md); see the [capability matrix](docs/READINESS.md). The shared look, fonts and icons come from [OpenAEC Blueprint](https://github.com/OpenAEC-Foundation/OpenAEC-Blueprint); the pinned source commit is in `apps/desktop/src/styles/blueprint/SOURCE.json`.

## Contributing

- **Try it on a real project** and report bugs or missing features as an [issue](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/issues/new). Describe what you did, what you expected and what happened. The feedback button in the app opens an issue for you.
- **Share test files.** GEF and BRO files that read wrongly are the most useful bug reports.
- **Write code.** Open an issue first for a larger change, then a pull request. Interface changes follow [OpenAEC Blueprint](https://github.com/OpenAEC-Foundation/OpenAEC-Blueprint).

## Quick start (developers)

```bash
git clone https://github.com/OpenAEC-Foundation/crates-warehouse.git
git clone https://github.com/OpenAEC-Foundation/open-geotechniek-studio.git
cd open-geotechniek-studio/apps/desktop
npm ci
npm run tauri dev
```

Requires Node.js 22, Rust stable and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. `crates-warehouse` must sit next to this repository. `npm test` runs the tests; `python scripts/build_readme_images.py --check` checks the README images.

For the SuperCloud workspace, `npm run build:platform` in `apps/desktop` creates
`dist-platform/` with relative asset paths and `mcp-tools.json`. It uses the host's
Docs ids, expected versions, read-only state, settings, language and theme. The
assistant calls the shared Studio operations through `window.__OPDS_APP__`;
filesystem operations and saving to Docs remain user actions. PDF/CSV/image exports
are downloads. External BRO/PDOK map data and account/extension settings are
unavailable in this managed bundle.

After building, run `node scripts/serve-platform-test.mjs` from the repository root
and open `http://127.0.0.1:3022`. The synthetic host runs the actual bundle in an
opaque-origin `sandbox="allow-scripts allow-modals"` iframe with network fetches
disabled. Its buttons verify the assistant, versioned saves, Save As, read-only
files, host failures and late host injection (`?late=1`). No real Docs files or
accounts are used. `node scripts/check-platform.mjs` checks the emitted bundle;
CI runs this check on every PR. The platform bundle still needs a reviewed release
tag and acceptance in a real SuperCloud environment before #28/#39 can close.

Versions follow the OpenAEC scheme `YYYY.W.N`: year, ISO week without a leading zero, and a number within the week that starts at 0, such as `2026.45.5`. `python scripts/version.py --next` sets the next version; a tag `vYYYY.W.N` starts the signed release. See [docs/RELEASE.md](docs/RELEASE.md) for signing and candidate builds.

Open Geotechniek Studio is part of the [OpenAEC Foundation](https://github.com/OpenAEC-Foundation) family of apps. CPT and borehole data come from [BRO](https://basisregistratieondergrond.nl/) and the map layers from [PDOK](https://www.pdok.nl/).

## License

MIT. See [LICENSE](LICENSE).

## Trademarks

Windows, macOS and other names of operating systems and services are trademarks of their owners. Open Geotechniek Studio is an independent project and is not affiliated with, endorsed by or sponsored by them.
