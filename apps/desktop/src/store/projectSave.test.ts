import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCalculationsStore } from "../calc/framework/store";
import { emptySubsurface } from "../components/soil3d/subsurface/data";
import { useSubsurfaceStore } from "../components/soil3d/subsurface/store";
import { nodesText, pathsFrom, writeNodes } from "../ifcx/projectNodes";
import { documentIfcxText } from "../ifcx/documentIfcx";
import { parseProjectFile } from "../types/projectFile";
import { content, startTestScreen, stubWasm } from "../module/testScreen";
import { drawingChosen, flush, openedFile } from "../module/screen";
import { saveKinds, saveProjectTo } from "./projectSave";
import { consumePendingTekeningRestore, forgetTekening, setPendingTekeningRestore, setLatestTekening, type TekeningFullState } from "./tekeningState";
import { newProjectDocument, openContentByFilename, useCptStore, type ProjectDocument } from "./useCptStore";

vi.mock("../utils/platform", () => ({ IS_TAURI: false }));

const repo = resolve(__dirname, "../../../..");
const check = join(repo, "openaec/check/check_ifcx_lossless.py");
const shared = readFileSync(join(repo, "openaec/check/shared.ifcx"), "utf8");
const python = ["python3", "python"].find((name) => { try { execFileSync(name, ["-c", ""], { stdio: "ignore" }); return true; } catch { return false; } });

/** Het controlescript dat elke OpenAEC-tool gebruikt. */
function lossless(...texts: string[]): string {
  const folder = mkdtempSync(join(tmpdir(), "ogs-ifcx-"));
  const files = texts.map((text, i) => { const path = join(folder, `${i}.ifcx`); writeFileSync(path, text); return path; });
  try { return execFileSync(python!, [check, ...files], { encoding: "utf8" }).trim(); } catch (e) { return String((e as { stdout: string }).stdout); }
}

const cpt = {
  id: "S01", position: { x_rd: 120000.123, y_rd: 450000.5, z_nap: -0.42 },
  metadata: { source_file: "S01.gef", date: "2026-11-01", ground_level_nap: -0.42, extra: { PROJECTNAME: "Hal [1,2]" }, measurements: [{ name: "x", value: null, unit: "m" }] },
  points: [
    { depth: 0.02, depth_nap: -0.44, pre_excavated: true, parameters: { "1": 0.02, "2": null } },
    { depth: 0.04, depth_nap: -0.46, qc: 1.23456789012, fs: 0.01, rf: 0.81, u2: -0.002, inclination: 0.1, parameters: { "1": 0.04, "99": 42 } },
    { depth: 0.04, qc: 2 },
    { depth: 0.06, qc: 0, fs: 0 },
  ],
  dissipation_tests: [{ id: "d1", depth: 5, points: [{ time_s: 1, u2: 0.2 }] }],
};
const bore = { id: "B01", position: { x_rd: 120010, y_rd: 450010 }, final_depth: 3, layers: [{ top_depth: 0, base_depth: 3, soil_name: "zand", secondary: [{ label: "Kalk", value: "ja" }] }], metadata: { source_file: "B01.xml" } };
const drawing: TekeningFullState = {
  paperSize: "A2", scale: 250, center: { lat: 52.1, lon: 4.6, zoom: 19 },
  markers: [{ id: "S1", kind: "sondering", lat: 52.1, lon: 4.6, soort: "DKMP" as never }, { id: "B1", kind: "bore", lat: 52.2, lon: 4.7 }],
  rasters: [{ id: "R1", centerLat: 52.1, centerLon: 4.6, rows: 2, cols: 3, spacingX: 10, spacingY: 12, rotation: 5, hideInExport: true, labelPrefix: "S", labelStart: 4, maxSpacing: 25 }],
  lines: [{ id: "l1", kind: "dimension", lat1: 1, lon1: 2, lat2: 3, lon2: 4, color: "#1F4FA8" }],
  coordTags: [{ id: "c1", lat: 1, lon: 2, label: "A" }],
  vlakken: [{ id: "v1", points: [{ lat: 1, lon: 2 }, { lat: 2, lon: 2 }, { lat: 2, lon: 3 }], fillColor: "#ff0000", strokeColor: "#000000" }],
  notes: [{ id: "n1", lat: 1, lon: 2, text: "Let op: [1, 2,3] \"kabel\"" }],
  overlay: { id: "o1", name: "plattegrond.png", kind: "image", src: "data:image/png;base64,AAAA", widthMeters: 40, centerLat: 52, centerLon: 4, rotation: 90 },
  logo: "data:image/png;base64,BBBB",
  titleBlock: { project: "Hal", projectNumber: "P1", address: "Kade 1", drawingNumber: "T1", scale: "1:250", date: "2026-11-02", drawnBy: "AB", checkedBy: "CD", version: "B" },
};

/** Een project met alles wat de app kan maken. */
function everything(): string {
  newProjectDocument();
  const id = useCptStore.getState().activeDocId!;
  useCptStore.setState((s) => ({ documents: s.documents.map((d) => (d.id === id && d.kind === "project" ? {
    ...d, cpts: new Map([["S01", cpt as never], ["S02", { ...cpt, id: "S02" } as never]]), bores: new Map([["B01", bore as never]]),
    meta: { title: "Alles", client: "Klant", location: "Utrecht", project_number: "P1", author: "AB", date: "2026-11-02", report_texts: { introduction: "Een\n[1,2]", levelling: "GPS", groundwater: "-1,2 m" } },
  } : d)) }));
  for (const module of ["pile-bearing-capacity", "foundation-advice"]) useCalculationsStore.getState().addCalculation(id, module, `Blad ${module}`, { cptId: "S01", list: [1, 2, null], nested: { a: "b" } });
  useSubsurfaceStore.getState().update(id, { ...emptySubsurface(), wells: [{ broId: "GMW1" }] as never, regis: { cells: [1, 2] } as never, geotop: { zones: [3] } as never, groundwater: { phreaticNap: -1.2, heads: [null, -2], source: "handmatig" } });
  drawingChosen(id);
  setLatestTekening(drawing, id);
  return id;
}

/** Slaat op zoals de browser dat doet en geeft de tekst van het bestand. */
async function save(name = "test.ifcx", id = useCptStore.getState().activeDocId!): Promise<string> {
  let text = "";
  await saveProjectTo(id, name, { name, write: async (blob) => { text = await new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result as string); r.readAsText(blob); }); } });
  return text;
}
const json = (value: unknown) => JSON.parse(JSON.stringify(value));
const projectDocument = (id = useCptStore.getState().activeDocId) => useCptStore.getState().documents.find((d) => d.id === id) as ProjectDocument;
/** De tekening zoals het tekenblad hem bij het openen krijgt. */
const restored = () => consumePendingTekeningRestore(projectDocument().id)!;
const nodeWith = (text: string, term: string, id?: string) => JSON.parse(text).data.find((n: { attributes?: Record<string, { id?: string }> }) => n.attributes?.[term] && (!id || n.attributes[term].id === id));
const edit = (text: string, change: (file: { data: { path: string; attributes: Record<string, any> }[] } & Record<string, any>) => void) => { const file = JSON.parse(text); change(file); return JSON.stringify(file); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  stubWasm();
  await startTestScreen();
});

describe("een project als .ifcx", () => {
  it("komt met alles erin volledig terug, met elk ding als eigen node", async () => {
    everything();
    const text = await save("Alles.ifcx"), before = await content();
    expect(text).not.toContain("projectFile");
    const file = JSON.parse(text), names = (term: string) => file.data.filter((n: { attributes: object }) => term in n.attributes).length;
    expect([names("openaec::geotechniek::cpt::record"), names("openaec::geotechniek::bore"), names("openaec::geotechniek::calculation"), names("openaec::geotechniek::drawingObject")]).toEqual([2, 1, 2, 8]);
    expect(nodeWith(text, "openaec::geotechniek::map").attributes["openaec::geotechniek::map"].layers.length).toBeGreaterThan(10);
    // Elk gebruikt eigen begrip heeft een definitie.
    const used = new Set(file.data.flatMap((n: { attributes: object }) => Object.keys(n.attributes)).filter((n: string) => n.startsWith("openaec::geotechniek::")));
    expect([...used].filter((name) => !(name as string in file.schemas))).toEqual([]);
    await openContentByFilename(text, "Alles.ifcx");
    expect(await content()).toEqual(before);
    expect(restored()).toMatchObject({ vlakken: drawing.vlakken, notes: drawing.notes, overlay: drawing.overlay, rasters: [{ labelStart: 4 }], lines: drawing.lines, logo: drawing.logo });
  });

  it("verandert geen byte bij openen en opslaan zonder wijziging, ook niet na het tonen van de tekening", async () => {
    everything();
    const text = await save("Alles.ifcx");
    await openContentByFilename(text, "Alles.ifcx");
    expect(await save("Alles.ifcx")).toBe(text);
    const state = restored();
    setLatestTekening({ ...state, center: { ...state.center, lat: state.center.lat + 1e-9 }, titleBlock: drawing.titleBlock }, projectDocument().id);
    await flush();
    expect(await save("Alles.ifcx")).toBe(text);
    if (python) expect(lossless(text, text)).toBe("nothing lost");
  });

  it("wijzigt alleen wat de gebruiker wijzigde", async () => {
    everything();
    const text = await save("Alles.ifcx");
    await openContentByFilename(text, "Alles.ifcx");
    const id = projectDocument().id, [first, second] = useCalculationsStore.getState().getList(id);
    useCalculationsStore.getState().updateCalculation(id, first.id, { name: "Anders" });
    useCalculationsStore.getState().removeCalculation(id, second.id);
    const after = JSON.parse(await save("Alles.ifcx")), before = JSON.parse(text);
    const different = before.data.filter((n: object) => !after.data.some((o: object) => JSON.stringify(o) === JSON.stringify(n)));
    expect(different).toHaveLength(3); // het project met zijn verwijzingen, de gewijzigde en de verwijderde berekening
    expect(after.data).toHaveLength(before.data.length - 1);
  });

  it("houdt de titel bij opslaan in hetzelfde bestand", async () => {
    everything();
    await save("Bestand.ifcx");
    expect(useCptStore.getState().projectMeta.title).toBe("Bestand");
    useCptStore.getState().setProjectMeta({ title: "Eigen titel" });
    expect(parseProjectFile(await save("Bestand.ifcx")).project.title).toBe("Eigen titel");
  });

  it("geeft .ifcx vooraan, dan .ifcgeo, en het formaat dat een ouder bestand had", async () => {
    newProjectDocument();
    expect(saveKinds(projectDocument())).toEqual(["ifcx", "ifcgeo"]);
    await openContentByFilename(JSON.stringify({ project: { title: "Oud" } }), "oud.ifcgeo");
    expect(saveKinds(projectDocument())).toEqual(["ifcx", "ifcgeo"]);
    await openContentByFilename(JSON.stringify({ project: { title: "Ouder" } }), "ouder.ifcgis");
    expect(saveKinds(projectDocument())).toEqual(["ifcx", "ifcgeo", "ifcgis"]);
  });

  it("blijft gelijk aan de voorbeelden die de Rust-lezer leest", async () => {
    const [file, project] = ["everything.ifcx", "everything.json"].map((name) => readFileSync(join(__dirname, "__fixtures__", name), "utf8"));
    expect(nodesText(writeNodes(JSON.parse(project), pathsFrom(JSON.parse(project), "test")))).toBe(file);
    await openContentByFilename(file, "everything.ifcx");
    const { crs: _crs, ...expected } = JSON.parse(project);
    delete expected.project.type;
    const now = await content();
    expect(now).toMatchObject({ project: expected.project, cpts: expected.cpts, bores: expected.bores, tekening: expected.tekening, subsurface: expected.subsurface });
    expect(now.calculations.map((one: { input: object }) => one.input)).toEqual(expected.calculations.map((one: { input: object }) => one.input));
  });
});

describe("wat een ander in het bestand zette", () => {
  it("opent een bestand van andere software en verliest niets, zonder en met wijziging", async () => {
    await openContentByFilename(shared, "shared.ifcx");
    expect(await save("shared.ifcx")).toBe(shared);
    useCptStore.getState().setProjectMeta({ client: "Klant" });
    useCalculationsStore.getState().addCalculation(projectDocument().id, "foundation-advice", "Advies", {});
    const after = await save("shared.ifcx");
    expect(after).toContain("9007199254740993123");
    expect(after).toContain("0.1234567890123456789012345");
    if (python) expect(lossless(shared, after)).toBe("nothing lost");
    await openContentByFilename(after, "shared.ifcx");
    expect(useCptStore.getState().projectMeta.client).toBe("Klant");
    expect(useCalculationsStore.getState().getList(projectDocument().id)).toHaveLength(1);
  });

  it("houdt onbekende velden in onze eigen nodes, ook als de gebruiker die node wijzigt", async () => {
    everything();
    const text = edit(await save("Alles.ifcx"), (file) => {
      file.acme = 1;
      file.data[0].attributes["openaec::geotechniek::project"].later = "nieuw";
      for (const node of file.data) for (const [name, value] of Object.entries(node.attributes)) {
        if (["calculation", "drawingObject", "cpt::record", "bore", "subsurface"].some((term) => name === `openaec::geotechniek::${term}`)) value.later = { x: 1 };
      }
    });
    await openContentByFilename(text, "Alles.ifcx");
    const id = projectDocument().id, [first] = useCalculationsStore.getState().getList(id);
    useCalculationsStore.getState().updateCalculation(id, first.id, { input: { cptId: "S02" } });
    useCptStore.getState().setProjectMeta({ client: "Ander" });
    const state = restored();
    setLatestTekening({ ...state, titleBlock: drawing.titleBlock, markers: state.markers.map((m) => (m.id === "S1" ? { ...m, lat: 53 } : m)) }, id);
    const after = await save("Alles.ifcx");
    expect(nodeWith(after, "openaec::geotechniek::calculation", first.id).attributes["openaec::geotechniek::calculation"]).toMatchObject({ input: { cptId: "S02" }, later: { x: 1 } });
    expect(nodeWith(after, "openaec::geotechniek::drawingObject", "S1").attributes["openaec::geotechniek::drawingObject"]).toMatchObject({ lat: 53, later: { x: 1 } });
    expect(JSON.parse(after).data[0].attributes["openaec::geotechniek::project"].later).toBe("nieuw");
    expect(after.match(/"later"/g)).toHaveLength(text.match(/"later"/g)!.length);
  });

  it("toont allebei als twee mensen hetzelfde ding toevoegden", async () => {
    everything();
    const text = edit(await save("Alles.ifcx"), (file) => { file.data.push({ ...structuredClone(file.data.find((n) => "openaec::geotechniek::bore" in n.attributes)!), path: "ander-pad" }); });
    await openContentByFilename(text, "Alles.ifcx");
    expect([...projectDocument().bores.keys()]).toEqual(["B01", "B01 (2)"]);
    expect(await save("Alles.ifcx")).toBe(text);
  });

  it("opent geen bestand dat het niet kan lezen", async () => {
    for (const bad of ["geen json", "[]", "{}", '{"data":[{"type":"IfcWall"}]}']) await expect(openContentByFilename(bad, "kapot.ifcx")).rejects.toThrow();
    everything();
    const text = edit(await save("Alles.ifcx"), (file) => { file.data.find((n) => "openaec::geotechniek::cpt::record" in n.attributes)!.attributes["openaec::geotechniek::cpt::record"].metadata = 4; });
    const open = useCptStore.getState().documents.length;
    await expect(openContentByFilename(text, "kapot.ifcx")).rejects.toThrow();
    expect(useCptStore.getState().documents).toHaveLength(open);
  });

  it("leest de sonderingen uit de eigen export", async () => {
    const id = everything();
    const doc = projectDocument(id);
    await openContentByFilename(documentIfcxText({ id, meta: doc.meta, cpts: [...doc.cpts.values()], calculations: [] }), "export.ifcx");
    expect(projectDocument().cpts.get("S01")).toMatchObject({ position: { x_rd: 120000.123 }, points: expect.arrayContaining([expect.objectContaining({ depth: 0.06, qc: 0 })]) });
  });
});

describe("oudere bestanden", () => {
  const old = () => ({ header: { schema: "ifcgis-0.3", timestamp: "2026-04-01T08:00:00Z", later: 1 }, project: { type: "OpenGeoProject", title: "Oud", client: "", location: "", project_number: "", author: "", date: "2026-04-01", future: "p" }, cpts: [cpt], bores: [bore], crs: { epsg: 28992, name: "x" }, gis: { layers: [{ id: "a" }] }, deliverable: { annotations: [] }, future: { keep: true }, calculations: [{ id: "c1", module_id: "m", name: "Blad", input: { a: 1 }, created_at: "t", updated_at: "t", later: 2 }, { onleesbaar: true }], tekening: { paper_size: "A3", scale: 100, center: { lat: 1, lon: 2, zoom: 3 }, markers: [{ id: "S1", kind: "sondering", lat: 1, lon: 2, later: 3 }], later: 4 } });

  it.each([
    ["plain", () => JSON.stringify(old())],
    ["embedded", () => JSON.stringify({ header: { id: "x" }, imports: [], schemas: {}, data: [{ path: "a1b2c3d4-0000-8000-8000-000000000001", attributes: { "bsi::ifc::prop::Name": "Oud", "openaec::geotechniek::projectFile": { format: "ifcgis-0.4", content: old() } } }, { path: "muur", attributes: { "acme::x": 12345678901234567890 } }] }).replace("12345678901234567000", "12345678901234567890")],
    ["header", () => JSON.stringify({ header: { schemaIdentifiers: ["IFC4X3_ADD2"], metadata: { openGeoStudio: old() } }, data: [{ type: "IfcProject", id: "#project" }] })],
  ])("houdt formaat en inhoud (%s)", async (kind, make) => {
    const text = make();
    await openContentByFilename(text, "oud.ifcgeo");
    expect(await save("oud.ifcgeo")).toBe(text);
    useCptStore.getState().setProjectMeta({ client: "Nieuw" });
    const after = await save("oud.ifcgeo");
    const file = JSON.parse(after), project = kind === "plain" ? file : kind === "header" ? file.header.metadata.openGeoStudio : file.data[0].attributes["openaec::geotechniek::projectFile"].content;
    const expected = json(old());
    expected.project.client = "Nieuw";
    expect(project).toEqual(expected);
    if (kind === "embedded") expect(after).toContain("12345678901234567890");
  });

  it("wordt met Opslaan als .ifcx een bestand met eigen nodes, met de onbekende velden erin", async () => {
    await openContentByFilename(JSON.stringify(old()), "oud.ifcgeo");
    const text = await save("oud.ifcx");
    expect(JSON.parse(openedFile(projectDocument().id)!.text).data.length).toBeGreaterThan(3);
    await openContentByFilename(text, "oud.ifcx");
    const { crs: _crs, calculations: _calculations, ...expected } = json(old());
    delete expected.header;
    delete expected.project.type;
    Object.assign(expected.tekening, { rasters: [], lines: [], coord_tags: [], vlakken: [], notes: [], overlay: null });
    expect(await content()).toMatchObject(expected);
    expect(useCalculationsStore.getState().getList(projectDocument().id)[0]).toMatchObject({ id: "c1", input: { a: 1 } });
    expect(text).toContain('"onleesbaar"');
  });

  it("neemt werk van een ander mee naar .ifcx, en weigert het oude formaat als dat niet past", async () => {
    const text = JSON.stringify({ header: { id: "x" }, imports: [], schemas: {}, data: [{ path: "p", attributes: { "openaec::geotechniek::projectFile": { content: old() } } }, { path: "muur", attributes: { "acme::x": 1 } }] });
    await openContentByFilename(text, "oud.ifcgeo");
    const after = await save("oud.ifcx");
    if (python) expect(lossless(text, after)).toBe("nothing lost");
    await openContentByFilename(shared, "shared.ifcx");
    await expect(save("shared.ifcgeo")).rejects.toThrow("andere software");
  });
});

it("geeft de tekening van een geopend project niet aan een ander project", async () => {
  await openContentByFilename(JSON.stringify({ project: { title: "A" }, tekening: { center: { lat: 1, lon: 2, zoom: 3 }, scale: 777 } }), "a.ifcgeo");
  const a = projectDocument().id;
  newProjectDocument();
  expect(consumePendingTekeningRestore(projectDocument().id)).toBeNull();
  expect(consumePendingTekeningRestore(a)?.scale).toBe(777);
  setPendingTekeningRestore(drawing, a);
  forgetTekening(a);
  expect(consumePendingTekeningRestore(a)).toBeNull();
});
