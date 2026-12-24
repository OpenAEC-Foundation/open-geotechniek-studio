// Fundering op staal volgens NEN 9997-1 art. 6.5. De rekenregels, de bronnen en de
// controleberekeningen staan in VERIFICATIE.md; de module is experimenteel tot de
// normtekst zelf is nagelopen.
import type { CalcModule } from "../../framework/types";
import type { SpreadInput, SpreadResult } from "./compute";
import { spreadCore } from "./core";
import { InputPanel, ResultPanel, VisualPanel } from "./panels";

const spreadModuleTyped: CalcModule<SpreadInput, SpreadResult> = {
  ...spreadCore,
  icon: "▭",
  InputPanel, VisualPanel, ResultPanel,
  visualLabel: "Doorsnede",
};

export const spreadFoundationModule = spreadModuleTyped as unknown as CalcModule;
