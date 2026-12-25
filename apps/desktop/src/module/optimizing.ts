// De zoektocht naar de lichtste paal in de open app: naast de andere opdrachten, met voortgang op het scherm, en te stoppen.
import i18next from "i18next";
import { create } from "zustand";
import type { LateralInput } from "../calc/modules/laterally-loaded-pile/compute";
import { optimizerSummary, settingsFor, withoutOutcomes, withOptimized, type OptimizerProgress, type OptimizerResult, type OptimizerSettings } from "../calc/modules/laterally-loaded-pile/optimizer";
import { startOptimizer, type OptimizerRun } from "../calc/modules/laterally-loaded-pile/optimizer-client";
import { execute, getState, NotNow, onCommand, subscribe } from "../openaec-kit/session";
import { same } from "./drawing";
import { getProject } from "./module";
import { flush } from "./screen";

interface Optimizing { busy: boolean; mode: OptimizerRun["mode"] | null; progress: OptimizerProgress | null; result: OptimizerResult | null }
const idle: Optimizing = { busy: false, mode: null, progress: null, result: null };
export const useOptimizing = create<Optimizing>(() => idle);

let run: OptimizerRun | null = null;

export function offerOptimizing(forceMainThread = false) {
  onCommand("calculation.optimize", async ({ id, settings }, by) => {
    if (run) throw new Error(i18next.t("calcLateral:optimizer.busy", { defaultValue: "Er loopt al een zoektocht. Stop die eerst." }));
    await flush();
    const tab = getState().front;
    const find = () => (getState().front === tab ? getProject().calculations.find((one) => one.id === id) : undefined);
    const instance = find();
    if (instance?.moduleId !== "laterally-loaded-pile") throw new Error("Dit kan alleen met een berekening van een horizontaal belaste paal.");
    const input = instance.input as LateralInput, chosen = settingsFor(input, settings as Partial<OptimizerSettings> | undefined);
    useOptimizing.setState({ ...idle, busy: true });
    const mine = startOptimizer(withoutOutcomes(input), chosen, (progress) => useOptimizing.setState({ progress }), i18next.language, forceMainThread);
    run = mine;
    useOptimizing.setState({ mode: mine.mode });
    let other = false;
    // Wie intussen aan deze berekening werkt, gaat voor.
    const end = subscribe(() => {
      const now = find();
      if (now && (now === instance || same(now.input, input))) return;
      other = true;
      mine.stop();
    });
    try {
      const result = await mine.result;
      end();
      if (other) throw new Error(i18next.t("calcLateral:optimizer.changed", { defaultValue: "De berekening is intussen gewijzigd. De zoektocht is gestopt." }));
      await execute("calculation.update", { id, input: withOptimized(input, chosen, result), complete: true }, by);
      useOptimizing.setState({ result });
      return optimizerSummary(result);
    } finally {
      end();
      run = null;
      useOptimizing.setState({ busy: false });
    }
  });
  onCommand("calculation.stopOptimizing", () => {
    if (!run) throw new NotNow("Nothing is being optimized.");
    run.stop();
  });
}
