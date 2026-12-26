import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import list from "./commands.json";
import { create, getProject, open, run, write } from "./module";

const folder = mkdtempSync(join(tmpdir(), "module-"));
vi.mock("../openaec-kit/host", () => ({ host: {
  call: () => readFileSync(fixture("dissipatie/__fixtures__/sondering-met-dissipatie.xml"), "utf8"),
  readBytes: (path: string) => new Uint8Array(readFileSync(path)),
  writeText: (path: string, _kind: string, text: string) => (writeFileSync(path, text), path),
  writeBytes: (path: string, _kind: string, data: Uint8Array) => (writeFileSync(path, data), path),
} }));

const fixture = (name: string) => resolve(__dirname, "..", name);
const gef = resolve(__dirname, "../../../../tests/fixtures/gef/synthetic-cpt.gef");
const everything = readFileSync(fixture("store/__fixtures__/everything.ifcx"), "utf8").replace(/\r\n/g, "\n");
const inspect = () => run("document.inspect", {}) as { cpts: { id: string }[]; calculations: { id: string; module: string; status?: { ok: boolean } }[] };
const add = async (module: string, input = {}) => run("calculation.add", { module, input }) as { id: string };

beforeEach(create);

describe("het document", () => {
  it("heeft voor elke opdracht uit de lijst een uitvoering", async () => {
    // Deze doet de sessie zelf, of ze zijn van het venster.
    const session = /^(file|edit|app)\./;
    for (const { id } of list.filter((one) => !session.test(one.id) && !one.needsApp)) {
      const why = await (async () => run(id, { path: join(folder, "leeg") }))().then(() => "", String);
      expect(why, id).not.toContain("Unknown command");
    }
  });

  it("schrijft een geopend bestand terug zoals het was, met de tekening en de ondergrond", () => {
    open(everything, "ifcx");
    expect(write("ifcx")).toBe(everything);
  });

  it("houdt bij een ouder bestand de eigen opbouw, en schrijft een nieuw project als IFCX", () => {
    const old = JSON.stringify({ project: { title: "Oud" }, cpts: [], iets_anders: { a: 1 } });
    open(old, "ifcgeo");
    run("project.update", { client: "Bureau" });
    expect(JSON.parse(write("ifcgeo"))).toMatchObject({ project: { title: "Oud", client: "Bureau" }, iets_anders: { a: 1 } });
    // Ongedaan maken geeft de eigen tekst terug.
    open(write("ifcx"), "ifcx");
    expect(JSON.parse(write("ifcgeo"))).toMatchObject({ project: { title: "Oud" } });
    create();
    expect(write("ifcgeo")).toBe(write("ifcx"));
    expect(() => write("ifcgis")).toThrow(".ifcx");
  });

  it("opent een bestand van andere software en laat het vorige staan als een bestand niet te lezen is", () => {
    open(readFileSync(resolve(__dirname, "../../../../openaec/check/shared.ifcx"), "utf8"), "ifcx");
    open(everything, "ifcx");
    for (const wrong of ["", "{", "[]", '{"header": {}}']) expect(() => open(wrong, "ifcx")).toThrow();
    expect(write("ifcx")).toBe(everything);
  });
});

describe("de opdrachten", () => {
  it("lezen een sondering, rekenen erop en geven na opslaan en openen dezelfde uitkomst", async () => {
    const { ids } = await run("cpt.import", { path: gef }) as { ids: string[] };
    await expect(run("cpt.import", { path: gef })).rejects.toThrow("al in het project");
    for (const { id } of run("calculation.modules", {}) as { id: string }[]) await add(id);
    const before = inspect();
    expect(before.calculations).toHaveLength(7);
    const text = write("ifcx");
    open(text, "ifcx");
    expect(inspect()).toEqual(before);
    expect(write("ifcx")).toBe(text);
    expect(run("cpt.remove", { id: ids[0] })).toMatchObject({ usedBy: expect.arrayContaining([expect.objectContaining({ id: before.calculations[0].id })]) });
  });

  it("zetten in een .ifcgeo het berekende advies bij elke sondering, voor een ander programma", async () => {
    const sounding = (id: string, qc: number, x_rd: number, y_rd: number) => ({
      id, metadata: { source_file: id, ground_level_nap: 0 }, position: { x_rd, y_rd },
      points: Array.from({ length: 151 }, (_, i) => ({ depth: i * 0.1, depth_nap: -i * 0.1, qc, fs: qc * 0.007, rf: 0.7 })),
    });
    const ids = ["DKM101"];
    await run("cpt.add", { cpt: sounding("DKM101", 10, 126_200, 426_600) });
    await run("cpt.add", { cpt: sounding("007", 15, 126_210.5, 426_590) });
    await add("pile-bearing-capacity", { capacityTable: { cptIds: ["DKM101", "007"], toeNaps: [-13, -14.25], sizesMm: [220, 290] } });
    const file = JSON.parse(write("ifcgeo")) as { data: { path: string; attributes: Record<string, any> }[] };
    const cpts = new Map(file.data.filter((node) => node.attributes["openaec::cpt"]).map((node) => [node.path, node.attributes["openaec::cpt"]]));
    expect([...cpts.values()].map((cpt) => cpt.sourceId).sort()).toEqual(["007", ids[0]].sort());
    expect(cpts.get([...cpts.keys()].find((path) => cpts.get(path).sourceId === "007")!)).toMatchObject({ x: 126_210_500, y: 426_590_000 });
    const advices = file.data.filter((node) => node.attributes["openaec::foundation::bearingAdvice"]);
    expect(advices.length).toBeGreaterThan(0);
    const entries = advices.flatMap((node) => node.attributes["openaec::foundation::bearingAdvice"].entries as { cpt: string; pileSize: number; tipLevel: number; direction: string; availability: string; resistance?: number }[]);
    // Elke regel wijst naar een sondering in dit bestand; een berekende waarde is een getal, ook als dat nul is.
    expect(new Set(entries.map((entry) => entry.cpt))).toEqual(new Set(cpts.keys()));
    expect(entries.filter((entry) => entry.direction === "compression")).toHaveLength(2 * 2 * 2 * advices.length);
    for (const entry of entries) {
      expect(entry.pileSize).toBeGreaterThan(0);
      expect(Number.isFinite(entry.tipLevel)).toBe(true);
      expect(entry.availability === "available" ? typeof entry.resistance : entry.resistance).toBe(entry.availability === "available" ? "number" : undefined);
    }
    expect(entries.some((entry) => entry.direction === "compression" && entry.availability === "available" && entry.resistance! > 0)).toBe(true);
    // Na openen en opslaan hebben de sonderingen en adviezen hetzelfde pad: verwijzingen van een ander blijven kloppen.
    const text = write("ifcgeo");
    open(text, "ifcgeo");
    expect(write("ifcgeo")).toBe(text);
  });

  it("hangen een dissipatietest aan zijn sondering", async () => {
    const { ids: [cptId] } = await run("cpt.import", { path: fixture("dissipatie/__fixtures__/sondering-met-dissipatie.xml") }) as { ids: string[] };
    const tests = () => getProject().cpts.get(cptId)!.dissipation_tests!.map((one) => one.id);
    const [testId, ...others] = tests();
    const { result: before } = run("dissipation.get", { cptId, testId }) as { result: object };
    const { result: after } = run("dissipation.update", { cptId, testId, settings: { rigidityIndex: 50 } }) as { result: object };
    expect(after).not.toEqual(before);
    run("dissipation.remove", { cptId, testId });
    expect(tests()).toEqual(others);
  });

  it("weigeren invoer die de rekenmodule niet kent en laten de berekening dan staan", async () => {
    const { id } = await add("tension-pile", { sizeMm: 400 });
    const text = write("ifcx");
    expect(() => run("calculation.update", { id, input: { sizeMm: "400" } })).toThrow("sizeMm");
    expect(() => run("calculation.update", { id, input: { nietBekend: 1 } })).toThrow("nietBekend");
    expect(() => run("calculation.update", { id, input: { cptId: "weg" } })).toThrow("Sondering");
    run("calculation.update", { id, input: { sizeMm: 400 } });
    expect(write("ifcx")).toBe(text);
    run("calculation.update", { id, name: "Hoek", input: { sizeMm: 450 } });
    expect(run("calculation.get", { id })).toMatchObject({ name: "Hoek", input: { sizeMm: 450 } });
    const copy = run("calculation.duplicate", { id }) as { id: string };
    run("calculation.remove", { id });
    expect(inspect().calculations.map((one) => one.id)).toEqual([copy.id]);
  });

  it("wijzigen een sondering en houden bij een andere naam hetzelfde ding in het bestand", async () => {
    const { ids: [id] } = await run("cpt.import", { path: gef }) as { ids: string[] };
    const place = (name: string) => (JSON.parse(write("ifcx")).data as { path: string; attributes?: Record<string, unknown> }[])
      .find((node) => node.attributes?.["bsi::ifc::prop::Name"] === name)?.path;
    const path = place(id);
    expect(path).toBeTruthy();
    run("cpt.update", { id, changes: { id: "S99", position: { x_rd: 1000, y_rd: 2000, z_nap: 0 } } });
    expect(run("cpt.get", { id: "S99" })).toMatchObject({ position: { x_rd: 1000 } });
    expect(place("S99")).toBe(path);
    expect(() => run("cpt.update", { id: "S99", changes: { points: [{ depth: "1" }] } })).toThrow("Ongeldige");
    expect(run("cpt.get", { id: "S99" })).toMatchObject({ points: expect.arrayContaining([expect.objectContaining({ depth: expect.any(Number) })]) });
    run("cpt.add", { cpt: { ...getProject().cpts.get("S99")!, id: "S100" } });
    expect(() => run("cpt.update", { id: "S100", changes: { id: "S99" } })).toThrow("al in het project");
    expect(() => run("cpt.add", { cpt: getProject().cpts.get("S99") })).toThrow("replace");
  });

  it("halen een sondering op uit de BRO met een nummer", async () => {
    await expect(run("cpt.importBro", { id: "../CPT000000000001" })).rejects.toThrow("twaalf cijfers");
    const { ids } = await run("cpt.importBro", { id: "CPT000000000001" }) as { ids: string[] };
    expect(getProject().cpts.has(ids[0])).toBe(true);
    await expect(run("cpt.importBro", { id: "CPT000000000001" })).rejects.toThrow("al in het project");
  });

  it("maken en wijzigen een boring", () => {
    const layer = { top_depth: 0, base_depth: 1, soil_name: "zand" };
    run("bore.add", { bore: { id: "B1", metadata: { source_file: "" }, layers: [layer] } });
    run("bore.update", { id: "B1", changes: { layers: [layer, { ...layer, top_depth: 1, base_depth: 2 }] } });
    expect(run("bore.get", { id: "B1" })).toMatchObject({ layers: [{}, {}] });
    expect(() => run("bore.update", { id: "B1", changes: { layers: [{ ...layer, base_depth: 0 }] } })).toThrow("boorlagen");
  });

  it("wijzigen de tekening en de grondwaterstand en laten de rest van het bestand staan", () => {
    open(everything, "ifcx");
    const { drawing } = run("drawing.get", {}) as { drawing: Record<string, unknown> };
    run("drawing.update", { drawing: { scale: 500 }, titleBlock: { drawn_by: "AB" } });
    expect(run("drawing.get", {})).toMatchObject({ drawing: { ...drawing, scale: 500 }, titleBlock: { drawn_by: "AB" } });
    const before = run("subsurface.get", {}) as { groundwater: { heads: unknown } };
    run("subsurface.update", { changes: { groundwater: { phreaticNap: -1.25 } } });
    expect(run("subsurface.get", {})).toEqual({ ...before, groundwater: { ...before.groundwater, phreaticNap: -1.25 } });
    const text = write("ifcx");
    open(text, "ifcx");
    expect(write("ifcx")).toBe(text);
  });

  it("zoeken de lichtste paal en bewaren de varianten", async () => {
    await run("cpt.import", { path: gef });
    const { id } = await add("laterally-loaded-pile");
    const result = await run("calculation.optimize", { id, settings: { population: 4, generations: 1, wallsMm: [10, 20] } }) as { evaluated: number; best: object[] };
    expect(result.evaluated).toBeGreaterThan(0);
    expect(run("calculation.get", { id })).toMatchObject({ input: { variants: { optimizer: { evaluated: result.evaluated } } } });
  });

  it("bewaren een half ingevulde berekening van het scherm zoals hij is", async () => {
    const { id } = run("calculation.add", { module: "tension-pile", id: "van-het-scherm", complete: true, input: { sizeMm: null } }) as { id: string };
    expect(id).toBe("van-het-scherm");
    expect(getProject().calculations[0].input).toEqual({ sizeMm: null });
    expect(() => run("calculation.add", { module: "tension-pile", id })).toThrow("is er al");
  });

  it("bewaren de plaats van een berekening in het project en zetten haar als element in het model", async () => {
    await run("cpt.import", { path: gef });
    const { id } = await add("spread-foundation");
    const placement = { kind: "footing", x: 100000, y: 450000, angleDeg: 30, lengthM: 6 };
    expect(() => run("calculation.update", { id, placement: { kind: "piles", positions: [{ id: "P1", x: 1, y: 2 }] } })).toThrow("footing");
    run("calculation.update", { id, placement });
    expect(run("calculation.get", { id })).toMatchObject({ placement });
    const text = write("ifcx");
    open(text, "ifcx");
    expect(getProject().calculations[0]).toMatchObject({ id, placement });
    expect(getProject().calculations[0].unknownFields).toBeUndefined();
    expect(write("ifcx")).toBe(text);
    const model = join(folder, "geplaatst.ifcx");
    await run("model.export", { path: model });
    const placed = (JSON.parse(readFileSync(model, "utf8")).data as { attributes?: Record<string, unknown> }[]).filter((node) => node.attributes?.["openaec::geotechniek::placement"]);
    expect(placed.map((node) => node.attributes)).toMatchObject([{ "openaec::geotechniek::placement": { calculationId: id, module: "spread-foundation" } }]);
    const copy = run("calculation.duplicate", { id }) as { id: string };
    expect(run("calculation.get", { id: copy.id })).toMatchObject({ placement });
    run("calculation.update", { id, placement: {} });
    expect(getProject().calculations[0].placement).toBeUndefined();
    const tension = await add("foundation-advice");
    expect(() => run("calculation.update", { id: tension.id, placement })).toThrow("geen plaats");
  });

  it("nemen de bouwfasen van een damwand aan", async () => {
    const { id } = await add("sheet-pile-wall");
    const { excavationNap } = getProject().calculations[0].input as { excavationNap: number };
    const staged = run("calculation.update", { id, input: { phases: [
      { name: "Voorontgraving en anker", excavationNap: excavationNap + 1, install: ["A1"] },
      { name: "Eindfase", excavationNap },
    ] } }) as { status: { ok: boolean; pending?: boolean; text: string } };
    expect(getProject().calculations[0].input).toMatchObject({ phases: [{ install: ["A1"] }, { name: "Eindfase" }] });
    expect(staged.status.pending, staged.status.text).toBeUndefined();
    expect(staged.status.text).toContain("u.c.");
    expect(() => run("calculation.update", { id, input: { fasen: [] } })).toThrow("fasen");
  });

  it("nemen de begrenzing van qc in traject I en II bij een paal aan", async () => {
    await run("cpt.import", { path: gef });
    const { id } = await add("pile-bearing-capacity");
    const input = () => getProject().calculations[0].input;
    expect(() => run("calculation.update", { id, input: { capPointQc15: "ja" } })).toThrow("capPointQc15");
    run("calculation.update", { id, input: { capPointQc15: true } });
    expect(input()).toMatchObject({ capPointQc15: true });
    run("calculation.update", { id, input: { capPointQc15: false } });
    expect(input()).not.toHaveProperty("capPointQc15");
  });

  it("openen een losse sondering uit een eigen tabblad", async () => {
    const { ids: [id] } = await run("cpt.import", { path: gef }) as { ids: string[] };
    const cpt = JSON.stringify(getProject().cpts.get(id));
    open(cpt, "cpt");
    expect(inspect().cpts.map((one) => one.id)).toEqual([id]);
    expect(() => open("{}", "bore")).toThrow();
    expect(inspect().cpts.map((one) => one.id)).toEqual([id]);
  });

  it("maken rapporten, een GEF en een grondmodel", async () => {
    const { ids: [id] } = await run("cpt.import", { path: gef }) as { ids: string[] };
    const calc = await add("foundation-advice");
    const files = { pdf: join(folder, "advies.pdf"), report: join(folder, "rapport.pdf"), gef: join(folder, "s.gef"), csv: join(folder, "s.csv"), geojson: join(folder, "s.geojson"), model: join(folder, "model.ifcx") };
    await run("calculation.report", { id: calc.id, path: files.pdf });
    await run("report.export", { path: files.report });
    await run("cpt.exportGef", { id, path: files.gef });
    await run("cpt.exportCsv", { id, path: files.csv });
    await run("cpt.exportGeojson", { path: files.geojson });
    await run("model.export", { path: files.model });
    expect(readFileSync(files.csv, "utf8").split("\n")[0]).toBe("depth,depth_nap,qc,fs,rf,u2,inclination");
    expect(JSON.parse(readFileSync(files.geojson, "utf8")).type).toBe("FeatureCollection");
    expect(readFileSync(files.pdf, "latin1").slice(0, 4)).toBe("%PDF");
    expect(readFileSync(files.report, "latin1").slice(0, 4)).toBe("%PDF");
    expect(readFileSync(files.gef, "latin1")).toContain("#EOH");
    expect(JSON.parse(readFileSync(files.model, "utf8")).data.length).toBeGreaterThan(5);
    expect((run("document.preview", {}) as { html: string }).html).toContain(id);
  });
});
