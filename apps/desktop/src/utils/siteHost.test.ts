import { Blob as NodeBlob } from "node:buffer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bindDocsDocument, docsDocument, kiesUitDocs, readDocsFile, saveDocsDocument, type SiteHost } from "./siteHost";
import { getSetting, setSetting } from "../store";
import { saveBlobAsFile } from "./browserSave";
vi.mock("./platform", () => ({ IS_TAURI: false }));
const ref = { id: "file-a", name: "Project.ifcgeo", version: 3, readOnly: false };
let host: SiteHost;
const blob = () => new NodeBlob(['{"project":{}}']) as unknown as Blob;
beforeEach(() => {
  host = { open: vi.fn(async () => ({ ...ref, bytes: new TextEncoder().encode("test") })), save: vi.fn(async () => ({ ...ref, version: 4 })), list: vi.fn(async () => []) };
  window.openaecHost = host;
  vi.spyOn(window, "prompt").mockReturnValue("Copy.ifcgeo");
});
afterEach(() => { delete window.openaecHost; vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it("saves by id and expected version, then uses the returned version", async () => {
  bindDocsDocument("project", ref);
  await saveDocsDocument("project", blob(), "ignored.ifcgeo");
  expect(host.save).toHaveBeenLastCalledWith(expect.any(Uint8Array), { id: "file-a", expectedVersion: 3 });
  await saveDocsDocument("project", blob(), "ignored.ifcgeo");
  expect(host.save).toHaveBeenLastCalledWith(expect.any(Uint8Array), { id: "file-a", expectedVersion: 4 });
  expect(window.prompt).not.toHaveBeenCalled();
});
it("creates a separate id on Save As, adopts a conflict name, and tracks downloads without an id", async () => {
  bindDocsDocument("project", ref);
  vi.mocked(host.save).mockResolvedValueOnce({ id: "copy", name: "Copy (conflict).ifcgeo", version: 1 });
  expect(await saveDocsDocument("project", blob(), "Project.ifcgeo", true)).toBe("Copy (conflict).ifcgeo");
  expect(host.save).toHaveBeenLastCalledWith(expect.any(Uint8Array), { name: "Copy.ifcgeo" });
  expect(docsDocument("project")).toMatchObject({ id: "copy", name: "Copy (conflict).ifcgeo" });
  vi.mocked(host.save).mockResolvedValueOnce({ id: "", name: "Download.ifcgeo", version: 0 });
  await saveDocsDocument("project", blob(), "Download.ifcgeo", true);
  expect(docsDocument("project")).toBeUndefined();
});
it("blocks writes to read-only files, but allows an explicitly requested copy", async () => {
  bindDocsDocument("read-only", { ...ref, readOnly: true });
  await expect(saveDocsDocument("read-only", blob(), "Project.ifcgeo")).rejects.toThrow();
  expect(host.save).not.toHaveBeenCalled();
  await saveDocsDocument("read-only", blob(), "Project.ifcgeo", true);
  expect(host.save).toHaveBeenCalledWith(expect.any(Uint8Array), { name: "Copy.ifcgeo" });
});
it("keeps identity/version on a host failure and does not send an unsupported file type", async () => {
  bindDocsDocument("fail", ref);
  vi.mocked(host.save).mockRejectedValueOnce(new Error("lock conflict"));
  await expect(saveDocsDocument("fail", blob(), "Project.ifcgeo")).rejects.toThrow("lock conflict");
  expect(docsDocument("fail")).toEqual(ref);
  vi.mocked(window.prompt).mockReturnValueOnce("bad.pdf");
  await expect(saveDocsDocument("fail", blob(), "Project.ifcgeo", true)).rejects.toThrow();
  expect(host.save).toHaveBeenCalledTimes(1);
});
it("keeps Windows-1252 source diagnostics and read-only identity when importing", async () => {
  vi.mocked(host.open).mockResolvedValue({ ...ref, name: "test.gef", readOnly: true, bytes: new Uint8Array([99,97,102,233]) });
  const file = await readDocsFile(host, "file-a");
  expect(file.text).toBe("café");
  expect(file.diagnostics?.length).toBeGreaterThan(0);
  expect(file.docs).toMatchObject({ id: "file-a", version: 3, readOnly: true });
  vi.mocked(host.list).mockResolvedValue([{ id: "file-a", name: "test.gef", modified: "today" }]);
  vi.mocked(window.prompt).mockReturnValueOnce("1junk");
  expect(await kiesUitDocs(host, ".gef")).toEqual([]);
});
it("stores settings through the host and isolates bindings when the host changes", async () => {
  host.settings = { get: vi.fn(async () => "host-setting"), set: vi.fn(async () => undefined), delete: vi.fn() };
  const storage = vi.spyOn(Storage.prototype, "setItem");
  expect(await getSetting("grid", "fallback")).toBe("host-setting");
  await setSetting("grid", "value");
  expect(host.settings.set).toHaveBeenCalledWith("grid", "value");
  expect(storage).not.toHaveBeenCalled();
  bindDocsDocument("host-switch", ref);
  window.openaecHost = { ...host };
  expect(docsDocument("host-switch")).toBeUndefined();
});
it("downloads exports without sending them to Docs", async () => {
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:test"), revokeObjectURL: vi.fn() });
  await saveBlobAsFile(blob(), "report.pdf");
  expect(click).toHaveBeenCalled();
  expect(host.save).not.toHaveBeenCalled();
});
