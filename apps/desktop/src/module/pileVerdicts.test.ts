import { beforeEach, expect, it } from "vitest";
import { useCalculationsStore } from "../calc/framework/store";
import type { PileInput } from "../calc/modules/pile-bearing-capacity/types";
import { buildPileReport } from "../calc/modules/pile-bearing-capacity/parts/build-report";
import { computePile } from "../calc/modules/pile-bearing-capacity/compute";
import { execute } from "../openaec-kit/session";
import { openContentByFilename, useCptStore, type ProjectDocument } from "../store/useCptStore";
import type { Cpt } from "../types/cpt";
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
beforeEach(async () => { stubWasm(); await startTestScreen(); });

it("retains the complete loaded capacity and check", async () => {
  await load();
  await pile({nEd: 100});
  expect(computePile(input(), front().cpts.get("A")!).summary).toMatchObject({
    rcCal: expect.closeTo(676.4846438846322, 8), rcD: expect.closeTo(405.566333264168, 8), rcK: expect.closeTo(486.6795999170016, 8),
    rcNetD: expect.closeTo(346.2685067772407, 8), unityCheck: expect.closeTo(0.28879322849978784, 8), passes: true,
  });
});

it("gives capacity without a verdict when no load was entered", async () => {
  await load();
  expect(await pile()).toMatchObject({status: {ok: false, pending: true, text: expect.stringContaining("346 kN")}});
  expect(await ai("calculation.get", {id: "pile"})).toMatchObject({result: {summary: {unityCheck: null, passes: null}}});
  expect(computePile({...input(), strengthCheck: {enabled: true}}, front().cpts.get("A")!).strength).toBeUndefined();
});

it("gives no verdict for a load below zero", async () => {
  await load();
  expect(await pile({nEd: -50})).toMatchObject({status: {ok: false, pending: true}});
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
