// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
import { useEffect, useRef, useState, type InputHTMLAttributes, type TextareaHTMLAttributes } from "react";

type Own = "value" | "onChange" | "onBlur";
interface Props<T> extends Omit<InputHTMLAttributes<HTMLInputElement>, Own>, Pick<TextareaHTMLAttributes<HTMLTextAreaElement>, "rows"> {
  value: T;
  /** What the typed text is, such as `Number`. */
  parse: (text: string) => T;
  /** Give the command: `(name) => runCommand("wall.set", { id, name })`. */
  onSend: (value: T) => void;
  multiline?: boolean;
}

/** A field that gives a command for every change. The document has the answer a moment later, so the field shows what was
 * typed itself: otherwise React puts the old text back first, the cursor jumps to the end and `1.` becomes `1`. Give the
 * command `"typing": true` in commands.json, so a word is one step to take back. */
export function Field<T extends string | number>({ value, parse, onSend, multiline, ...rest }: Props<T>) {
  const [typed, setTyped] = useState<string | null>(null);
  const sent = useRef<T[]>([]);
  useEffect(() => {
    const at = sent.current.indexOf(value);
    if (at >= 0) sent.current.splice(0, at + 1);
    // Something else changed it, such as undo or an assistant.
    else setTyped(null);
  }, [value]);
  const own = {
    // Another document comes to the front: the next key is not for that one (draft.ts).
    "data-draft": "",
    value: typed ?? value,
    onChange: ({ target }: { target: { value: string } }) => {
      const next = parse(target.value);
      setTyped(target.value);
      // A half typed number, such as `-`.
      if (typeof next === "number" && !Number.isFinite(next)) return;
      if (next !== (sent.current.at(-1) ?? value)) sent.current.push(next);
      onSend(next);
    },
    onBlur: () => {
      sent.current = [];
      setTyped(null);
    },
  };
  return multiline ? <textarea {...(rest as TextareaHTMLAttributes<HTMLTextAreaElement>)} {...own} /> : <input {...rest} {...own} />;
}
