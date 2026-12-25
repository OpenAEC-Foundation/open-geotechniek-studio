import { beforeEach, describe, expect, it, vi } from "vitest";
import { inFolder } from "./dialog";
import { writeRecovery } from "./managed";
import { hasChanges, saveProject } from "../store/projectSave";

const documents = vi.hoisted(() => [] as unknown[]);
vi.mock("../store/useCptStore", () => ({ useCptStore: { getState: () => ({ documents }) } }));
vi.mock("../store/projectSave", () => ({ hasChanges: vi.fn(() => true), saveProject: vi.fn(async (_id: string, path: string) => ({ path })) }));

describe("gedeelde Linux-omgeving", () => {
  beforeEach(() => { documents.length = 0; vi.clearAllMocks(); });
  it("bestandsvensters beginnen in de map van de gebruiker", () => {
    expect(inFolder("/openaec/", "a.ifcx")).toBe("/openaec/a.ifcx");
    expect(inFolder("/openaec")).toBe("/openaec");
    expect(inFolder("/openaec", "/elders/a.ifcx")).toBe("/elders/a.ifcx");
    expect(inFolder("/openaec", "C:\\a.ifcx")).toBe("C:\\a.ifcx");
    expect(inFolder(null, "a.ifcx")).toBe("a.ifcx");
  });
  it("schrijft alleen gewijzigde projecten, in de herstelmap en met een veilige naam", async () => {
    documents.push({ id: "c", kind: "cpt" }, { id: "p", kind: "project", meta: { title: "Kade / fase 2" } }, { id: "q", kind: "project", meta: { title: "" } });
    vi.mocked(hasChanges).mockImplementation((doc) => doc.id === "p");
    expect(await writeRecovery("/openaec/Herstel", new Date("2026-12-24T22:16:00Z"))).toEqual(["/openaec/Herstel/Kade _ fase 2-20261224-2216-2.ifcx"]);
    expect(saveProject).toHaveBeenCalledTimes(1);
  });
});
