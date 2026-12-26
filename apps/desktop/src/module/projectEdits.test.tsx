import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NumField } from "../calc/framework/views/SheetForm";
import { adviceSummary } from "../calc/modules/foundation-advice/analysis";
import { DEFAULT_ADVICE } from "../calc/modules/foundation-advice/types";
import { soilModelImages } from "../calc/modules/foundation-advice/soil-images";
import { renderSoilModelImage } from "../components/soil3d/scene";
import ReportPreview from "../components/panels/ReportPreview";
import { saveProjectTo } from "../store/projectSave";
import { setLayerLive } from "../store/tekeningState";
import { newProjectDocument, openContentByFilename, useCptStore, type ProjectDocument } from "../store/useCptStore";
import { parseProjectFile } from "../types/projectFile";
import { reports } from "../utils/platform";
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
  vi.stubGlobal("URL", Object.assign(URL, {createObjectURL: () => "blob:report", revokeObjectURL: () => {}}));
  await act(async () => { render(<ReportPreview />); });
  const field = screen.getByRole("textbox", { name: "Inleiding" });
  field.focus();
  fireEvent.change(field, {target: {value: "Updated introduction"}});
  expect((await save()).project.report_texts?.introduction).toBe("Updated introduction");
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
  setLayerLive("luchtfoto-actueel", true, 0.37);
  expect(await save()).toMatchObject({gis: {center, layers: expect.arrayContaining([expect.objectContaining({id: "luchtfoto-actueel", enabled: true, opacity: 0.37})])}});
});
