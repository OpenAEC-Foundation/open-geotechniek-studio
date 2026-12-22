// Paalkeuzes uit het funderingsadvies voor een programma dat de constructie
// boven de palen rekent: per paaltype, maat en puntniveau het laagste
// Rc;net;d over alle sonderingen van het advies.
//
// Een keuze staat er alleen in als elke sondering een uitkomst geeft: een
// niveau waar één sondering te kort is, mag nooit als draagkrachtig gelden.
// Dieper zonder meer draagvermogen blijft ook weg.
import type { Cpt } from '../../../types/cpt';
import type { CalculationInstance } from '../../framework/types';
import { computeSystems, defaultCapacityConfig, levelMin } from '../pile-bearing-capacity/capacity-table';
import type { PileInput } from '../pile-bearing-capacity/types';
import type { AdviceInput } from './types';

export interface PileOption {
  /** Naam van de paalberekening waar de keuze uit komt. */
  calculation: string;
  pileTypeId: string;
  sizeMm: number;
  /** Andere zijde van een rechthoekige paal; anders gelijk aan de maat. */
  sideBMm: number;
  headNap: number;
  toeNap: number;
  lengthM: number;
  /** Laagste Rc;net;d over de sonderingen, kN. */
  rcNetD: number;
  governingCptId: string;
}
export interface FoundationAdvice {
  /** Het advies; bij één paalberekening haar id en naam, met lege adviesgegevens. */
  advice: { id: string; name: string; reference: string; version: string; status: string };
  cptIds: string[];
  /** Aantal keuzes: 0 als er voor geen enkel niveau een bruikbare uitkomst is. */
  count: number;
  options: PileOption[];
  /** Niveaus die vervielen omdat een sondering er geen uitkomst geeft: hoe vaak per sondering. */
  notComputed: { cptId: string; count: number }[];
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** `instance` is een funderingsadvies (alle paalberekeningen daarin) of één paalberekening. */
export function foundationAdvice(instance: CalculationInstance, all: CalculationInstance[], cpts: Map<string, Cpt>): FoundationAdvice {
  const advice = instance.moduleId === 'foundation-advice' ? instance.input as AdviceInput : null;
  if (!advice && instance.moduleId !== 'pile-bearing-capacity') throw new Error('Kies een funderingsadvies of een berekening van het paaldraagvermogen');
  const piles = advice ? all.filter((c) => c.moduleId === 'pile-bearing-capacity' && (!advice.calcIds || advice.calcIds.includes(c.id))) : [instance];
  if (!piles.length) throw new Error('Het funderingsadvies bevat geen berekening van het paaldraagvermogen');
  const cptIds = advice ? [...cpts.keys()].filter((id) => !advice.cptIds || advice.cptIds.includes(id))
    : defaultCapacityConfig(instance.input as PileInput, [...cpts.keys()]).cptIds;
  if (!cptIds.length) throw new Error('Het funderingsadvies bevat geen sonderingen');

  const options: PileOption[] = [], missing = new Map<string, number>();
  for (const calc of piles) {
    const input = calc.input as PileInput;
    const config = { ...defaultCapacityConfig(input, cptIds), cptIds };
    for (const { pileTypeId, m } of computeSystems(input, cpts, config)) m.sizesMm.forEach((sizeMm, si) => {
      let best = 0;
      // Niveaus lopen van boven naar beneden.
      m.toeNaps.forEach((toeNap, li) => {
        if (toeNap >= input.pileTopNap) return;
        const min = levelMin(m, si, li);
        for (const id of min.invalid) missing.set(id, (missing.get(id) ?? 0) + 1);
        if (min.invalid.length || min.rcMinD === null || !Number.isFinite(min.rcMinD) || min.rcMinD <= best) return;
        best = min.rcMinD;
        options.push({
          calculation: calc.name, pileTypeId, sizeMm,
          sideBMm: pileTypeId === input.pileTypeId && sizeMm === input.diameterMm ? input.sideBMm ?? sizeMm : sizeMm,
          headNap: input.pileTopNap, toeNap,
          lengthM: round(input.pileTopNap - toeNap, 3), rcNetD: Math.floor(min.rcMinD * 10) / 10, governingCptId: min.cptId!,
        });
      });
    });
  }
  return {
    advice: { id: instance.id, name: instance.name, reference: advice?.reference ?? '', version: advice?.version ?? '', status: advice?.status ?? '' },
    cptIds, count: options.length, options, notComputed: [...missing].map(([cptId, count]) => ({ cptId, count })),
  };
}
