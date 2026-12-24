import { expect, it } from 'vitest';
import type { Cpt } from '../../../types/cpt';
import type { CalculationInstance } from '../../framework/types';
import { pileBearingCapacityModule } from '../pile-bearing-capacity/module';
import { computePile } from '../pile-bearing-capacity/compute';
import type { PileInput } from '../pile-bearing-capacity/types';
import { foundationAdvice } from './pile-options';
import { DEFAULT_ADVICE } from './types';

const cpt = (id: string, qc: number, depth = 25): Cpt => ({ id, metadata: { source_file: 'synthetisch', ground_level_nap: 0 },
  points: Array.from({ length: depth * 10 + 1 }, (_, i) => ({ depth: i * 0.1, depth_nap: -i * 0.1, qc })) });
const cpts = new Map([['A', cpt('A', 10)], ['B', cpt('B', 15)], ['KORT', cpt('KORT', 15, 15)]]);
const base = pileBearingCapacityModule.defaultInput({ cpts, activeCptId: 'A', projectMeta: { title: '', client: '', location: '', project_number: '', author: '', date: '' } }) as PileInput;
const input: PileInput = { ...base, capacityTable: { cptIds: ['A'], toeNaps: [-12, -13, -14, -20], sizesMm: [250, 290] } };
const calc = (id: string, moduleId: string, value: unknown): CalculationInstance => ({ id, moduleId, name: id, input: value, createdAt: '', updatedAt: '' });
const pile = calc('paal', 'pile-bearing-capacity', input);
const advice = (patch: object) => calc('advies', 'foundation-advice', { ...DEFAULT_ADVICE, ...patch });

it('geeft per maat en niveau het laagste draagvermogen over de sonderingen van het advies', () => {
  const r = foundationAdvice(advice({ cptIds: ['A', 'B'] }), [pile], cpts);
  expect(r.cptIds).toEqual(['A', 'B']);
  expect(r.notComputed).toEqual([]);
  expect(r.advice).toMatchObject({ id: 'advies', status: 'concept' });
  expect(r.count).toBe(r.options.length);
  const o = r.options.find((x) => x.sizeMm === 290 && x.toeNap === -13)!;
  const rc = (id: string) => computePile({ ...input, cptId: id, diameterMm: 290, pileToeNap: -13 }, cpts.get(id)!).summary.rcNetD;
  expect(rc('A')).toBeLessThan(rc('B'));
  expect(o.governingCptId).toBe('A');
  expect(o.rcNetD).toBeLessThanOrEqual(rc('A'));
  expect(o.rcNetD).toBeCloseTo(rc('A'), 0);
  expect(o.lengthM).toBeCloseTo(input.pileTopNap + 13, 6);
});
it('laat een niveau weg waar één sondering geen uitkomst geeft', () => {
  const r = foundationAdvice(advice({ cptIds: ['A', 'KORT'] }), [pile], cpts);
  expect(r.options.length).toBeGreaterThan(0);
  expect(r.options.some((o) => o.toeNap === -20)).toBe(false);
  expect(r.notComputed.find((n) => n.cptId === 'KORT')!.count).toBeGreaterThan(0);
});
it('houdt per maat alleen een dieper niveau over als het meer draagt', () => {
  const r = foundationAdvice(advice({ cptIds: ['A', 'B'] }), [pile], cpts);
  for (const size of [250, 290]) {
    const rc = r.options.filter((o) => o.sizeMm === size).map((o) => o.rcNetD);
    expect(rc).toEqual([...rc].sort((a, b) => a - b));
  }
});
it('geeft bij één paalberekening haar eigen sonderingen en de zijde van een rechthoekige paal', () => {
  const r = foundationAdvice({ ...pile, input: { ...input, pileTypeId: 'timber-square', axialStiffnessKn: 1e6, diameterMm: 250, sideBMm: 400 } }, [], cpts);
  expect(r.cptIds).toEqual(['A']);
  expect(r.advice).toEqual({ id: 'paal', name: 'paal', reference: '', version: '', status: '' });
  expect(r.options.find((o) => o.sizeMm === 250)!.sideBMm).toBe(400);
  expect(r.options.find((o) => o.sizeMm === 290)!.sideBMm).toBe(290);
});
it('weigert een advies zonder paalberekening en een andere rekenmodule', () => {
  expect(() => foundationAdvice(advice({ calcIds: [] }), [pile], cpts)).toThrow('geen berekening');
  expect(() => foundationAdvice(calc('h', 'laterally-loaded-pile', {}), [], cpts)).toThrow('Kies een funderingsadvies');
});
