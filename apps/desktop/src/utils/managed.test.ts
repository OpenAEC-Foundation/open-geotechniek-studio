import { beforeEach, describe, expect, it, vi } from "vitest";
import { inFolder } from "./dialog";
import { writeRecovery } from "./managed";
import { startTestScreen } from "../module/testScreen";
import { saveDocument } from "../openaec-kit/file";
import { newProjectDocument, openContentByFilename, useCptStore } from "../store/useCptStore";

vi.mock("../openaec-kit/file", async (original) => ({ ...await original<object>(), saveDocument: vi.fn(async ({ path }: { path: string }) => ({ path })) }));

describe("gedeelde Linux-omgeving", () => {
  beforeEach(async () => { vi.clearAllMocks(); await startTestScreen(); });
  it("bestandsvensters beginnen in de map van de gebruiker", () => {
    expect(inFolder("/openaec/", "a.ifcx")).toBe("/openaec/a.ifcx");
    expect(inFolder("/openaec")).toBe("/openaec");
    expect(inFolder("/openaec", "/elders/a.ifcx")).toBe("/elders/a.ifcx");
    expect(inFolder("/openaec", "C:\\a.ifcx")).toBe("C:\\a.ifcx");
    expect(inFolder(null, "a.ifcx")).toBe("a.ifcx");
  });
  it("schrijft alleen gewijzigde projecten, in de herstelmap en met een veilige naam", async () => {
    await openContentByFilename(JSON.stringify({ project: { title: "Ongewijzigd" } }), "ongewijzigd.ifcgeo");
    newProjectDocument();
    useCptStore.getState().setProjectMeta({ title: "Kade / fase 2" });
    expect(await writeRecovery("/openaec/Herstel", new Date("2026-12-24T22:16:00Z"))).toEqual(["/openaec/Herstel/Kade _ fase 2-20261224-2216-2.ifcx"]);
    expect(saveDocument).toHaveBeenCalledTimes(1);
  });
});
