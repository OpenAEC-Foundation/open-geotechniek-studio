import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import list from "./commands.json";
import { create, getProject, open, run, write } from "./module";

const folder = mkdtempSync(join(tmpdir(), "module-"));
vi.mock("../openaec-kit/host", () => ({ host: {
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
    for (const { id } of list.filter((one) => !session.test(one.id))) {
      const why = await (async () => run(id, {}))().then(() => "", String);
      expect(why, id).not.toContain("Unknown command");
    }
  });

  it("schrijft een geopend bestand terug zoals het was, met de tekening en de ondergrond", () => {
    open(everything, "ifcx");
    expect(write("ifcx")).toBe(everything);
  });

  it("houdt bij een ouder bestand de eigen opbouw, en schrijft een nieuw project alleen als IFCX", () => {
    const old = JSON.stringify({ project: { title: "Oud" }, cpts: [], iets_anders: { a: 1 } });
    open(old, "ifcgeo");
    run("project.update", { client: "Bureau" });
    expect(JSON.parse(write("ifcgeo"))).toMatchObject({ project: { title: "Oud", client: "Bureau" }, iets_anders: { a: 1 } });
    // Ongedaan maken geeft de eigen tekst terug.
    open(write("ifcx"), "ifcx");
    expect(JSON.parse(write("ifcgeo"))).toMatchObject({ project: { title: "Oud" } });
    create();
    expect(() => write("ifcgeo")).toThrow(".ifcx");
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

  it("maken rapporten, een GEF en een grondmodel", async () => {
    const { ids: [id] } = await run("cpt.import", { path: gef }) as { ids: string[] };
    const calc = await add("foundation-advice");
    const files = { pdf: join(folder, "advies.pdf"), report: join(folder, "rapport.pdf"), gef: join(folder, "s.gef"), model: join(folder, "model.ifcx") };
    await run("calculation.report", { id: calc.id, path: files.pdf });
    await run("report.export", { path: files.report });
    await run("cpt.exportGef", { id, path: files.gef });
    await run("model.export", { path: files.model });
    expect(readFileSync(files.pdf, "latin1").slice(0, 4)).toBe("%PDF");
    expect(readFileSync(files.report, "latin1").slice(0, 4)).toBe("%PDF");
    expect(readFileSync(files.gef, "latin1")).toContain("#EOH");
    expect(JSON.parse(readFileSync(files.model, "utf8")).data.length).toBeGreaterThan(5);
    expect((run("document.preview", {}) as { html: string }).html).toContain(id);
  });
});
