import { describe, expect, it } from "vitest";
import { basisOf } from "./basis";
import { CALC_REGISTRY } from "./framework/registry";
import { lateralExample } from "./modules/laterally-loaded-pile/compute";
import { wallExample } from "./modules/sheet-pile-wall/compute";
import type { ProjectContext } from "./framework/types";

const ctx: ProjectContext = { cpts: new Map(), activeCptId: null, projectMeta: { title: "", project_number: "" } as ProjectContext["projectMeta"] };
const input = (id: string) => id === "laterally-loaded-pile" ? lateralExample : id === "sheet-pile-wall" ? wallExample(0) : CALC_REGISTRY.find((m) => m.id === id)!.defaultInput(ctx);
const basis = (id: string, change: object = {}) => basisOf(id, { ...(input(id) as object), ...change }, { ok: true, summary: { xi3: 1.39, xi4: 1.39 } })!;
const factor = (b: ReturnType<typeof basis>, symbol: string) => b.factors.find((f) => f.symbol === symbol)?.value;

describe("normbasis", () => {
  it("elke berekening met een norm heeft een normbasis met factoren", () => {
    for (const m of CALC_REGISTRY.filter((m) => !["driving-assessment", "foundation-advice"].includes(m.id))) {
      const b = basis(m.id);
      expect(b.norm, m.id).toMatch(/NEN|CUR/);
      expect(b.factors.length, m.id).toBeGreaterThan(0);
      expect(b.factors.every((f) => Number.isFinite(f.value)), m.id).toBe(true);
    }
  });
  it("volgt de normversie en de invoer van de paal", () => {
    expect(basis("pile-bearing-capacity", { standard: "nen-9997-2017" })).toMatchObject({ norm: "NEN 9997-1:2016", amendment: "C2:2017", annex: "included" });
    expect(basis("pile-bearing-capacity", { standard: "nen-9997-2012" }).amendment).toBe("C1:2012");
    expect(factor(basis("pile-bearing-capacity", { gammaM: 1.25 }), "γ_m")).toBe(1.25);
  });
  it("toont eigen factoren en noemt geen uitgave die niet vaststaat", () => {
    const b = basis("spread-foundation", { factors: { gammaPhi: 1.2 } });
    expect(factor(b, "γ_φ")).toBe(1.2);
    expect(b.amendment).toBeNull();
  });
  it("een vuistregel of een mislukte berekening heeft er geen", () => {
    expect(basis("driving-assessment")).toBeNull();
    expect(basisOf("tension-pile", {}, { ok: false })).toBeNull();
  });
});
