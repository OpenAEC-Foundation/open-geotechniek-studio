import { parseDrawingScale } from "../../../utils/drawingViewport";
import { useDraftInput } from "../../../hooks/usePendingEdit";

/** Dezelfde schaalinvoer op het papier en in de eigenschappen, bijvoorbeeld 850 of 1:850. */
export function useScaleInput(shown: string) {
  return useDraftInput(shown, text => {
    const scale = parseDrawingScale(text.trim().replace(/^schaal\s*/i, ""));
    if (scale !== null) {
      window.dispatchEvent(new CustomEvent("ogs:tekening-set-scale", { detail: { scale } }));
    }
  });
}
