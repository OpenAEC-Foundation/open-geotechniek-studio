import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCalculationsStore } from "../calc/framework/store";
import { emptySubsurface } from "../components/soil3d/subsurface/data";
import { useSubsurfaceStore } from "../components/soil3d/subsurface/store";
import { execute, getState, openText } from "../openaec-kit/session";
import { consumePendingTekeningRestore, setLatestTekening, type TekeningFullState } from "../store/tekeningState";
import { newProjectDocument, openContentByFilename, openProjectFromContent, useCptStore, type ProjectDocument } from "../store/useCptStore";
import { parseGef } from "../types/gefParser";
import { getProject } from "./module";
import { setPlacement } from "../placement/store";
import { closeDocument, drawingChosen, flush, give, runCommand } from "./screen";
import { person, said, startTestScreen, stubWasm } from "./testScreen";

vi.mock("../utils/platform", () => ({ IS_TAURI: false, cpt: { parse: async (text: string, name: string) => parseGef(text, name), parseMany: async (text: string, name: string) => [parseGef(text, name)] } }));

const gef = (id: string) => `#GEFID=1,1,0\n#TESTID=${id}\n#COLUMNINFO=1,m,diepte,1\n#COLUMNINFO=2,MPa,qc,2\n#EOH=\n0.1 2.5\n0.2 3.5`;
const everything = readFileSync(resolve(__dirname, "../store/__fixtures__/everything.ifcx"), "utf8");
const store = () => useCptStore.getState();
const front = () => store().documents.find((doc) => doc.id === store().activeDocId) as ProjectDocument;
const sheets = () => useCalculationsStore.getState().getList(store().activeDocId!);
/** Een opdracht van een AI-assistent. */
const ai = (id: string, params = {}) => execute(id, params, "assistant");
const drawing: TekeningFullState = {
  paperSize: "A3", scale: 500, center: { lat: 52, lon: 4.6, zoom: 18 }, markers: [], rasters: [], lines: [], coordTags: [], vlakken: [], notes: [], overlay: null,
  titleBlock: { project: "", projectNumber: "", address: "", drawingNumber: "", scale: "", date: "", drawnBy: "", checkedBy: "", version: "" },
};

beforeEach(async () => { stubWasm(); await startTestScreen(); });

describe("van het scherm naar de sessie", () => {
  it("geeft elke wijziging als opdracht, en ongedaan maken zet het scherm terug", async () => {
    newProjectDocument();
    store().setProjectMeta({ client: "Klant" });
    await flush();
    const id = useCalculationsStore.getState().addCalculation(front().id, "pile-bearing-capacity", "Paal", { diameterMm: 250 });
    await flush();
    useCalculationsStore.getState().updateCalculation(front().id, id, { input: { diameterMm: 300 } });
    await flush();
    expect(getProject()).toMatchObject({ meta: { client: "Klant" }, calculations: [{ id, input: { diameterMm: 300 } }] });
    expect(front().unsaved).toBe(true);
    await give("edit.undo");
    expect(sheets()[0].input).toEqual({ diameterMm: 250 });
    await give("edit.undo");
    expect(sheets()).toEqual([]);
    await give("edit.undo");
    expect(front().meta.client).toBe("");
    for (let i = 0; i < 3; i++) await give("edit.redo");
    expect([front().meta.client, sheets()[0].input]).toEqual(["Klant", { diameterMm: 300 }]);
  });

  it("geeft de plaats van een berekening als opdracht, ook het weghalen en het terugzetten", async () => {
    newProjectDocument();
    const id = useCalculationsStore.getState().addCalculation(front().id, "sheet-pile-wall", "Kuip", {});
    await flush();
    const placement = { kind: "wall" as const, points: [{ x: 100000, y: 450000 }, { x: 100010, y: 450000 }, { x: 100010, y: 450008 }], closed: true, excavation: "inside" as const };
    setPlacement(id, placement);
    await flush();
    expect(getProject().calculations[0].placement).toEqual(placement);
    expect(said).toEqual([]);
    await give("edit.undo");
    expect(sheets()[0].placement).toBeUndefined();
    await give("edit.redo");
    expect(sheets()[0].placement).toEqual(placement);
    setPlacement(id, undefined);
    await flush();
    expect(getProject().calculations[0].placement).toBeUndefined();
    await ai("calculation.update", { id, placement });
    expect(sheets()[0].placement).toEqual(placement);
  });

  it("wacht op wat er net getypt is voordat een knop iets doet", async () => {
    newProjectDocument();
    store().setProjectMeta({ client: "A" });
    runCommand("edit.undo");
    await vi.waitFor(() => expect(front().meta.client).toBe(""));
    expect(getState().canRedo).toBe(true);
  });

  it("houdt een leeg naamveld op het scherm en de oude naam in het project", async () => {
    newProjectDocument();
    store().setProjectMeta({ title: "" });
    await flush();
    expect([front().meta.title, getProject().meta.title]).toEqual(["", "Nieuw project"]);
    store().setProjectMeta({ title: "Hal" });
    await flush();
    expect(getProject().meta.title).toBe("Hal");
    expect(said).toEqual([]);
  });

  it("hernoemt en verwijdert een sondering, en houdt een boring of ondergrond bij", async () => {
    await openContentByFilename(everything, "alles.ifcx");
    const doc = front(), cpts = [...doc.cpts.values()].map((cpt) => (cpt.id === "S01" ? { ...cpt, id: "S09" } : cpt));
    useCptStore.setState((s) => ({ documents: s.documents.map((d) => (d.id === doc.id ? { ...doc, cpts: new Map(cpts.map((c) => [c.id, c])), bores: new Map() } : d)) }));
    useSubsurfaceStore.getState().update(doc.id, { ...emptySubsurface(), groundwater: { phreaticNap: -2, heads: [], source: "handmatig" } });
    await flush();
    expect([[...getProject().cpts.keys()], getProject().bores.size]).toEqual([["S09", "S02"], 0]);
    expect(getProject().rest.subsurface).toMatchObject({ groundwater: { phreaticNap: -2 } });
    expect(said).toEqual([]);
  });

  it("maakt van een nieuwe tekening pas iets als de persoon tekent of kiest", async () => {
    newProjectDocument();
    const id = front().id;
    await flush();
    setLatestTekening(drawing, id);
    setLatestTekening({ ...drawing, center: { ...drawing.center, lat: 52.1 } }, id);
    await flush();
    expect(getProject().rest.tekening).toBeUndefined();
    drawingChosen(id);
    setLatestTekening({ ...drawing, scale: 250 }, id);
    await flush();
    expect(getProject().rest.tekening).toMatchObject({ scale: 250 });
    expect(getProject().rest.gis).toMatchObject({ center: { lat: 52 } });
  });

  it("zet een geweigerde wijziging terug en zegt waarom", async () => {
    newProjectDocument();
    store().setProjectMeta({ date: "morgen" });
    await flush();
    expect(said).toEqual([expect.stringContaining("jjjj-mm-dd")]);
    expect(front().meta.date).toBe(getProject().meta.date);
  });
});

describe("van de sessie naar het scherm", () => {
  it("toont wat een assistent doet, en houdt wat de persoon intussen zelf wijzigt", async () => {
    newProjectDocument();
    await flush();
    const { id } = await ai("calculation.add", { module: "pile-bearing-capacity", name: "Van de AI" }) as { id: string };
    expect(sheets()).toMatchObject([{ id, name: "Van de AI" }]);
    // Allebei tegelijk: de persoon een veld van het project, de assistent de berekening.
    store().setProjectMeta({ client: "Persoon" });
    await ai("calculation.update", { id, name: "Anders" });
    await flush();
    expect([front().meta.client, sheets()[0].name]).toEqual(["Persoon", "Anders"]);
    expect(getProject()).toMatchObject({ meta: { client: "Persoon" }, calculations: [{ name: "Anders" }] });
  });

  it("zet een tekening van een assistent klaar voor het tekenblad", async () => {
    await openContentByFilename(everything, "alles.ifcx");
    expect(consumePendingTekeningRestore(front().id)?.scale).toBe(250);
    const shown = front().drawingShown;
    await ai("drawing.update", { drawing: { scale: 100 } });
    expect(consumePendingTekeningRestore(front().id)?.scale).toBe(100);
    expect(front().drawingShown).toBe(shown! + 1);
  });

  it("houdt tabbladen gelijk, ook als er een ander vooraan komt", async () => {
    newProjectDocument();
    store().setProjectMeta({ title: "Een" });
    const first = front().id;
    newProjectDocument();
    store().setProjectMeta({ title: "Twee" });
    await flush();
    await ai("document.select", { index: 0 });
    expect(front().id).toBe(first);
    await ai("file.new");
    expect(store().documents.map((doc) => doc.title)).toEqual(["Een", "Twee", "Nieuw project"]);
    store().setActiveDoc(first);
    await flush();
    expect(getProject().meta.title).toBe("Een");
  });
});

describe("documenten", () => {
  it("maakt van een los tabblad een project zodra er een berekening bij komt", async () => {
    await openContentByFilename(gef("S1"), "S1.gef");
    await flush();
    expect(front().kind).toBe("cpt");
    await ai("calculation.add", { module: "pile-bearing-capacity" });
    expect(front().kind).toBe("project");
    expect([...front().cpts.keys()]).toEqual(["S1"]);
    expect(sheets()).toHaveLength(1);
  });

  it("vraagt voor het sluiten naar wat niet bewaard is", async () => {
    newProjectDocument();
    store().setProjectMeta({ client: "Klant" });
    const id = front().id;
    await closeDocument(id);
    expect(store().documents).toHaveLength(1);
    person.drops = true;
    await closeDocument(id);
    expect([store().documents, getState().documents]).toEqual([[], []]);
  });

  it("laat het open project staan als een bestand niet te lezen is", async () => {
    newProjectDocument();
    await flush();
    await expect(openProjectFromContent("geen json", "kapot.ifcx")).rejects.toThrow();
    expect(store().documents).toHaveLength(1);
    await openText(everything, "ifcx");
    expect(store().documents.some((doc) => doc.title === "Alles")).toBe(true);
  });

  it("schrijft een ouder bestand in zijn eigen formaat, ook na een ander tabblad", async () => {
    await openContentByFilename(JSON.stringify({ project: { title: "Oud" }, iets_anders: 1 }), "oud.ifcgeo");
    const old = front().id;
    newProjectDocument();
    await flush();
    store().setActiveDoc(old);
    await flush();
    const { write } = await import("./module");
    expect(JSON.parse(write("ifcgeo"))).toMatchObject({ project: { title: "Oud" }, iets_anders: 1 });
  });
});
