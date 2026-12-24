// De beelden van het 3D-grondmodel in het rapport. Ze komen uit de 3D-weergave en vragen dus een scherm.
import type { ProjectContext } from '../../framework/types';
import { buildSoilModel } from '../../../components/soil3d/soilModel';
import { pileToes, renderSoilModelImage } from '../../../components/soil3d/scene';
import { DEFAULT_SOIL3D, useSoil3DStore } from '../../../components/soil3d/useSoil3DStore';
import type { AdviceSummary } from './analysis';
import type { SoilModelImages } from './report';
import type { AdviceInput } from './types';

let imageCache: { key: string; value: ReturnType<typeof renderImages> } | null = null;

export function soilModelImages(input: AdviceInput, ctx: ProjectContext, s: AdviceSummary): SoilModelImages | null {
  const cpts = s.cpts.map((x) => ctx.cpts.get(x.id)).filter((x): x is NonNullable<typeof x> => !!x);
  if (!cpts.length) return null;
  const view = useSoil3DStore.getState();
  const toes = pileToes((ctx.calculations ?? []).filter((x) => !input.calcIds || input.calcIds.includes(x.id)));
  const key = JSON.stringify([cpts.map((x) => [x.id, x.points.length, x.metadata.ground_level_nap]), input.bearingQcMpa, input.bearingMinThicknessM, view.exaggeration, view.hiddenZones, view.cptDiameter, toes]);
  if (imageCache?.key !== key) imageCache = { key, value: renderImages(cpts, input, toes, view.exaggeration, view.hiddenZones, view.cptDiameter) };
  return imageCache.value;
}

function renderImages(cpts: import('../../../types/cpt').Cpt[], input: AdviceInput, toes: ReturnType<typeof pileToes>, exaggeration: number, hiddenZones: number[], cptDiameter: number | null) {
  const model = buildSoilModel(cpts, { bearingQcMpa: input.bearingQcMpa, bearingMinThicknessM: input.bearingMinThicknessM });
  const base = { ...DEFAULT_SOIL3D, exaggeration, hiddenZones, cptDiameter, opacity: 1 };
  const whole = renderSoilModelImage(model, { ...base, showQc: false, showBearing: false, showPileToes: false }, toes);
  const g = model.grid, half = g.east0 + (g.nx * g.dx) / 2;
  const cut = renderSoilModelImage(model, base, toes, 1600, 1000, { e0: -1e5, e1: half, n0: -1e5, n1: 1e5, z0: -1e4, z1: 1e4 });
  if (!whole || !cut) return null;
  return { whole, cut, exaggeration, cell: model.grid.dx, zones: model.zonesPresent.filter((z) => !hiddenZones.includes(z)) };
}
