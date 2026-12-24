import { describe, expect, it } from "vitest";
import type { Cpt } from "../../../types/cpt";
import type { CalculationInstance } from "../../framework/types";
import { foundationAdvice } from "../foundation-advice/pile-options";
import { DEFAULT_ADVICE } from "../foundation-advice/types";
import { lengthText, systemTexts } from "../foundation-advice/texts";
import { chooseLevels, computeCapacityMatrix, defaultCapacityConfig, governingLevels, typeInput } from "./capacity-table";
import { getPileType } from "./catalog";
import { computePile } from "./compute";
import { pileBearingCapacityModule } from "./module";
import { PILE_LIMITS, checkPileLength } from "./pile-limits";
import { applyPileSystem } from "./pile-systems";
import type { PileInput } from "./types";

const cpt: Cpt = { id: "A", metadata: { source_file: "synthetisch", ground_level_nap: 0 }, points: Array.from({ length: 401 }, (_, i) => ({ depth: i * 0.1, depth_nap: -i * 0.1, qc: 5 + i * 0.02 })) };
const cpts = new Map([["A", cpt]]);
const start = pileBearingCapacityModule.defaultInput({ cpts, activeCptId: "A", projectMeta: { title: "", client: "", location: "", project_number: "", author: "", date: "" } }) as PileInput;
const base: PileInput = { ...applyPileSystem(start, "prefab-concrete"), diameterMm: 250, pileTopNap: 0, pileToeNap: -15, nEd: 0 };
const factors = { alphaP: 1, alphaS: 0.02, alphaT: 0, beta: 1, s: 1, source: "Zelfverklaring (test)", edition: "2017" };
const hsp: PileInput = { ...applyPileSystem(base, "hsp"), projectFactors: factors as PileInput["projectFactors"], axialStiffnessKn: 5e5 };
const calc = (input: PileInput): CalculationInstance => ({ id: "p", moduleId: "pile-bearing-capacity", name: "p", input, createdAt: "", updatedAt: "" });
const advice: CalculationInstance = { id: "a", moduleId: "foundation-advice", name: "a", input: { ...DEFAULT_ADVICE }, createdAt: "", updatedAt: "" };

describe("grens per paaltype", () => {
  it("hoort bij bestaande paaltypen", () => {
    for (const id of Object.keys(PILE_LIMITS)) expect(getPileType(id), id).toBeDefined();
  });
  it.each([[-17.5, "ok"], [-17.6, "attention"], [-20, "attention"], [-20.1, "tooLong"]] as const)("prefab 250 mm, punt op %s: %s", (toe, status) => {
    expect(checkPileLength({ ...base, pileToeNap: toe }).status).toBe(status);
  });
  it("prefab: de grens groeit mee met de maat en begint bij de paalkop", () => {
    expect(checkPileLength({ ...base, diameterMm: 320 }).maxM).toBeCloseTo(25.6, 9);
    expect(checkPileLength({ ...base, pileTopNap: -2, pileToeNap: -22 }).status).toBe("attention");
  });
  it("een eigen grens gaat voor, ook bij een type zonder richtwaarde", () => {
    expect(checkPileLength({ ...base, pileToeNap: -21, maxLengthM: 22 })).toMatchObject({ status: "ok", own: true, maxM: 22 });
    expect(checkPileLength({ ...base, pileTypeId: "concrete-bored" }).status).toBe("none");
    expect(checkPileLength({ ...base, pileTypeId: "concrete-bored", maxLengthM: 14 }).status).toBe("tooLong");
  });
  it("een ander paaltype erft de eigen grens niet", () => {
    expect(applyPileSystem({ ...base, maxLengthM: 22 }, "vibro").maxLengthM).toBeUndefined();
    expect(typeInput({ ...base, maxLengthM: 22 }, "steel-pipe-driven-open").maxLengthM).toBeUndefined();
  });
});

describe("berekening en tabel", () => {
  it("een enkele berekening rekent door en meldt de lengte", () => {
    const r = computePile({ ...base, pileToeNap: -21 }, cpt);
    expect(r.ok).toBe(true);
    expect(r.warnings.join(" ")).toContain("Paal te lang: 21,0 m");
    expect(computePile({ ...base, pileToeNap: -19 }, cpt).warnings.join(" ")).toContain("Lange paal: 19,0 m");
    expect(computePile(base, cpt).warnings.join(" ")).not.toMatch(/Paal te lang|Lange paal/);
  });
  it("kiest in de tabel geen paal boven de grens", () => {
    const input: PileInput = { ...base, capacityTable: { cptIds: ["A"], toeNaps: [-15, -21], sizesMm: [250, 290], targetKn: { minKn: 1, maxKn: 1e6 } } };
    const deep = computePile({ ...input, pileToeNap: -21 }, cpt).summary.rcNetD, shallow = computePile(input, cpt).summary.rcNetD;
    expect(deep).toBeGreaterThan(shallow);
    const m = computeCapacityMatrix(input, cpts, { ...defaultCapacityConfig(input, ["A"]), targetKn: { minKn: (deep + shallow) / 2, maxKn: 1e6 } });
    expect(m.cpts[0].cells[0][1].result).toMatchObject({ ok: false, errorCode: "pileTooLong" });
    expect(m.cpts[0].cells[1][1].result.ok).toBe(true);
    expect(chooseLevels(m)[0].reached).toBe(0);
    expect(governingLevels(m, [m.target.minKn])[0].cells[0].reached).toBe(false);
  });
});

describe("HSP-paal", () => {
  it("krijgt de buismaat en rekent alleen met projectfactoren", () => {
    expect(hsp.diameterMm).toBe(180);
    expect(computePile({ ...hsp, projectFactors: undefined }, cpt).errorCode).toBe("factorsMissing");
    expect(computePile(hsp, cpt).ok).toBe(true);
  });
  it("is hoogstens 17 m en 250 kN", () => {
    expect(checkPileLength({ ...hsp, pileToeNap: -17 }).status).toBe("ok");
    expect(checkPileLength({ ...hsp, pileToeNap: -17.5 }).status).toBe("tooLong");
    expect(computePile({ ...hsp, nEd: 300 }, cpt).warnings.join(" ")).toContain("250 kN");
    expect(systemTexts("concrete-hsp", "concrete", false).title).toContain("HSP");
  });
});

describe("paalkeuzes van het funderingsadvies", () => {
  const table = (toeNaps: number[], sizesMm: number[]) => ({ cptIds: ["A"], toeNaps, sizesMm });
  it("laat te lange palen weg en telt ze per maat", () => {
    const r = foundationAdvice(advice, [calc({ ...base, capacityTable: table([-15, -19, -21, -22], [250, 290]) })], cpts);
    expect(r.options.filter((o) => o.sizeMm === 250).every((o) => o.lengthM <= 20)).toBe(true);
    expect(r.options.some((o) => o.sizeMm === 290 && o.lengthM === 22)).toBe(true);
    expect(r.tooLong).toEqual([{ pileTypeId: base.pileTypeId, sizeMm: 250, maxLengthM: 20, count: 2 }]);
    expect(r.notComputed).toEqual([]);
  });
  it("begrenst het draagvermogen van de HSP-paal en noemt geen diepere paal zonder winst", () => {
    const r = foundationAdvice(advice, [calc({ ...hsp, capacityTable: table([-8, -12, -14, -16, -18], [180]) })], cpts);
    expect(Math.max(...r.options.map((o) => o.rcNetD))).toBe(250);
    expect(r.options.filter((o) => o.rcNetD === 250)).toHaveLength(1);
    expect(r.tooLong[0]).toMatchObject({ maxLengthM: 17, count: 1 });
  });
  it("beschrijft de lengte in het rapport", () => {
    expect(lengthText(checkPileLength(base))).toBe("15,0 m, L/D = 60; grens 20,0 m (80 x D): voldoet");
    expect(lengthText(checkPileLength({ ...base, pileToeNap: -21 }))).toContain("te lang");
  });
});
