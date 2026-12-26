// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
import { useLayoutEffect, useReducer, useRef, type ChangeEvent, type KeyboardEvent } from "react";
import { newDraft, type Draft, type Field } from "./draft";

type Input = HTMLInputElement | HTMLTextAreaElement;

/** For a field that gives its command on Enter or when the person leaves it: `<input {...useDraft({ of, shown, commit })} />`.
 * `of` is what the field is about, such as the id of a wall: with another one in the same field, what was typed goes to the
 * one before. See draft.ts. For one command per change there is `Field`. */
export function useDraft({ of, shown, commit, valid }: Field & { of: unknown }) {
  const [, again] = useReducer((n: number) => n + 1, 0);
  const field = useRef({ of, shown, commit, valid });
  const made = useRef<Draft | null>(null);
  const draft = (made.current ??= newDraft(() => field.current, again));
  useLayoutEffect(() => {
    if (field.current.of !== of) draft.done();
    field.current = { of, shown, commit, valid };
    draft.settle();
  });
  // A field that goes away is not always left first.
  useLayoutEffect(() => () => draft.done(), [draft]);
  return {
    "data-draft": "",
    value: draft.text ?? shown,
    // Also for a control that gives the text itself: `onValueChange={draft.onChange}`.
    onChange: (typed: ChangeEvent<Input> | string) => draft.type(typeof typed === "string" ? typed : typed.target.value),
    onBlur: () => draft.done(),
    onKeyDown: ({ key, currentTarget }: KeyboardEvent<Input>) => {
      if (key === "Escape") draft.drop();
      if (key === "Enter" && currentTarget.tagName === "INPUT") draft.done();
    },
  };
}
