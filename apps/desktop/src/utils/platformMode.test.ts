vi.hoisted(() => { vi.resetModules(); });
import { afterEach, expect, it, vi } from "vitest";
import { publicDataFetch } from "./publicDataFetch";
import { getSetting, setSetting } from "../store";
import { pickFiles } from "./browserFilePicker";
import { reports } from "./platform";
import { downloadPdf } from "./downloadPdf";
vi.mock("./buildMode", () => ({ IS_PLATFORM: true }));
vi.mock("./downloadPdf", () => ({ downloadPdf: vi.fn(async () => undefined) }));
afterEach(() => { delete window.openaecHost; vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it("refuses public network calls before fetch and never uses local browser storage", async () => {
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  const read = vi.spyOn(Storage.prototype, "getItem"), write = vi.spyOn(Storage.prototype, "setItem");
  await expect(publicDataFetch("https://publiek.broservices.nl/test")).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  expect(await getSetting("grid", "fallback")).toBe("fallback");
  await setSetting("grid", "value");
  expect(read).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled();
  await expect(pickFiles()).rejects.toThrow();
});
it("exports PDFs without a popup or Docs write", async () => {
  const popup = vi.spyOn(window, "open"), save = vi.fn();
  window.openaecHost = { open: vi.fn(), list: vi.fn(), save };
  const bytes = new Uint8Array([37,80,68,70]);
  await reports.open(bytes);
  expect(downloadPdf).toHaveBeenCalledWith("rapport.pdf", bytes);
  expect(popup).not.toHaveBeenCalled(); expect(save).not.toHaveBeenCalled();
});
