import { beforeEach, expect, it, vi } from "vitest";
import { nodesText, writeNodes } from "../ifcx/projectNodes";
import { host } from "../openaec-kit/host";
import { execute } from "../openaec-kit/session";
import { saveProjectTo } from "../store/projectSave";
import { addBoreToActiveProject, openContentByFilename, useCptStore, type ProjectDocument } from "../store/useCptStore";
import { parseProjectFile } from "../types/projectFile";
import { documentText, flush } from "./screen";
import { getProject, run } from "./module";
import { said, startTestScreen, stubWasm } from "./testScreen";

const store = useCptStore.getState;
const front = () => store().documents.find(doc => doc.id === store().activeDocId) as ProjectDocument;
const ai = (id: string, params = {}) => execute(id, params, "assistant");
const openSite = (file: string) => openContentByFilename(file, "site.ifcx");
const project = {title: "site"};
const metadata = {source_file: "A.gef"};

beforeEach(async () => { stubWasm(); await startTestScreen(); });

async function save() {
  let text = "";
  await saveProjectTo(front().id, "site.ifcx", {name: "site.ifcx", write: async blob => {
    text = new TextDecoder("utf-8", {ignoreBOM: true}).decode(await blob.arrayBuffer());
  }});
  return text;
}

const channels = {
  depth: ["mm", 1000, 2000], depthNap: ["cm", -10, -20], qc: ["kPa", 10000, 20000],
  fs: ["Pa", 100000, 200000], u2: ["kN/m²", 50, 100], rf: ["1", 0.01, 0.02],
  inclination: ["rad", Math.PI / 6, Math.PI / 3],
} as const;
const key = (name: string) => "openaec::geotechniek::cpt::" + name;
type Channel = {unit: string; value: number[]};
const values = (text: string) => (JSON.parse(text).data as {attributes: Record<string, Channel>}[])
  .find(n => n.attributes[key("qc")])!.attributes;

it.each(["screen", "command"])("writes edited measurements in the original units via the %s", async by => {
  const point = {depth: 1, depth_nap: -0.1, qc: 10, fs: 0.1, u2: 0.05, rf: 1, inclination: 30};
  const source = writeNodes({project, cpts: [{id: "A", metadata, points: [point, {...point, depth: 3}]}]}, new Map());
  const data = JSON.parse(nodesText(source));
  const attrs = data.data.find((n: {attributes: Record<string, Channel>}) => n.attributes[key("qc")]).attributes;
  for (const [name, [unit, first]] of Object.entries(channels)) {
    const channel = attrs[key(name)];
    channel.unit = unit;
    channel.value = [first, name === "depth" ? 3000 : first * 1.23];
  }
  const raw = JSON.stringify(data);
  await openSite(raw);
  expect(await save()).toBe(raw);
  const cpt = front().cpts.get("A")!;
  expect(cpt.points[0].qc).toBe(10);
  const points = [{depth: 2, depth_nap: -0.2, qc: 20, fs: 0.2, u2: 0.1, rf: 2, inclination: 60}, cpt.points[1]];
  if (by === "screen") store().replaceCpt({...cpt, points});
  else await ai("cpt.update", {id: "A", changes: {points}});
  const preview = await documentText(), saved = await save();
  for (const text of [preview, saved]) {
    const actual = values(text);
    for (const [name, [unit, , edited]] of Object.entries(channels)) {
      expect(actual[key(name)].unit).toBe(unit);
      expect(actual[key(name)].value[0]).toBeCloseTo(edited, 9);
      expect(actual[key(name)].value[1]).toBe(attrs[key(name)].value[1]);
    }
  }
  await openContentByFilename(saved, "copy.ifcx");
  const read = front().cpts.get("A")!.points[0];
  for (const [field, value] of Object.entries(points[0])) expect(read[field as keyof typeof read]).toBeCloseTo(value, 10);
});

it("allows other edits to metadata with an existing invalid date", async () => {
  const cpt = {id: "A", metadata: {...metadata, date: "2020-04-31"}, points: [{depth: 1, qc: 2}]};
  await openContentByFilename(JSON.stringify({project, cpts: [cpt]}), "old.ifcgeo");
  store().replaceCpt({...cpt, metadata: {...cpt.metadata, project_name: "New"}});
  await flush();
  expect(said).toEqual([]);
  expect(getProject().cpts.get("A")!.metadata).toMatchObject({date: "2020-04-31", project_name: "New"});
  await expect(ai("cpt.update", {id: "A", changes: {metadata: {...metadata, date: "2020-04-32"}}})).rejects.toThrow("YYYY-MM-DD");
});

const bore = (date: string) => `#GEFID = 1, 1, 0
#REPORTCODE = GEF-BORE-Report, 1, 0, 0
#TESTID = B-test
#MEASUREMENTTEXT = 16, ${date}, date
#COLUMN = 2
#COLUMNINFO = 1, m, diepte bovenkant laag, 1
#COLUMNINFO = 2, m, diepte onderkant laag, 2
#COLUMNSEPARATOR = ;
#RECORDSEPARATOR = !
#EOH=
0;1.2;'Ks2h1;grijs';!
1.2;3.4;'Zs1';!`;

it.each([["2020-01-02", "2020-01-02"], ["02-01-2020", "2020-01-02"], ["31-02-2020", undefined]] as const)("imports GEF borehole dates the same way on both paths (%s)", async (date, expected) => {
  const text = bore(date);
  await openSite(nodesText(writeNodes({project}, new Map())));
  await addBoreToActiveProject(text, "B-test.gef");
  await flush();
  expect(front().bores.has("B-test")).toBe(true);
  expect(front().bores.get("B-test")?.metadata.start_date).toBe(expected);
  expect(front().bores.get("B-test")?.metadata.extra?.["ogs:source-gef"]).toBe(text);
  const read = vi.spyOn(host, "readBytes").mockResolvedValue(new TextEncoder().encode(text));
  try {
    await run("bore.import", {path: "B-test.gef", replace: true});
    expect(getProject().bores.get("B-test")?.metadata.start_date).toBe(expected);
  } finally { read.mockRestore(); }
});

it("keeps a BOM on untouched save and merges edited legacy IFCX for preview and save", async () => {
  const raw = "\uFEFF" + JSON.stringify({header: {metadata: {openGeoStudio: {project}}}, data: []});
  await openSite(raw);
  expect(await save()).toBe(raw);
  await ai("project.update", {client: "Edited"});
  expect(parseProjectFile(await documentText()).project.client).toBe("Edited");
  const saved = await save();
  expect(saved.startsWith("\uFEFF")).toBe(true);
  expect(parseProjectFile(saved).project.client).toBe("Edited");
});
