import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NumField } from "../calc/framework/views/SheetForm";
import { useCalculationsStore } from "../calc/framework/store";
import { execute, mayClose } from "../openaec-kit/session";
import { getProject } from "./module";
import { adviceSummary } from "../calc/modules/foundation-advice/analysis";
import { DEFAULT_ADVICE } from "../calc/modules/foundation-advice/types";
import { soilModelImages } from "../calc/modules/foundation-advice/soil-images";
import { renderSoilModelImage } from "../components/soil3d/scene";
import ReportPreview from "../components/panels/ReportPreview";
import { saveProjectTo } from "../store/projectSave";
import { newProjectDocument, openContentByFilename, useCptStore, type ProjectDocument } from "../store/useCptStore";
import { parseProjectFile } from "../types/projectFile";
import { reports } from "../utils/platform";
import { PlacementDialog } from "../placement/PlacementDialog";
import { flush } from "./screen";
import { startTestScreen, stubWasm } from "./testScreen";

vi.mock("../components/soil3d/scene", () => ({ pileToes: () => [], renderSoilModelImage: vi.fn(() => "image") }));
vi.mock("../utils/platform", () => ({ IS_TAURI: false, reports: { preview: vi.fn(async () => new Uint8Array([37])) } }));
const store = useCptStore.getState;
const front = () => store().documents.find(d => d.id === store().activeDocId) as ProjectDocument;
const file = readFileSync(resolve(__dirname, "../store/__fixtures__/everything.ifcx"), "utf8");

beforeEach(async () => {
  stubWasm();
  await startTestScreen();
  await openContentByFilename(file, "site.ifcx");
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

async function save() {
  let text = "";
  await act(async () => {
    await saveProjectTo(front().id, "site.ifcx", {name: "site.ifcx", write: async blob => { text = await blob.text(); }});
  });
  return parseProjectFile(text);
}

it("saves a focused decimal draft", async () => {
  render(<NumField value={1} onChange={e => store().setProjectMeta({client: e.target.value})} />);
  const field = screen.getByRole("textbox");
  field.focus();
  fireEvent.change(field, {target: {value: "2,5"}});
  expect((await save()).project.client).toBe("2.5");
});

it("saves the focused report text", async () => {
  await typeReport();
  expect((await save()).project.report_texts?.introduction).toBe("Typed in A");
});

it("queues the boreholes of the same project as the measurements", async () => {
  const {meta, bores} = front();
  expect(bores.size).toBeGreaterThan(0);
  newProjectDocument();
  await flush();
  await vi.waitFor(() => expect(reports.preview).toHaveBeenCalledWith(expect.any(Array), meta, expect.objectContaining({bores: [...bores.values()]})), {timeout: 3000});
});

it("renders new figures for changed measurements and positions, reusing identical inputs", () => {
  const {meta, cpts} = front();
  const ctx = {projectMeta: meta, cpts: structuredClone(cpts), activeCptId: null};
  const draw = () => soilModelImages(DEFAULT_ADVICE, ctx, adviceSummary(DEFAULT_ADVICE, ctx));
  const one = ctx.cpts.get("S01")!;
  draw();
  draw();
  expect(renderSoilModelImage).toHaveBeenCalledTimes(2);
  one.points[0].qc = 27;
  draw();
  one.position = {x_rd: 100000, y_rd: 400000};
  draw();
  expect(renderSoilModelImage).toHaveBeenCalledTimes(6);
});

it("saves the chosen map centre and layer settings", async () => {
  const center = {lat: 51.8, lon: 4.7, zoom: 15};
  store().setLastMapView(center);
  store().setMapLayer("luchtfoto-actueel", true, 0.37);
  expect(await save()).toMatchObject({gis: {center, layers: expect.arrayContaining([expect.objectContaining({id: "luchtfoto-actueel", enabled: true, opacity: 0.37})])}});
});

const ai = (id: string, params = {}) => execute(id, params, "assistant");
async function typeReport() {
  vi.stubGlobal("URL", Object.assign(URL, {createObjectURL: () => "blob:report", revokeObjectURL: () => {}}));
  await act(async () => { render(<ReportPreview />); });
  const field = screen.getByRole("textbox", { name: "Inleiding" }) as HTMLTextAreaElement;
  field.focus();
  fireEvent.change(field, {target: {value: "Typed in A"}});
  return field;
}

it("keeps a focused draft when the same text changes in the document", async () => {
  const field = await typeReport();
  await act(async () => { await ai("project.update", {introduction: "Remote", groundwater: "Remote"}); });
  expect(field.value).toBe("Typed in A");
  expect((await save()).project.report_texts).toMatchObject({introduction: "Typed in A", groundwater: "Remote"});
});

it.each(["report", "number"])("commits the %s draft to its own tab before an assistant switches projects", async kind => {
  const first = front().id;
  await openContentByFilename(file, "other.ifcx");
  const second = front().id;
  await ai("document.select", {index: 0});
  if (kind === "report") await typeReport();
  else {
    render(<NumField value={1} onChange={e => store().setProjectMeta({client: e.target.value})} />);
    const field = screen.getByRole("textbox");
    field.focus();
    fireEvent.change(field, {target: {value: "2,5"}});
  }
  await act(async () => { await ai("document.select", {index: 1}); });
  expect(front().id).toBe(second);
  const read = async () => {
    const {project} = await save();
    return kind === "report" ? project.report_texts?.introduction : project.client;
  };
  const expected = kind === "report" ? "Typed in A" : "2.5";
  expect(await read()).not.toBe(expected);
  await act(async () => { await ai("document.select", {index: 0}); });
  expect(front().id).toBe(first);
  expect(await read()).toBe(expected);
});

it("asks about an unsaved focused draft before the window closes", async () => {
  await typeReport();
  await act(async () => { expect(await mayClose()).toBe(false); });
  expect(getProject().meta.report_texts?.introduction).toBe("Typed in A");
});

it("commits the focused draft before a local tab change", async () => {
  const first = front().id;
  await openContentByFilename(file, "other.ifcx");
  const second = front().id;
  store().setActiveDoc(first);
  await flush();
  await typeReport();
  await act(async () => { store().setActiveDoc(second); await flush(); });
  expect(front().meta.report_texts?.introduction).not.toBe("Typed in A");
  await act(async () => { store().setActiveDoc(first); await flush(); });
  expect(getProject().meta.report_texts?.introduction).toBe("Typed in A");
});

it("commits the report draft before opening a different project", async () => {
  await ai("project.update", {introduction: "Initial A"});
  await typeReport();
  await act(async () => { await ai("file.new"); });
  await act(async () => { await ai("document.select", {index: 0}); });
  expect((await save()).project.report_texts?.introduction).toBe("Typed in A");
});

const one = {id: "P1", x: 120000, y: 450000}, two = {...one, id: "P2", x: 120001};
const moved = {...one, x: 120010};
async function movePile() {
  await ai("calculation.add", {module: "pile-bearing-capacity", id: "review", placement: {kind: "piles", positions: [one]}});
  useCalculationsStore.getState().updateCalculation(front().id, "review", {placement: {kind: "piles", positions: [moved]}});
}
const placement = () => getProject().calculations.find(c => c.id === "review")?.placement;

it("keeps a moved pile when an assistant adds or removes another one", async () => {
  await movePile();
  await ai("calculation.placePile", {id: "review", pileId: two.id, x: two.x, y: two.y});
  expect(placement()).toMatchObject({positions: [moved, two]});
  await ai("calculation.removePile", {id: "review", pileId: two.id});
  expect(placement()).toMatchObject({positions: [moved]});
});

it("replaces a complete list explicitly and restores the screen move in one undo", async () => {
  await movePile();
  await ai("calculation.update", {id: "review", placement: {kind: "piles", positions: [one, two]}});
  await flush();
  expect(placement()).toMatchObject({positions: [one, two]});
  await ai("edit.undo");
  expect(placement()).toMatchObject({positions: [moved]});
});

it("keeps changes to different map layers and the centre", async () => {
  const center = {lat: 51.73, lon: 4.7, zoom: 15};
  store().setMapLayer("luchtfoto-actueel", true, 0.37);
  await ai("map.setLayer", {id: "brt", enabled: true, opacity: 0.43});
  store().setMapLayer("luchtfoto-actueel", true, 0.38);
  await ai("map.update", {center});
  expect((await save()).gis).toMatchObject({center, layers: expect.arrayContaining([
    expect.objectContaining({id: "brt", opacity: 0.43}), expect.objectContaining({id: "luchtfoto-actueel", opacity: 0.38}),
  ])});
});

it("restores the changed layer on undo after an explicit replacement", async () => {
  const initial = front().gis?.layers ?? [];
  store().setMapLayer("luchtfoto-actueel", true, 0.37);
  await ai("map.update", {layers: [...initial, {id: "remote", enabled: true, opacity: 0.35}]});
  expect(front().gis?.layers?.some(l => l.id === "remote")).toBe(true);
  await ai("edit.undo");
  expect(front().gis?.layers?.find(l => l.id === "luchtfoto-actueel")?.opacity).toBe(0.37);
});

it("uses the project and sounding just selected on screen", async () => {
  const cpts = ["A", "B"].map(id => ({id, metadata: {source_file: id}, points: [{depth: 1, qc: 2}]}));
  const tab = (title: string) => openContentByFilename(JSON.stringify({project: {title}, cpts}), title + ".ifcgeo");
  await tab("First");
  const first = front().id;
  store().setActive("B");
  await flush();
  await tab("Second");
  const second = front().id;
  store().setActiveDoc(first);
  await ai("calculation.add", {module: "pile-bearing-capacity", id: "review"});
  await flush();
  const calcs = useCalculationsStore.getState();
  expect(calcs.getList(second)).toHaveLength(0);
  expect(calcs.getList(first)).toMatchObject([{input: {cptId: "B"}}]);
});

it("refuses document commands behind a well even while a save is in progress", async () => {
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; });
  const wait = new Promise<void>(resolve => { release = resolve; });
  const saving = saveProjectTo(front().id, "site.ifcx", {name: "site.ifcx", write: async () => { enter(); await wait; }});
  await entered;
  useCptStore.setState(s => ({documents: [...s.documents, {kind: "gwp", id: "well", title: "Well", gwp: {broId: "well", tubes: []}}], activeDocId: "well"}));
  const result = ai("project.update", {client: "In well tab"}).then(() => true, () => false);
  release();
  await saving;
  expect(await result).toBe(false);
  expect(getProject().meta.client).not.toBe("In well tab");
});

const review = () => getProject().calculations.find(c => c.id === "review")!;
it("allocates a missing pile ID around explicit IDs", async () => {
  const positions = [two, {x: 120002, y: 450000}, {...one, id: "P3"}];
  await ai("calculation.add", {module: "pile-bearing-capacity", id: "review", placement: {kind: "piles", positions}});
  expect(placement()).toMatchObject({positions: [two, {...positions[1], id: "P4"}, positions[2]]});
});

it("removes the selected row even in a legacy placement with duplicate pile IDs", async () => {
  const positions = [two, {...two, x: 120002}];
  const calc = {id: "review", module_id: "pile-bearing-capacity", name: "Test", placement: {kind: "piles", positions}};
  await openContentByFilename(JSON.stringify({project: {title: "Test"}, calculations: [calc]}), "old.ifcgeo");
  render(<PlacementDialog calc={review()} kind="piles" onClose={() => {}} />);
  fireEvent.click(screen.getAllByRole("button", {name: "Verwijderen"})[1]);
  await flush();
  expect(placement()).toMatchObject({positions: [two]});
});
