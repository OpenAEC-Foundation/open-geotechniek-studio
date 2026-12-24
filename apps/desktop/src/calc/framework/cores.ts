// De rekenmodules zonder scherm, in dezelfde volgorde als in registry.ts.
import type { CalcCore } from "./types";
import { pileCore } from "../modules/pile-bearing-capacity/core";
import { tensionCore } from "../modules/tension-pile/core";
import { lateralCore } from "../modules/laterally-loaded-pile/core";
import { drivingCore } from "../modules/driving-assessment/core";
import { spreadCore } from "../modules/spread-foundation/core";
import { wallCore } from "../modules/sheet-pile-wall/core";
import { adviceCore } from "../modules/foundation-advice/core";

export const CALC_CORES = [pileCore, tensionCore, lateralCore, drivingCore, spreadCore, wallCore, adviceCore] as unknown as CalcCore[];
export const getCalcCore = (id: string): CalcCore | undefined => CALC_CORES.find((core) => core.id === id);
