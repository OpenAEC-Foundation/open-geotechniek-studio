import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { useCalculationsStore } from "../calc/framework/store";
import { switchPileType } from "../calc/modules/pile-bearing-capacity/pile-systems";
import type { PileInput } from "../calc/modules/pile-bearing-capacity/types";
import { buildPileReport } from "../calc/modules/pile-bearing-capacity/parts/build-report";
import { computePile } from "../calc/modules/pile-bearing-capacity/compute";
import { execute, mayClose } from "../openaec-kit/session";
import { host } from "../openaec-kit/host";
import { saveProjectTo } from "../store/projectSave";
import { newProjectDocument, openContentByFilename, useCptStore, type ProjectDocument } from "../store/useCptStore";
import type { Cpt } from "../types/cpt";
import { parseProjectFile } from "../types/projectFile";
import { getProject } from "./module";
import { documentText, flush, give, startScreen } from "./screen";
import { startTestScreen, stubWasm } from "./testScreen";

const store = useCptStore.getState;
const calcs = useCalculationsStore.getState;
const front = () => store().documents.find(doc => doc.id === store().activeDocId) as ProjectDocument;
const input = () => calcs().getList(front().id)[0].input as PileInput;
const ai = (id: string, params = {}) => execute(id, params, "assistant");
const cpt = (id: string, qc = 10, z = 0): Cpt => ({
  id, metadata: { source_file: id, ground_level_nap: z },
  points: Array.from({length: 251}, (_, i) => ({depth: i / 10, depth_nap: z - i / 10, qc})),
});
const load = (title = "Site", cpts = [cpt("A"), cpt("B", 15, 1)]) =>
  openContentByFilename(JSON.stringify({project: {title}, cpts}), title + ".ifcgeo");
const pile = (input = {}) => ai("calculation.add", {module: "pile-bearing-capacity", id: "pile", input});

async function saved(name: string) {
  let text = "";
  await saveProjectTo(front().id, name, {name, write: async blob => { text = await blob.text(); }});
  return text;
}

beforeEach(async () => { stubWasm(); await startTestScreen(); });

it("keeps concurrent changes to different project fields and report texts", async () => {
  newProjectDocument();
  await flush();
  store().setProjectMeta({client: "Site", report_texts: {groundwater: "Low"}});
  await ai("project.update", {location: "South", introduction: "First draft"});
  await ai("project.update", {location: "North", introduction: "Introduction"});
  await flush();
  const expected = {client: "Site", location: "North", report_texts: {groundwater: "Low", introduction: "Introduction"}};
  expect(getProject().meta).toMatchObject(expected);
  expect(front().meta).toMatchObject(expected);
});

it("keeps concurrent edits to the same calculation", async () => {
  await load();
  await pile();
  calcs().updateCalculation(front().id, "pile", {input: {...input(), nEd: 100}});
  await ai("calculation.update", {id: "pile", input: {nEk: 60}, name: "First draft"});
  await ai("calculation.update", {id: "pile", input: {nEk: 70}, name: "Updated"});
  await flush();
  expect(getProject().calculations[0]).toMatchObject({name: "Updated", input: {nEd: 100, nEk: 70}});
  expect(input()).toMatchObject({nEd: 100, nEk: 70});
});

it("saves a cleared title and keeps it blank on a tab switch", async () => {
  await load();
  store().setProjectMeta({title: ""});
  const id = front().id;
  expect(parseProjectFile(await saved("Site.ifcgeo")).project.title).toBe("");
  await load("Second");
  store().setActiveDoc(id);
  await flush();
  expect(getProject().meta.title).toBe("");
});

it("opens a legacy IFCX with a BOM", async () => {
  const file = {header: {metadata: {openGeoStudio: {project: {title: "Test"}}}}, data: []};
  await openContentByFilename("\uFEFF" + JSON.stringify(file), "project.ifcx");
  expect(front().meta.title).toBe("Test");
});

it("derives defaults from the selected sounding", async () => {
  await load();
  store().setActive("B");
  await flush();
  await pile();
  expect(input()).toMatchObject({cptId: "B", pileTopNap: 1.34, waterNap: 0.5});
});

it("derives defaults from an explicitly requested sounding", async () => {
  await load();
  await pile({cptId: "B"});
  expect(input()).toMatchObject({cptId: "B", pileTopNap: 1.34, waterNap: 0.5});
});

it.each(["ifcx", "ifcgeo"])("preserves legacy fields after switching tabs and saving as %s", async kind => {
  const header = {schema: "ifcgis-0.4", custom: "header"};
  const report_texts = {future: "another text", introduction: "Introduction"};
  await openContentByFilename(JSON.stringify({header, project: {title: "Site", report_texts}}), "Site.ifcgeo");
  const id = front().id;
  newProjectDocument();
  await flush();
  store().setActiveDoc(id);
  await flush();
  store().setProjectMeta({client: "Client"});
  expect(parseProjectFile(await saved("Site." + kind))).toMatchObject({header, project: {report_texts, client: "Client"}});
});

it("retains the complete loaded capacity and check", async () => {
  await load();
  await pile({nEd: 100});
  expect(computePile(input(), front().cpts.get("A")!).summary).toMatchObject({
    rcCal: 676.4846438846322, rcD: 405.566333264168, rcK: 486.6795999170016,
    rcNetD: 346.2685067772407, unityCheck: 0.28879322849978784, passes: true,
  });
});

it("gives capacity without a verdict when no load was entered", async () => {
  await load();
  expect(await pile()).toMatchObject({status: {ok: false, pending: true, text: expect.stringContaining("346 kN")}});
  expect(await ai("calculation.get", {id: "pile"})).toMatchObject({result: {summary: {unityCheck: null, passes: null}}});
  expect(computePile({...input(), strengthCheck: {enabled: true}}, front().cpts.get("A")!).strength).toBeUndefined();
});

it.each(["compact", "full"] as const)("omits the no-load verdict from the %s report", async reportDetail => {
  await load();
  await pile();
  const {meta, cpts} = front(), data = {...input(), reportDetail};
  const bytes = buildPileReport(data, computePile(data, cpts.get("A")!), {projectMeta: meta, cpts, activeCptId: "A"});
  const text = new TextDecoder("latin1").decode(bytes);
  expect(text).toContain("Geen ontwerpbelasting");
  expect(text).not.toContain("Indicatieve rekentoets");
});

it("reports the missing qc depth without a verdict", async () => {
  const one = cpt("A");
  for (const point of one.points) if (point.depth > 11 && point.depth < 18) delete point.qc;
  await load("Site", [one]);
  expect(await pile({nEd: 5})).toMatchObject({status: {ok: false, pending: true, text: expect.stringMatching(/qc.*1[12][.,]\d+ m/)}, checks: []});
});

it("withdraws advice when an explicitly selected sounding disappears", async () => {
  await load();
  const cptIds = ["A", "B"];
  await pile({capacityTable: {cptIds, toeNaps: [-13], sizesMm: [250]}});
  await ai("calculation.add", {module: "foundation-advice", id: "advice", input: {cptIds}});
  const advice = () => ai("calculation.foundationAdvice", {id: "advice"});
  expect(await advice()).toMatchObject({options: [{rcNetD: 373.7}]});
  await ai("cpt.remove", {id: "A"});
  expect(await advice()).toMatchObject({count: 0, options: [], missingCptIds: ["A"]});
  expect(await ai("calculation.get", {id: "advice"})).toMatchObject({status: {ok: false, text: expect.stringContaining("A")}});
});

it("switches pile type exactly like the input panel", async () => {
  await load();
  await pile();
  const expected = switchPileType(input(), "timber-uniform");
  await ai("calculation.update", {id: "pile", input: {pileTypeId: "timber-uniform"}});
  expect(input()).toEqual(expected);
});

it("sets optional dimensions and the tension source", async () => {
  await load();
  const patch = {sideBMm: 180, maxLengthM: 19, capacityTable: {cptIds: ["A"], toeNaps: [-13], tensionCalcId: "pull"}};
  await pile(patch);
  expect(input()).toMatchObject(patch);
});

it("accepts the report options from the ribbon", async () => {
  await load();
  const sections = {coverTitle: "Specific", chartScale: 100, map: false, reportTexts: {introduction: "Intro"}};
  const write = vi.spyOn(host, "writeBytes").mockResolvedValue("out.pdf");
  try {
    await execute("report.export", {path: "out.pdf", sections});
    expect(write).toHaveBeenCalledOnce();
  } finally { write.mockRestore(); }
});

function units(unit: string) {
  const file = JSON.parse(readFileSync(resolve(__dirname, "../store/__fixtures__/everything.ifcx"), "utf8"));
  const key = "openaec::geotechniek::cpt::qc";
  const qc = file.data.find((n: {attributes?: Record<string, unknown>}) => n.attributes?.[key]).attributes[key];
  qc.unit = unit;
  qc.value[0] = 10000;
  return openContentByFilename(JSON.stringify(file), "units.ifcx");
}

it("converts kPa to MPa", async () => {
  await units("kPa");
  expect(front().cpts.get("S01")!.points.find(p => p.qc != null)?.qc).toBe(10);
});
it("refuses incompatible units", async () => {
  await expect(units("kg")).rejects.toThrow(/qc.*kg/);
});

it("refuses Pile Plan without positions before either write", async () => {
  await load();
  await pile();
  const write = vi.spyOn(host, "writeText").mockResolvedValue("out.csv");
  try {
    await expect(ai("calculation.exportPilePlan", {id: "pile", cptsPath: "a.csv", advicePath: "b.csv"})).rejects.toThrow(/RD/);
    expect(write).not.toHaveBeenCalled();
  } finally { write.mockRestore(); }
});

it("limits calculation ids to the active project", async () => {
  for (const name of ["First", "Second"]) {
    await load(name);
    await ai("calculation.add", {module: "pile-bearing-capacity", id: "pile", name});
  }
  calcs().setActive("pile");
  expect(calcs().getActive()?.instance.name).toBe("Second");
});

it("leaves the project behind a well untouched", async () => {
  newProjectDocument();
  await flush();
  await give("project.update", {client: "Keep"});
  useCptStore.setState(s => ({documents: [...s.documents, {kind: "gwp", id: "well", title: "Well", gwp: {broId: "well", tubes: []}}], activeDocId: "well"}));
  await give("edit.undo");
  await expect(ai("project.update", {client: "Wrong tab"})).rejects.toThrow();
  expect(getProject().meta.client).toBe("Keep");
});

it("refreshes IFC on calculation changes from both the UI and commands", async () => {
  await load();
  const id = front().id;
  await vi.waitFor(() => expect(store().ifcCache.get(id)?.ifcx).toBeTruthy());
  store().setIfcCacheEntry(id, "ifcx", "obsolete");
  await pile();
  await vi.waitFor(() => expect(store().ifcCache.get(id)?.ifcx).not.toBe("obsolete"));
  store().setIfcCacheEntry(id, "ifcx", "old");
  calcs().updateCalculation(id, "pile", {input: {...input(), diameterMm: 250}});
  await flush();
  await vi.waitFor(() => expect(store().ifcCache.get(id)?.ifcx).not.toBe("old"));
});

it("shows each unsaved project before asking to close, even from a well tab", async () => {
  const asked: string[] = [];
  await startScreen({say: () => {}, mayDrop: async () => {
    asked.push(front().title);
    return true;
  }});
  for (const name of ["First", "Second"]) {
    await load(name);
    await give("project.update", {client: "Changed"});
  }
  useCptStore.setState(s => ({documents: [...s.documents, {kind: "gwp", id: "well", title: "Well", gwp: {broId: "well", tubes: []}}], activeDocId: "well"}));
  await flush();
  expect(await mayClose()).toBe(true);
  expect(asked).toEqual(["Second", "First"]);
});

it("includes other tools' data and the current edits in the preview and copy", async () => {
  const file = JSON.parse(readFileSync(resolve(__dirname, "../store/__fixtures__/everything.ifcx"), "utf8"));
  file.data.push({path: "wall", attributes: {"acme::field": "unique"}});
  await openContentByFilename(JSON.stringify(file), "site.ifcx");
  store().setProjectMeta({client: "Edited"});
  const text = await documentText();
  expect(text).toContain("unique");
  expect(parseProjectFile(text).project.client).toBe("Edited");
});
