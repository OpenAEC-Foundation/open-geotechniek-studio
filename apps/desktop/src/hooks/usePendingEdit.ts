import { useCallback, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";

// Ook een veld dat verdwijnt zonder blur moet zijn laatste wijziging nog doorgeven.
const pending = new Set<() => void>();

/** Geef de wijzigingen door zonder de focus of de tekst van het veld te veranderen.
 * De tekening geeft haar nieuwe schaal pas vanuit een React-effect aan de store. */
export function commitPendingEdits() {
  if (pending.size) flushSync(() => { for (const apply of [...pending]) apply(); });
}

/** Meld alleen echte invoer aan. Haal de wijziging vóór het doorgeven weg:
 * de sessie kan meteen nog eens vragen of er iets wacht. */
export function usePendingEdit(commit: () => void) {
  const latest = useRef(commit);
  useLayoutEffect(() => { latest.current = commit; });
  const apply = useCallback(function send() {
    if (pending.delete(send)) latest.current();
  }, []);
  useLayoutEffect(() => apply, [apply]);
  return {
    mark: () => { pending.add(apply); },
    cancel: () => { pending.delete(apply); },
    apply,
  };
}

/** Invoer die bij Enter of verlaten van het veld wordt bevestigd. */
export function useDraftInput(shown: string, commit: (text: string) => void) {
  const [draft, setDraft] = useState<string | null>(null);
  const edit = usePendingEdit(() => {
    if (draft !== null && draft !== shown) commit(draft);
  });
  const finish = () => { edit.apply(); setDraft(null); };
  return {
    value: draft ?? shown,
    onChange: (e: ChangeEvent<HTMLInputElement>) => { edit.mark(); setDraft(e.target.value); },
    onBlur: finish,
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") finish();
      if (e.key === "Escape") { edit.cancel(); setDraft(null); }
    },
  };
}
