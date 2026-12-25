import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerSiteAppTools } from "./siteAppTools";
import { newProjectDocument, useCptStore } from "../store/useCptStore";
import { useCalculationsStore } from "../calc/framework/store";
import { bindDocsDocument } from "../utils/siteHost";
import { onCommand } from "../module/screen";
import { startTestScreen } from "../module/testScreen";
vi.mock("../utils/platform", () => ({ IS_TAURI: false }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
let stop: () => void;
const view = vi.fn();
beforeEach(async () => {
  vi.useFakeTimers();
  view.mockClear();
  await startTestScreen();
  onCommand("view.show", ({ view: name }) => view(name));
  onCommand("calculation.show", ({ id }) => { useCalculationsStore.getState().setActive(String(id)); view("calculations"); });
  stop = registerSiteAppTools();
});
afterEach(() => { stop(); delete window.openaecHost; vi.clearAllTimers(); vi.useRealTimers(); });
it("exposes prefixed definitions and executes the same live project/calculation operations", async () => {
  const api = window.__OPDS_APP__!;
  const definitions = await api.definitions();
  expect(await api.tools()).toEqual(definitions.map(d => d.name));
  expect(definitions.every(d => d.name.startsWith("geotechniek_") && typeof d.bevestigen === "boolean")).toBe(true);
  await api.run("geotechniek_new_project", { title: "Host project" });
  await api.run("geotechniek_set_project_meta", { patch: { project_number: "P123" } });
  const added = await api.run("geotechniek_add_calculation", { name: "Paal", input: { diameterMm: 250 } }) as { id: string };
  expect(added.id).toBeTruthy();
  expect(useCptStore.getState().projectMeta).toMatchObject({ title: "Host project", project_number: "P123" });
  expect(useCalculationsStore.getState().getActive()?.instance.input).toMatchObject({ diameterMm: 250 });
  expect(view).toHaveBeenLastCalledWith("calculations");
  await api.run("geotechniek_update_calculation", { id: added.id, patch: { pileToeNap: -20 } });
  expect(await api.run("geotechniek_get_calculation", { id: added.id })).toMatchObject({ instance: { input: { diameterMm: 250, pileToeNap: -20 } }, result: {} });
  for (const patch of [{ diameterMm: "groot" }, { arbitraryCode: "run" }]) await expect(api.run("geotechniek_update_calculation", { id: added.id, patch })).rejects.toThrow();
  const state = await api.run("geotechniek_get_state") as { calculations: object[] };
  expect(state.calculations[0]).not.toHaveProperty("input");
});
it("refuses filesystem operations and unknown actions without a Docs write", async () => {
  const save = vi.fn();
  window.openaecHost = { open: vi.fn(), list: vi.fn(), save };
  for (const name of ["open_file", "add_cpt", "save_project", "export_report", "export_ifcx"]) {
    await expect(window.__OPDS_APP__!.run(`geotechniek_${name}`, { path: "/tmp/private.ifcgeo" })).rejects.toThrow("niet_in_browser:");
  }
  await expect(window.__OPDS_APP__!.run("run_script")).rejects.toThrow("Onbekende");
  expect(save).not.toHaveBeenCalled();
  expect(useCptStore.getState().documents).toHaveLength(0);
});
it("paginates CPTs and omits the large source payload", async () => {
  const points = Array.from({ length: 450 }, (_, depth) => ({ depth, qc: 12 }));
  newProjectDocument();
  useCptStore.setState((s) => ({ documents: s.documents.map((d) => (d.kind === "project" ? { ...d, cpts: new Map([["CPT1", { id: "CPT1", metadata: { source_file: "source.gef", extra: { raw: "private source" } }, points }]]) } : d)) }));
  const page = await window.__OPDS_APP__!.run("geotechniek_get_cpt", { id: "CPT1", offset: 200, limit: 50 }) as { points: { depth: number }[]; total: number };
  expect(page.total).toBe(450); expect(page.points).toHaveLength(50); expect(page.points[0].depth).toBe(200);
  expect(JSON.stringify(page)).not.toContain("private source");
  await expect(window.__OPDS_APP__!.run("geotechniek_get_cpt", { id: "CPT1", limit: 201 })).rejects.toThrow();
});
it("prevents edits to a read-only document while allowing navigation and a new project", async () => {
  newProjectDocument();
  window.openaecHost = { open: vi.fn(), list: vi.fn(), save: vi.fn() };
  bindDocsDocument(useCptStore.getState().activeDocId!, { id: "readonly", name: "P.ifcgeo", version: 1, readOnly: true });
  await expect(window.__OPDS_APP__!.run("geotechniek_set_project_meta", { patch: { title: "Changed" } })).rejects.toThrow("alleen-lezen");
  await window.__OPDS_APP__!.run("geotechniek_show_view", { view: "home" });
  await window.__OPDS_APP__!.run("geotechniek_new_project", { title: "New" });
  expect(useCptStore.getState().projectMeta.title).toBe("New");
});
