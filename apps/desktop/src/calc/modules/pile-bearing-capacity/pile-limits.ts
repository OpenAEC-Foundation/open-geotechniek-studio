// Leverbare en uitvoerbare paallengte per paaltype. Dit zijn richtwaarden uit
// openbare handboeken en opgaven van leveranciers, geen normregels: een
// leverancier kan voor een project meer of minder toestaan. Daarom is de
// grens per berekening te overschrijven (`maxLengthM`). Bronnen en keuzes
// staan in PAALLENGTES.md.
import type { PileInput } from "./types";

export interface PileLimit {
  /** Grens als veelvoud van de schachtmaat D (zijde of diameter). */
  maxSlenderness?: number;
  /** Vanaf dit veelvoud van D: overleg met de leverancier. */
  attentionSlenderness?: number;
  /** Grens in meters. */
  maxLengthM?: number;
  /** Vanaf deze lengte: overleg met de leverancier. */
  attentionLengthM?: number;
  /** Hoogste rekenwaarde van de drukkracht volgens de bron [kN]. */
  maxLoadKn?: number;
}

const PREFAB: PileLimit = { attentionSlenderness: 70, maxSlenderness: 80 };
const VIBRO: PileLimit = { attentionLengthM: 30, maxLengthM: 45 };

export const PILE_LIMITS: Record<string, PileLimit> = {
  "concrete-prefab-prestressed-driven": PREFAB,
  "concrete-prefab-round": PREFAB,
  "concrete-hsp": { maxLengthM: 17, maxLoadKn: 250 },
  "concrete-driven-casing-hammered": VIBRO,
  "concrete-driven-casing-vibrated": VIBRO,
  "concrete-screw-displacement": { attentionLengthM: 30, maxLengthM: 42 },
  "concrete-screw-soil-displacing": { attentionLengthM: 26, maxLengthM: 30 },
  "concrete-auger": { maxLengthM: 35 },
  "concrete-auger-cased": { maxLengthM: 26 },
};

export interface LengthCheck {
  lengthM: number;
  /** Lengte gedeeld door de schachtmaat. */
  slenderness: number;
  /** Geldende grens [m]; ontbreekt als er voor dit paaltype geen richtwaarde is. */
  maxM?: number;
  attentionM?: number;
  /** De grens is door de gebruiker opgegeven. */
  own: boolean;
  /** Veelvoud van D waar de grens uit volgt, als die daaruit volgt. */
  maxSlenderness?: number;
  status: "none" | "ok" | "attention" | "tooLong";
}

type LimitInput = Pick<PileInput, "pileTypeId" | "diameterMm" | "pileTopNap" | "pileToeNap" | "maxLengthM">;
const EPS = 1e-6;

export function checkPileLength(input: LimitInput): LengthCheck {
  const lengthM = input.pileTopNap - input.pileToeNap, d = input.diameterMm / 1000;
  const limit = PILE_LIMITS[input.pileTypeId];
  const own = input.maxLengthM !== undefined && Number.isFinite(input.maxLengthM) && input.maxLengthM > 0;
  const maxM = own ? input.maxLengthM : limit?.maxLengthM ?? (limit?.maxSlenderness !== undefined ? limit.maxSlenderness * d : undefined);
  // Een eigen grens vervangt ook de overleggrens: het overleg is dan geweest.
  const attentionM = own ? undefined : limit?.attentionLengthM ?? (limit?.attentionSlenderness !== undefined ? limit.attentionSlenderness * d : undefined);
  const status = maxM === undefined ? "none" : lengthM > maxM + EPS ? "tooLong" : attentionM !== undefined && lengthM > attentionM + EPS ? "attention" : "ok";
  return { lengthM, slenderness: lengthM / d, maxM, attentionM, own, maxSlenderness: own ? undefined : limit?.maxSlenderness, status };
}

/** Hoogste rekenwaarde van de drukkracht voor dit paaltype, of undefined. */
export const maxPileLoad = (pileTypeId: string): number | undefined => PILE_LIMITS[pileTypeId]?.maxLoadKn;
