// De normbasis van een berekening: norm, wijzigingsblad, nationale bijlage en de gebruikte factoren.
// Eén plek voor het scherm en het rapport. Alles is concept: geen factorset is onafhankelijk beoordeeld.
import { nl, sectionTitle, table, paragraph, type Cursor } from "./modules/pile-bearing-capacity/parts/pile-report-pdf";
import type { PileInput, PileResult } from "./modules/pile-bearing-capacity/types";
import { resolvePileType } from "./modules/pile-bearing-capacity/catalog";
import { getStandard } from "./modules/pile-bearing-capacity/standards";
import { getTensionPileType } from "./modules/tension-pile/catalog";
import { tensionFactors, type TensionInput } from "./modules/tension-pile/compute";
import { DEFAULT_FACTORS as SPREAD_FACTORS, FACTOR_SETS as SPREAD_SETS, type SpreadFactors } from "./modules/spread-foundation/catalog";
import type { SpreadInput } from "./modules/spread-foundation/compute";
import { normalizeWallInput, type WallInput } from "./modules/sheet-pile-wall/compute";
import type { LateralInput } from "./modules/laterally-loaded-pile/compute";

export interface CalcBasis {
  norm: string;
  /** Wijzigingsblad; null = de factorset noemt geen uitgave. */
  amendment: string | null;
  /** Nationale bijlage: verwerkt in de norm, een eigen document, of niet van toepassing (null). */
  annex: "included" | string | null;
  factors: Array<{ symbol: string; value: number; digits?: number; source?: string }>;
}

const NB_PILE = "NEN 9997-1:2016";
const editions: Record<string, Pick<CalcBasis, "norm" | "amendment" | "annex">> = {
  "nen-6743-1991": { norm: "NEN 6743:1991", amendment: null, annex: null },
  "nen-6743-2006": { norm: "NEN 6743-1:2006", amendment: null, annex: null },
  "nen-9997-2012": { norm: "NEN 9997-1:2011", amendment: "C1:2012", annex: "included" },
  "nen-9997-2017": { norm: NB_PILE, amendment: "C2:2017", annex: "included" },
  "nen-9997-2025": { norm: "NEN 9997-1:2025", amendment: "C1:2025", annex: "included" },
};

function pile(i: PileInput, r: PileResult): CalcBasis {
  const standard = getStandard(i.standard), type = resolvePileType(i), edition = editions[standard?.id ?? "nen-9997-2017"];
  const xi = r.summary.historicalXi;
  return { ...edition, factors: [
    ...(type ? [{ symbol: "α_p", value: type.alphaP, source: "7.c" }, { symbol: "α_s", value: type.alphaS, digits: 4, source: "7.c" }] : []),
    ...(xi === undefined ? [{ symbol: "ξ_3", value: r.summary.xi3, source: "A.10" }, { symbol: "ξ_4", value: r.summary.xi4, source: "A.10" }] : [{ symbol: "ξ", value: xi }]),
    { symbol: "γ_m", value: i.gammaM }, { symbol: "γ_f;nk", value: i.gammaFnk },
  ] };
}

function tension(i: TensionInput): CalcBasis {
  const f = tensionFactors(i), alphaT = getTensionPileType(i.pileTypeId)?.alphaT;
  return { ...editions["nen-9997-2017"], factors: [
    ...(alphaT === undefined ? [] : [{ symbol: "α_t", value: alphaT, digits: 4, source: "7.c" }]),
    { symbol: "ξ", value: f.xi, source: "A.10" }, { symbol: "γ_m;var;qc", value: f.gammaVar }, { symbol: "γ_s;t", value: f.gammaSt }, { symbol: "γ_γ", value: f.gammaGamma },
  ] };
}

function spread(i: SpreadInput): CalcBasis {
  const f = { ...SPREAD_FACTORS, ...i.factors };
  // Een eigen waarde staat niet in de tabel.
  const tableOf = (key: keyof SpreadFactors) => (SPREAD_SETS.some((set) => set.factors[key] === f[key]) ? "A.4a" : undefined);
  return { norm: "NEN 9997-1", amendment: null, annex: "included", factors: [
    { symbol: "γ_φ", value: f.gammaPhi, source: tableOf("gammaPhi") }, { symbol: "γ_c", value: f.gammaC, source: tableOf("gammaC") }, { symbol: "γ_cu", value: f.gammaCu, source: tableOf("gammaCu") }, { symbol: "γ_γ", value: f.gammaGamma, source: tableOf("gammaGamma") },
    { symbol: "γ_G;pons", value: f.gammaGPunch }, { symbol: "γ_G;stb", value: f.gammaGStb }, { symbol: "γ_G;dst", value: f.gammaGDst }, { symbol: "γ_Q;dst", value: f.gammaQDst },
  ] };
}

function wall(input: WallInput): CalcBasis {
  const i = normalizeWallInput(input), f = i.factors, timber = i.construction !== "sheet-pile";
  return { norm: `NEN 9997-1 · CUR 166 · ${timber ? "NEN-EN 1995-1-1" : "NEN-EN 1993-5"}`, amendment: null, annex: "included", factors: [
    { symbol: "γ_φ", value: f.gammaPhi, digits: 3 }, { symbol: "γ_c", value: f.gammaC }, { symbol: "γ_cu", value: f.gammaCu }, { symbol: "γ_γ", value: f.gammaGamma },
    { symbol: "γ_Q", value: f.gammaQ }, { symbol: "γ_k", value: f.gammaK }, ...(timber ? [] : [{ symbol: "γ_M0", value: f.gammaM0 }]),
  ] };
}

function lateral(i: LateralInput): CalcBasis {
  const s = i.section, concrete = s.kind.startsWith("concrete");
  return { norm: `CUR 166 · ${concrete ? "NEN-EN 1992-1-1" : "NEN-EN 1993-1-1"}`, amendment: null, annex: `${concrete ? "NEN-EN 1992-1-1" : "NEN-EN 1993-1-1"}/NB`,
    factors: concrete && s.fcdMpa > 0 ? [{ symbol: "f_ck / f_cd", value: s.fckMpa / s.fcdMpa }] : [] };
}

/** De normbasis, of null bij een berekening die geen norm volgt (een vuistregel) of andere berekeningen bundelt. */
export function basisOf(moduleId: string, input: unknown, result: unknown): CalcBasis | null {
  if (result && typeof result === "object" && (result as { ok?: boolean }).ok === false) return null;
  switch (moduleId) {
    case "pile-bearing-capacity": return pile(input as PileInput, result as PileResult);
    case "tension-pile": return tension(input as TensionInput);
    case "spread-foundation": return spread(input as SpreadInput);
    case "sheet-pile-wall": return wall(input as WallInput);
    case "laterally-loaded-pile": return lateral(input as LateralInput);
    default: return null;
  }
}

/** Het onderdeel Normbasis, achteraan in elk rapport. */
export function renderBasis(c: Cursor, moduleId: string, input: unknown, result: unknown): void {
  const b = basisOf(moduleId, input, result);
  if (!b) return;
  sectionTitle(c, "Normbasis (concept)");
  table(c, [{ label: "Onderdeel", width: 40 }, { label: "Gebruikt", width: 90 }, { label: "Bron", width: 40 }], [
    ["Norm", b.norm, ""],
    ["Wijzigingsblad", b.amendment ?? "niet vastgelegd bij deze factoren", ""],
    ["Nationale bijlage", b.annex === "included" ? "verwerkt in NEN 9997-1" : b.annex ?? "niet van toepassing", ""],
    ...b.factors.map((f) => [f.symbol, nl(f.value, f.digits ?? 2), f.source ? `tabel ${f.source}` : "invoer of standaardwaarde"]),
  ]);
  paragraph(c, "Concept: de factoren zijn niet onafhankelijk beoordeeld. Controleer ze tegen de norm voor gebruik in een ontwerp.", { italic: true, size: 7.5 });
}
