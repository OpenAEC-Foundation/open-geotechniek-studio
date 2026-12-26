import { parseDrawingScale } from "../../../utils/drawingViewport";
import { useDraft } from "../../../openaec-kit/useDraft";
import { useCptStore } from "../../../store/useCptStore";
import { setDrawingScale } from "../../../module/screen";

const scaleOf = (text: string) => parseDrawingScale(text.trim().replace(/^schaal\s*/i, ""));

/** Dezelfde schaalinvoer op het papier en in de eigenschappen, bijvoorbeeld 850 of 1:850. */
export function useScaleInput(shown: string) {
  const doc = useCptStore(s => s.activeDocId);
  return useDraft({
    of: doc, shown, valid: text => scaleOf(text) !== null,
    commit: text => setDrawingScale(doc, scaleOf(text)!),
  });
}
