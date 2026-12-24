// Het funderingsadvies van een paalberekening voor andere tools: per sondering, paalmaat en puntniveau de berekende
// druk- en trekweerstand. De CSV-export en het projectbestand gebruiken allebei deze regels.
import type { Cpt } from "../../../types/cpt";
import type { CalculationInstance } from "../../framework/types";
import { getTensionPileType } from "../tension-pile/catalog";
import { computeTension, correlationFactors, type TensionInput } from "../tension-pile/compute";
import { computeSystems, invalidReason, type CapacityMatrix } from "./capacity-table";
import { pileTypeName, resolvePileType } from "./catalog";
import type { PileInput } from "./types";

/** De trekberekening die de gebruiker aan de draagvermogentabel koppelde. */
export interface TensionSource { calcId: string; name: string; input: TensionInput }

export interface AdviceRow {
  cptId: string;
  sizeMm: number;
  toeNap: number;
  /** Rc;net;d [kN]; null = niet te berekenen. */
  rcNetDKn: number | null;
  /** Rt;d [kN]; null = niet te berekenen, undefined = geen trekberekening. */
  rtDKn?: number | null;
  /** Waarom de drukweerstand ontbreekt. */
  reason?: string;
}

/** De gekoppelde trekberekening, of null als er geen is of als zij niet meer bestaat. */
export function tensionSource(input: PileInput, calcs: CalculationInstance[]): TensionSource | null {
  const id = input.capacityTable?.tensionCalcId;
  const calc = id ? calcs.find((c) => c.id === id && c.moduleId === "tension-pile") : undefined;
  return calc ? { calcId: calc.id, name: calc.name, input: calc.input as TensionInput } : null;
}

/** Rt;d per sondering met ξ3, zoals in de trekweerstandstabel. Null als die sondering of paal niet te berekenen is. */
function tensionOf(source: TensionSource, cpts: Map<string, Cpt>): (cptId: string, sizeMm: number, toeNap: number) => number | null {
  const chosen = source.input.table?.cptIds ?? [...cpts.keys()];
  const count = chosen.filter((id) => cpts.has(id)).length;
  const { xi3 } = correlationFactors(Math.max(1, count), source.input.stiffStructure);
  return (cptId, sizeMm, toeNap) => {
    const cpt = cpts.get(cptId);
    if (!cpt || !chosen.includes(cptId)) return null;
    const result = computeTension({ ...source.input, cptId, sizeMm, pileToeNap: toeNap }, cpt, xi3);
    return result.ok && Number.isFinite(result.rtDKn) ? result.rtDKn : null;
  };
}

/** Alle regels van één paaltype, ook de combinaties die niet te berekenen zijn. */
export function adviceRows(m: CapacityMatrix, cpts: Map<string, Cpt>, tension: TensionSource | null = null): AdviceRow[] {
  const pull = tension && tensionOf(tension, cpts);
  return m.cpts.flatMap((c) => m.sizesMm.flatMap((sizeMm, si) => m.toeNaps.map((toeNap, li): AdviceRow => {
    const r = c.cells[si][li].result;
    const ok = !c.missing && r.ok && Number.isFinite(r.summary.rcNetD);
    return {
      cptId: c.cptId, sizeMm, toeNap, rcNetDKn: ok ? r.summary.rcNetD : null,
      ...(pull ? { rtDKn: pull(c.cptId, sizeMm, toeNap) } : {}),
      ...(ok ? {} : { reason: c.missing ? "sondering ontbreekt" : invalidReason(r.error, r.errorCode) }),
    };
  })));
}

/** Het advies van één berekening en één paaltype. */
export interface PileAdvice {
  calculationId: string;
  name: string;
  pileTypeId: string;
  pileType: string;
  standard?: string;
  rows: AdviceRow[];
  tension?: { calculationId: string; pileType: string; group?: { spacingXM: number; spacingYM: number } };
}

const cache = new WeakMap<object, { key: unknown[]; advice: PileAdvice[] }>();

/** Het advies uit elke paalberekening met een ingestelde draagvermogentabel. Zonder tabel is er geen advies. */
export function projectAdvice(calcs: CalculationInstance[], cpts: Map<string, Cpt>): PileAdvice[] {
  return calcs.flatMap((calc) => {
    const input = calc.input as PileInput | undefined;
    if (calc.moduleId !== "pile-bearing-capacity" || !input?.capacityTable) return [];
    const tension = tensionSource(input, calcs);
    // Opslaan mag niet elke keer opnieuw rekenen: zelfde invoer en sonderingen, zelfde advies.
    const key = [calc.id, calc.name, tension?.name, tension?.input, ...cpts.values()];
    const known = cache.get(input);
    if (known && known.key.length === key.length && known.key.every((v, i) => v === key[i])) return known.advice;
    let advice: PileAdvice[] = [];
    try {
      const { sizesMm = [input.diameterMm], ...table } = input.capacityTable;
      advice = computeSystems(input, cpts, { ...table, sizesMm }).map((system): PileAdvice => {
        const type = resolvePileType({ ...input, pileTypeId: system.pileTypeId });
        const pull = system.main ? tension : null, group = pull?.input.group;
        return {
          calculationId: calc.id, name: calc.name, pileTypeId: system.pileTypeId, pileType: type ? pileTypeName(type) : system.pileTypeId,
          ...(input.standard ? { standard: input.standard } : {}),
          rows: adviceRows(system.m, cpts, pull).filter((row) => cpts.has(row.cptId)),
          ...(pull ? { tension: {
            calculationId: pull.calcId, pileType: getTensionPileType(pull.input.pileTypeId)?.name ?? pull.input.pileTypeId,
            ...(group ? { group: { spacingXM: group.spacingXM, spacingYM: group.spacingYM } } : {}),
          } } : {}),
        };
      });
    } catch { /* de tabel is nog niet goed ingevuld: geen advies */ }
    cache.set(input, { key, advice });
    return advice;
  });
}
