import { expect, it } from "vitest";
import { buildPilePlanExport, pilePlanIds } from "./pile-plan-export";
import { computeCapacityMatrix } from "./capacity-table";
import { pileBearingCapacityModule } from "./module";
import type { PileInput } from "./types";
import { projectAdvice, tensionSource, type PileAdvice, type TensionSource } from "./pile-advice";
import { tensionPileModule } from "../tension-pile/module";
import type { TensionInput } from "../tension-pile/compute";
import { computeTensionTable } from "../tension-pile/table";
import { nodesText, pathsFrom, readNodes, writeNodes } from "../../../ifcx/projectNodes";
import type { CalculationInstance } from "../../framework/types";
import type { Cpt } from "../../../types/cpt";

const cpt = (id: string, qc: number, pos?: { x_rd: number; y_rd: number }): Cpt => ({
  id, metadata: { source_file: id, ground_level_nap: 0 }, position: pos,
  points: Array.from({ length: 151 }, (_, i) => ({ depth: i * 0.1, depth_nap: -i * 0.1, qc, fs: qc * 0.007, rf: 0.7 })),
});
const cpts = new Map([
  ["DKM101", cpt("DKM101", 10, { x_rd: 155000.1234, y_rd: 463000.5 })],
  ["DKM102", cpt("DKM102", 15, { x_rd: 155020, y_rd: 463010 })],
  ["DKM103", cpt("DKM103", 12)],
]);
const base = pileBearingCapacityModule.defaultInput({ cpts, activeCptId: "DKM101", projectMeta: { title: "", client: "", location: "", project_number: "", author: "", date: "" } }) as PileInput;

it("geeft elke sondering een numerieke ID: de cijfers aan het eind, anders een volgnummer", () => {
  expect([...pilePlanIds(["DKM101", "DKM102"]).values()]).toEqual([101, 102]);
  expect([...pilePlanIds(["S1", "T1"]).values()]).toEqual([1, 2]);
  expect([...pilePlanIds(["CPT000000012345", "CPT000000012346"]).values()]).toEqual([12345, 12346]);
  expect([...pilePlanIds(["Noord", "Zuid"]).values()]).toEqual([1, 2]);
  expect([...pilePlanIds(["A0", "B5"]).values()]).toEqual([1, 2]);
});

it("schrijft de twee bestanden volgens het contract van Pile Plan Studio", () => {
  const m = computeCapacityMatrix(base, cpts, { cptIds: ["DKM101", "DKM102", "DKM103"], toeNaps: [-13, -14.25], sizesMm: [220, 290], targetKn: { minKn: 100, maxKn: 200 } });
  const out = buildPilePlanExport(m, cpts);
  expect(out.cptsCsv).toBe("ID,X,Y,CPT Source ID\n101,155000123,463000500,DKM101\n102,155020000,463010000,DKM102\n");
  const lines = out.adviceCsv.trim().split("\n");
  expect(lines[0]).toBe("CPT ID,Tip,Size,FRD,CPT Source ID");
  // 2 sonderingen met positie × 2 maten × 2 niveaus
  expect(lines).toHaveLength(1 + 8);
  expect(lines[1]).toMatch(/^101,-13\.000,220,\d+\.\d,DKM101$/);
  expect(lines.some((l) => l.startsWith("102,-14.250,290,"))).toBe(true);
  const rc = m.cpts[1].cells[1][0].result.summary.rcNetD;
  expect(lines).toContain(`102,-13.000,290,${(Math.round(rc * 10) / 10).toFixed(1)},DKM102`);
  expect(out.ids).toEqual([{ cptId: "DKM101", id: 101 }, { cptId: "DKM102", id: 102 }]);
  expect(out.noPosition).toEqual(["DKM103"]);
  expect(out.rows).toBe(8);
  expect(out.missing).toEqual([]);
});

it("laat een ontbrekende weerstand leeg in plaats van nul", () => {
  // −40 m ligt onder het einde van de sondering (15 m): niet te berekenen
  const m = computeCapacityMatrix(base, cpts, { cptIds: ["DKM101"], toeNaps: [-13, -40], sizesMm: [220], targetKn: { minKn: 100, maxKn: 200 } });
  const out = buildPilePlanExport(m, cpts);
  expect(out.adviceCsv.trim().split("\n")[2]).toBe("101,-40.000,220,,DKM101");
  expect(out.missing).toHaveLength(1);
  expect(out.missing[0]).toMatchObject({ cptId: "DKM101", sizeMm: 220, toeNap: -40 });
  expect(out.rows).toBe(1);
});

const pull = (): TensionSource => ({
  calcId: "trek", name: "Trek", input: {
    ...(tensionPileModule.defaultInput({ cpts, activeCptId: "DKM101", projectMeta: { title: "", client: "", location: "", project_number: "", author: "", date: "" } }) as TensionInput),
    table: { cptIds: ["DKM101", "DKM102"], toeNaps: [-13], sizesMm: [220] },
  },
});
const table = { cptIds: ["DKM101", "DKM102"], toeNaps: [-13, -40], sizesMm: [220], targetKn: { minKn: 100, maxKn: 200 } };

it("zet de trekweerstand naast de drukweerstand, met een lege cel voor wat niet te berekenen is", () => {
  const source = pull(), out = buildPilePlanExport(computeCapacityMatrix(base, cpts, table), cpts, source);
  const lines = out.adviceCsv.trim().split("\n").map((l) => l.split(","));
  expect(lines[0]).toEqual(["CPT ID", "Tip", "Size", "FRD", "Rt;d", "CPT Source ID"]);
  const shown = computeTensionTable(source.input, cpts).cells[0][0].perCpt[0].mean;
  expect(shown.ok && shown.rtDKn).toBeGreaterThan(0);
  expect(lines[1][4]).toBe((Math.round((shown.ok ? shown.rtDKn : NaN) * 10) / 10).toFixed(1));
  expect(lines[2].slice(3)).toEqual(["", "", "DKM101"]);
  expect(out.tensionRows).toBe(2);
});

it("houdt de bron-ID gelijk bij een andere volgorde of selectie", () => {
  const named = new Map([["Noord, 1", cpt("Noord, 1", 10, { x_rd: 1, y_rd: 2 })], ["007", cpt("007", 10, { x_rd: 3, y_rd: 4 })], ["7", cpt("7", 10, { x_rd: 5, y_rd: 6 })]]);
  const ids = (cptIds: string[]) => buildPilePlanExport(computeCapacityMatrix(base, named, { ...table, cptIds }), named).cptsCsv.trim().split("\n").slice(1).map((l) => l.replace(/^\d+,/, ""));
  expect(ids(["Noord, 1", "007", "7"])).toEqual(['1000,2000,"Noord, 1"', "3000,4000,007", "5000,6000,7"]);
  expect(ids(["7", "007"])).toEqual(["5000,6000,7", "3000,4000,007"]);
});

it("legt het advies in het project vast met zijn herkomst en vindt dezelfde plek terug", () => {
  const calc = (id: string, moduleId: string, input: unknown): CalculationInstance => ({ id, moduleId, name: `Blad ${id}`, input, createdAt: "", updatedAt: "" });
  const input = { ...base, capacityTable: { ...table, tensionCalcId: "trek" } }, calcs = [calc("druk", "pile-bearing-capacity", input), calc("trek", "tension-pile", pull().input)];
  expect(tensionSource(input, calcs)?.calcId).toBe("trek");
  const advice = projectAdvice(calcs, cpts);
  expect(projectAdvice(calcs, cpts)[0]).toBe(advice[0]);
  const payload = { project: { title: "P" }, cpts: [...cpts.values()], bores: [], calculations: calcs.map((c) => ({ id: c.id, module_id: c.moduleId, name: c.name, input: c.input })), advice };
  const paths = new Map<string, string>(), file = writeNodes(payload, paths), text = nodesText(file);
  const node = file.data.find((n) => n.attributes?.["openaec::foundation::bearingAdvice"])!, path = (key: string) => paths.get(key);
  const { entries } = node.attributes!["openaec::foundation::bearingAdvice"] as { entries: Record<string, unknown>[] };
  expect(entries).toHaveLength(8);
  expect(entries[0]).toMatchObject({ order: 0, cpt: path("cpt DKM101"), pileSize: 220, tipLevel: -13, direction: "compression", availability: "available" });
  expect(entries[1]).toMatchObject({ direction: "tension", availability: "available" });
  expect(entries[2]).toEqual({ order: 2, cpt: path("cpt DKM101"), pileSize: 220, tipLevel: -40, direction: "compression", availability: "missing" });
  expect(node.attributes!["openaec::geotechniek::advice"]).toMatchObject({ calculation: path("calculation druk"), tensionCalculation: path("calculation trek"), verticalDatum: "NAP", compression: "Rc;net;d", tension: "Rt;d" });
  expect(file.data.find((n) => n.path === path("cpt DKM101"))!.attributes!["openaec::cpt"]).toEqual({ number: 1, sourceId: "DKM101", x: 155000123, y: 463000500 });
  const again = readNodes(JSON.parse(text));
  expect(again.project.advice).toBeUndefined();
  expect(nodesText(writeNodes({ ...payload, advice }, again.paths))).toBe(text);
});

it("maakt het voorbeeldbestand bij docs/funderingsadvies-ifcx.md", async () => {
  const rows = [
    { cptId: "S01", sizeMm: 320, toeNap: -17.5, rcNetDKn: 655.2, rtDKn: 182.4 },
    { cptId: "S01", sizeMm: 320, toeNap: -18, rcNetDKn: 801.7, rtDKn: 0 },
    { cptId: "007", sizeMm: 320, toeNap: -17.5, rcNetDKn: 590, rtDKn: 171.3 },
    { cptId: "007", sizeMm: 320, toeNap: -18, rcNetDKn: null, rtDKn: null },
  ];
  const advice: PileAdvice[] = [
    { calculationId: "druk", name: "Hal", pileTypeId: "concrete-prefab-prestressed-driven", pileType: "Prefab betonpaal", standard: "nen-9997-2025", rows, tension: { calculationId: "trek", pileType: "Prefab beton, geheid" } },
    { calculationId: "uitbreiding", name: "Uitbreiding", pileTypeId: "concrete-auger", pileType: "Avegaarpaal", rows: rows.map(({ rtDKn: _, ...row }) => ({ ...row, rcNetDKn: row.rcNetDKn && row.rcNetDKn / 2 })) },
  ];
  const project = {
    project: { title: "Voorbeeld funderingsadvies" },
    cpts: [cpt("S01", 10, { x_rd: 155000, y_rd: 463000 }), cpt("007", 12, { x_rd: 155020.5, y_rd: 463010 })].map((c) => ({ ...c, points: c.points.slice(0, 3) })),
    calculations: [["druk", "pile-bearing-capacity", "Hal"], ["trek", "tension-pile", "Hal, trek"], ["uitbreiding", "pile-bearing-capacity", "Uitbreiding"]].map(([id, module_id, name]) => ({ id, module_id, name })),
    advice,
  };
  await expect(nodesText(writeNodes(project, pathsFrom(project, "voorbeeld")))).toMatchFileSnapshot("../../../../../../docs/voorbeelden/funderingsadvies.ifcx");
});
