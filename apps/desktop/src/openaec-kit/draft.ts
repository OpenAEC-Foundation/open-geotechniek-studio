// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
// What a person types in a field that gives its command only when they are done: on Enter, or when they leave it. Until
// then it is a draft. The session (session.ts) gives it before any other command and before closing, and drops what is only
// half typed when another document comes to the front. So nothing typed gets lost, or lands in another document.
// With React: `useDraft`. Something else: `newDraft`, with the attribute `data-draft` on the field.

export interface Field {
  /** What the document has, as the field shows it. */
  shown: string;
  /** Give one command, at once, with only what changed: the document can be newer than what is on the screen. */
  commit: (text: string) => unknown;
  /** Whether the document takes it; `-` is no number yet, and a length is not below 0. Without it everything is. */
  valid?: (text: string) => boolean;
}

export interface Draft {
  /** What the field shows while the person types. Null: what the document has. */
  readonly text: string | null;
  type(text: string): void;
  /** The person is done: Enter, or they left the field, or it goes away. What is not valid is dropped. */
  done(): void;
  /** Escape. */
  drop(): void;
  /** The field shows what the document has now. Call it after that changed. */
  settle(): void;
}

interface Held extends Draft {
  give(): unknown;
}

const drafts = new Set<Held>();
let front: () => unknown = () => null;

/** For an app without the shared session: how to know which document is in front. */
export const draftsIn = (document: () => unknown) => void (front = document);

let giving = false;
let commits = false;
let held = false;
/** What the person was done with while everything was held. */
const later: (() => unknown)[] = [];
/** Whether the command given right now is that of a draft. */
export const ofDraft = () => commits;
/** Another document is on its way: what is typed waits. Whoever brings it calls `giveDrafts` just before that one shows. */
export const holdDrafts = (now: boolean) => void (held = now);

function send(commit: Field["commit"], text: string): unknown {
  commits = true;
  try {
    return commit(text);
  } finally {
    commits = false;
  }
}

/** `changed` is called when `text` changes. */
export function newDraft(field: () => Field, changed: () => void): Draft {
  let text: string | null = null;
  let waits = false;
  let of: unknown;
  /** What the document had when the last text was given, until it has something else: that text is still on its way. */
  let before: string | null = null;
  const drop = () => {
    drafts.delete(draft);
    waits = false;
    if (text === null) return;
    text = null;
    changed();
  };
  const draft: Held = {
    get text() {
      return text;
    },
    type(typed) {
      [text, waits, of] = [typed, true, front()];
      // The last one typed in is the last to go.
      drafts.delete(draft);
      drafts.add(draft);
      changed();
    },
    // The text stays: the person may go on with it.
    give() {
      if (!waits || text === null) return;
      if (of !== front()) return drop();
      const [{ shown, commit, valid }, typed] = [field(), text];
      if (valid && !valid(typed)) return;
      waits = false;
      if (typed === shown && before !== shown) return drop();
      before = shown;
      // The field can be about something else by then.
      if (held) return void later.push(() => send(commit, typed));
      return send(commit, typed);
    },
    done() {
      draft.give();
      drop();
    },
    drop,
    settle() {
      if (field().shown !== before) before = null;
      if (!waits && text === field().shown) drop();
    },
  };
  return draft;
}

/** Give what is typed and valid, in the order it was typed. The session does this itself. */
export function giveDrafts(): unknown[] {
  // A command of a draft does not give the next ones: their turn comes.
  if (giving || held) return [];
  giving = true;
  try {
    return [...later.splice(0).map((give) => give()), ...[...drafts].map((draft) => draft.give())];
  } finally {
    giving = false;
  }
}

/** The document is another one, or an older one again: what the person was typing was not for that. The session does this
 * itself. */
export function dropDrafts(): void {
  for (const draft of [...drafts]) draft.drop();
  const field = globalThis.document?.activeElement;
  if (field?.matches("[data-draft]")) (field as HTMLElement).blur();
}
