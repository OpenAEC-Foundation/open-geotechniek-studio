// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
// Everything the app does, on the screen (docs/opdrachten.md): a button, a key, a script and an assistant all give a
// command to `execute`. The document is in the module of the tool (src/module/module.ts), which knows no window. This file
// is what is the same in every tool: opening, saving without losing anything, undo and who may do what. Without a window
// the crate openaec-session does the same around the same module.
import { chooseFile, downloaded, inApp, readDocument, saveDocument, type Opened } from "./file";
import { as, hostFor, type Files } from "./host";
import { newId } from "./ids";
import { draftsIn, dropDrafts, giveDrafts, holdDrafts, ofDraft } from "./draft";

export type Params = Record<string, unknown>;
/** A person at the screen may get a window, such as the one to choose a file. An assistant or a script gets an answer. */
export type By = "person" | "assistant";

interface Schema {
  type?: string;
  description?: string;
  format?: string;
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  items?: Schema;
  anyOf?: Schema[];
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean;
}

/** As in openaec_command::Command. */
export interface Command {
  id: string;
  description: string;
  params: { type: "object"; properties?: Record<string, Schema>; required?: string[]; additionalProperties: false };
  /** It works on the screen, so it needs the open app; `onCommand` says what it does. */
  needsApp: boolean;
  /** It changes the document. */
  changes: boolean;
  /** It makes another document, such as an import of a whole project, beside or in the place of the one in front: the session
   * starts an empty document first, and the result is in no file. Without tabs it takes `discard`, as `file.new`. */
  newDocument?: boolean;
  /** A text field or a slider gives it again and again: what a person does within a second is one step to take back. */
  typing?: boolean;
  keywords?: string[];
}

/** The document of the tool and what its commands do to it (openaec_session::Module). */
export interface Module {
  /** Start an empty document. */
  create(): void | Promise<void>;
  /** Take the document out of the text of a file. Throw when it is not understood, and leave the document as it was. */
  open(text: string, kind: string): void | Promise<void>;
  /** The document as the text of a file. The same document always gives the same text: no date of now, no new ids. */
  write(kind: string): string | Promise<string>;
  /** One of the tool's own commands. It succeeds, or it throws. */
  run(id: string, params: Params): unknown;
  /** Attributes whose fields say something each by itself, such as the name and the client of a project: two people may
   * change one of them each. */
  separate?: string[];
}

export interface Options {
  commands: Command[];
  module: Module;
  /** What the app saves, the first one for something new: `["ifcx", "oeco"]`. */
  kinds?: string[];
  /** The name for a document that has no file yet. */
  name?: () => string;
  /** The app has a tab for every document: `file.new` and `file.open` come beside the others, `file.close` closes the one
   * in front, and `document.select` brings another to the front. */
  tabs?: boolean;
  /** Ask the person whether the unsaved changes of the document in front may go. "Save" runs `file.save` and then says yes. */
  mayDrop: () => Promise<boolean>;
  /** The screen keeps something the person did for a moment before it gives the command, such as a drag: give it now, with
   * `await execute(…)`. What is typed in a field goes by itself (draft.ts). It is awaited before every command of an
   * assistant (`id`), before the app goes on with a document of one (`document.continue`) and before the window closes
   * (`file.close`), and once more when a command came in between: give none when nothing waits. When it fails, that does
   * not go on. A command of the person the app does itself. */
  before?: (id: string) => Promise<unknown>;
  /** Tell the person that something went wrong, or what happened. The message is in English; `about` says which one it is
   * when it comes from here, for an app that has more languages. */
  say: (message: string, wrong: boolean, about?: About) => void;
}

/** What the screen shows about the document. A new object after every change. */
export interface State {
  path: string | null;
  unsaved: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** Every open document, in the order of the tabs, and which one is in front; null when the last tab was closed. */
  documents: { id: string; path: string | null; name: string; unsaved: boolean }[];
  front: string | null;
}

/** One open document. Only the one in front is in the module; the others wait here as the text of an `.ifcx`. */
interface Doc {
  /** Also the same after `restore`, so the app can keep something with it, such as which project of a server it is. */
  id: string;
  path: string | null;
  name: string;
  opened: Opened | null;
  /** A person opened or chose its file. */
  chosen: boolean;
  /** It is kept in another place than a file, such as on a server. */
  elsewhere?: boolean;
  /** The document as it is now, and as it was saved. */
  now: string;
  saved: string;
  undo: string[];
  redo: string[];
  last: { of: string; at: number };
  /** When it came to the front. */
  seen: number;
}

/** The command has nothing to do now, such as deleting while nothing is selected. A person hears nothing of it. */
export class NotNow extends Error {}

/** What goes wrong here, in this code, can be said in the language of the app: `about` tells which one it is. */
export type About = "merged" | "clash" | "tab" | "unsaved";
export class Told extends Error {
  constructor(message: string, readonly about: About) {
    super(message);
  }
}

const IFCX = "ifcx";
/** The most text that undo keeps. */
const UNDO = 128 * 1024 * 1024;

let options: Options;
let state: State = { path: null, unsaved: false, canUndo: false, canRedo: false, documents: [], front: null };
let docs: Doc[] = [];
/** The document in the module. It is not in `docs` when the last tab was closed: then it is empty, until something is in it. */
let doc: Doc;
let seen = 0;

const listeners = new Set<() => void>();
/** `host` is the way to files for whoever gave the command. */
type Handler = (params: Params, by: By, host: Files) => unknown;
const handlers = new Map<string, Handler>();

/** Hear about every change of the document or its file; returns the function that stops it. In React:
 * `useSyncExternalStore(subscribe, getState)`. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const getState = () => state;

function tell() {
  if (doc !== told && mover === "assistant") swaps++;
  if (doc !== told && told) dropDrafts();
  told = doc;
  doc.name = options.name?.() ?? "";
  if (!docs.includes(doc) && (doc.path || doc.now !== doc.saved)) docs.push(doc);
  const documents = docs.map(({ id, path, name, now, saved }) => ({ id, path, name, unsaved: now !== saved }));
  state = { path: doc.path, unsaved: doc.now !== doc.saved, canUndo: doc.undo.length > 0, canRedo: doc.redo.length > 0, documents, front: docs.includes(doc) ? doc.id : null };
  for (const listener of listeners) {
    try {
      listener();
    } catch (error) {
      // The document is what it is, also when for example a backup of it fails.
      console.error(error);
    }
  }
}

/** What a command does that needs the window; returns the function that removes it again. */
export function onCommand(id: string, handler: Handler): () => void {
  handlers.set(id, handler);
  return () => void (handlers.get(id) === handler && handlers.delete(id));
}

/** How often another document came to the front without the person asking for it: what they did before that was meant for the
 * one they saw. */
let swaps = 0;
let told: Doc | undefined;
let mover: By = "person";
/** The files that are open. */
export const openFiles = () => (inApp ? docs.flatMap((d) => d.path ?? []) : []);

let turn: Promise<unknown> = Promise.resolve();
/** One at a time and in the order they were asked: a save has to know what the one before it wrote. */
function inTurn<T>(work: () => Promise<T>, by: By = "person"): Promise<T> {
  const done = turn.then(() => {
    mover = by;
    return work();
  });
  turn = done.catch(() => {});
  return done;
}

/** The commands of drafts (draft.ts) that are still at work, with whether the window does it, and how many the document did not
 * take: the person heard that. */
const typed = new Map<Promise<void>, boolean>();
let refused = 0;
function track(command: unknown, inWindow: boolean) {
  const one: Promise<void> = Promise.resolve(command)
    .then(() => {}, () => void refused++)
    .finally(() => typed.delete(one));
  typed.set(one, inWindow);
}

/** The ones that a command of the window waits for: it can come from another one of the window, that waits for it. */
const inDocument = () => [...typed].flatMap(([one, inWindow]) => (inWindow ? [] : one));

/** Give what the person is still typing, and wait for all that they typed. */
async function finishDrafts(these = () => [...typed.keys()]) {
  const more = giveDrafts();
  await Promise.all([...these(), ...more.map((one) => Promise.resolve(one).catch(() => refused++))]);
}

let beforeThis = false;
/** For who takes its turn now: what was typed until now belongs to the document that is still on the screen. */
function draftsFirst() {
  // The command of a draft comes here too.
  const already = beforeThis;
  beforeThis = true;
  try {
    giveDrafts();
  } finally {
    beforeThis = already;
  }
}

/** The text of a file, for who has the turn. The person works on meanwhile, and that is for the document on the screen: it
 * goes in here, before everyone who waits. */
async function reading(path: string, by: By): Promise<string | undefined> {
  holdDrafts(true);
  // When this fails, opening it fails too, and says why.
  const file = downloaded(path) ?? (await readDocument(path, by).catch(() => undefined));
  for (;;) {
    const [waiting, none] = [turn, Promise.resolve()];
    turn = none;
    holdDrafts(false);
    draftsFirst();
    const mine = turn;
    turn = waiting;
    if (mine === none) break;
    holdDrafts(true);
    await mine;
  }
  mover = by;
  return file;
}

let line: Promise<unknown> = Promise.resolve();
/** What an assistant asks starts in the order it was asked, each after all that the person did until then: `work` takes its
 * turn right away. It gets the text of the file at `path`, read before the last look at the screen: that can take a while. */
async function afterPerson<T>(id: string, path: string | null, by: By, work: (file?: string) => Promise<T>): Promise<T> {
  const started = line.then(async () => {
    let file: string | undefined;
    let read: unknown = null;
    for (let seen; seen !== turn; ) {
      await (seen = turn);
      // Once, and again when it was saved here meanwhile. When this fails, opening it in its turn fails too, and says why.
      const there = docs.find((d) => d.path === path)?.opened;
      if (path && read !== there) {
        file = downloaded(path) ?? (await readDocument(path, by).catch(() => undefined));
        read = there;
      }
      await finishDrafts();
      await options.before?.(id);
    }
    // Not the promise itself: the next one waits for the turn of this one, not for a command that runs beside the others.
    return { going: work(file) };
  });
  line = started.catch(() => {});
  return (await started).going;
}

/** Start with an empty document. */
export async function startSession(with_: Options): Promise<void> {
  options = with_;
  draftsIn(() => doc?.id);
  await inTurn(async () => {
    docs = [];
    await options.module.create();
    await shown(null, null, "person");
  });
}

/** What is open, to keep for after a crash. It is plain data: write it wherever the app keeps its own things. */
type Kept = Pick<Doc, "path" | "opened" | "chosen" | "elsewhere" | "now" | "saved">;
export type Snapshot = (Kept & Pick<Doc, "id" | "name"> & { front?: boolean })[];
export const snapshot = (): Snapshot => docs.map((d) => ({ id: d.id, name: d.name, path: d.path, opened: d.opened, chosen: d.chosen, elsewhere: d.elsewhere, now: d.now, saved: d.saved, front: d === doc }));

/** Show what was open again, unsaved work too, instead of what is open now. */
export const restore = (kept: Snapshot) =>
  inTurn(async () => {
    const front = kept.find((one) => one.front) ?? kept.at(-1);
    if (!front) return;
    await orPutBack(() => options.module.open(front.now, IFCX));
    docs = (options.tabs ? kept : [front]).map(({ front: _, ...one }) => again(one));
    doc = docs[options.tabs ? kept.indexOf(front) : 0]!;
    doc.seen = ++seen;
    tell();
  });

const again = (kept: Kept & Partial<Doc>): Doc => ({ id: newId(), name: "", undo: [], redo: [], ...kept, last: { of: "", at: 0 }, seen: ++seen });

/** Go on with the document of an assistant that worked without a window, or with the file that was open when the app closed
 * (openaec_command::route). It comes to the front. What the person has open stays: when that cannot be, this fails. */
export const goOn = (kept: { path: string | null; chosen: boolean } | (Kept & Partial<Doc>)): Promise<unknown> =>
  afterPerson("document.continue", "now" in kept ? null : kept.path, kept.chosen ? "person" : "assistant", (file) => inTurn(async () => {
    const work = "now" in kept ? kept : null;
    const there = kept.path ? docs.find((d) => d.path === kept.path) : undefined;
    if (!work || work.now === work.saved) {
      if (there) return front(there);
      // A new document that is still empty: only of use beside others.
      if (!kept.path && (!work || !options.tabs || untouched())) return;
    } else if (there && there.now !== there.saved) throw new Error("The app has changes of its own in this file.");
    // Saving merges the two, but what the person saved would be gone from the screen.
    else if (there?.opened && work.opened && there.opened.text !== work.opened.text) throw new Error("This file was saved in the app in the meantime.");
    if (!there && !options.tabs && !untouched()) throw new Error("The app has another document open.");
    if (!work) return open(kept.path!, kept.chosen ? "person" : "assistant", file);
    await orPutBack(() => options.module.open(work.now, IFCX));
    const at = there ? docs.indexOf(there) : place();
    doc = docs[at] = again(work);
    tell();
  }, "assistant"));

/** Whether the window may close: the person is asked about every document with unsaved work, with that one in front. */
export async function mayClose(): Promise<boolean> {
  const mayGo = new Map<Doc, string>();
  const was = refused;
  for (;;) {
    try {
      // What an assistant asked already is work too.
      for (let seen, asked; seen !== turn || asked !== line; ) {
        await (asked = line);
        await (seen = turn);
        await finishDrafts();
        await options.before?.("file.close");
        // It would be gone before the person can read why.
        if (refused !== was) return false;
      }
    } catch (error) {
      options.say(String(error instanceof Error ? error.message : error), true);
      return false;
    }
    const left = docs.filter((d) => d.now !== d.saved && mayGo.get(d) !== d.now);
    const next = left.includes(doc) ? doc : left[0];
    if (!next) return true;
    if (next !== doc) await inTurn(async () => docs.includes(next) && front(next), "assistant");
    const { now } = next;
    if (doc !== next) continue;
    if (!(await options.mayDrop())) return false;
    // Another one can have come to the front meanwhile, and then the answer was about that one.
    if (doc === next) mayGo.set(next, now);
  }
}

/** The document in front, for whoever goes on with it when the app closes. */
export const inFront = () => ({ path: doc.path, chosen: doc.chosen, elsewhere: !!doc.elsewhere, unsaved: doc.now !== doc.saved });

/** When something goes wrong halfway, the module gets the document again as it was. */
async function orPutBack<T>(work: () => T | Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    // The module wrote this text itself; what went wrong first says more than what goes wrong now.
    if (doc) await Promise.resolve(options.module.open(doc.now, IFCX)).catch(() => {});
    throw error;
  }
}

/** The module has another document. `place` is where its tab goes; none for no tab. `kept` says that it is saved. */
async function shown(path: string | null, opened: Opened | null, by: By, place: number | null = 0, kept = true) {
  const now = await options.module.write(IFCX);
  doc = { id: newId(), path, name: "", opened, chosen: by === "person", now, saved: kept ? now : "", undo: [], redo: [], last: { of: "", at: 0 }, seen: ++seen };
  if (place !== null) docs[place] = doc;
  tell();
}

/** Where a document that is opened goes: beside the others, or in the place of a new one that nobody touched. */
function place() {
  if (!options.tabs) return 0;
  return untouched() && docs.includes(doc) ? docs.indexOf(doc) : docs.length;
}

const untouched = () => !doc.path && !doc.elsewhere && doc.now === doc.saved && !doc.undo.length && !doc.redo.length;

/** Bring the document of another tab to the front. */
async function front(to: Doc | undefined) {
  if (!to) throw new Error("There is no tab at this place. document.inspect gives them in documents.");
  if (to === doc) return;
  await orPutBack(() => options.module.open(to.now, IFCX));
  doc = to;
  doc.seen = ++seen;
  doc.last.of = "";
  tell();
}

async function close(by: By) {
  const rest = docs.filter((d) => d !== doc);
  if (rest.length) {
    // The one that was in front before this one.
    await front(rest.reduce((a, b) => (a.seen > b.seen ? a : b)));
    docs = rest;
    return tell();
  }
  await options.module.create();
  docs = [];
  await shown(null, null, by, options.tabs ? null : 0);
}

/** Some programs on Windows put a mark before the text, and that is no JSON. */
const plain = (content: string) => content.replace(/^\ufeff/, "");
const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : null);
const kindOf = (path: string) => /\.([^./\\]+)$/.exec(path)?.[1]?.toLowerCase() ?? "";
export const nameOf = (path: string) => (path.split(/[/\\]/).pop() ?? path).replace(/\.[^.]+$/, "");
const kinds = () => options.kinds ?? [IFCX];

/** Show the document in this file. `file` is its text when it did not come from this computer, such as from the browser. */
async function open(path: string, by: By, file?: string) {
  // In a browser a path is only a name, and two files can have the same.
  const there = options.tabs && inApp && docs.find((d) => d.path === path);
  if (there && there.now !== there.saved) return void (await front(there)), { path };
  const content = file ?? (await readDocument(path, by));
  const kind = kindOf(path);
  await orPutBack(async () => {
    await options.module.open(plain(content), kind);
    // Opened already and nothing changed here: read it again, for what someone else did.
    await shown(path, { path, text: content, base: await options.module.write(kind) }, there && there.chosen ? "person" : by, there ? docs.indexOf(there) : place());
  });
  return { path };
}

/** Show a document that is not in a file, such as one of a server. `saved` says that it is kept there, so nothing is unsaved.
 * Gives the id of the document in `getState`. */
export async function openText(text: string, kind: string, saved = false): Promise<string> {
  giveDrafts();
  for (let seen; seen !== turn; ) await (seen = turn);
  draftsFirst();
  return inTurn(async () => {
    await orPutBack(async () => {
      await options.module.open(plain(text), kind);
      await shown(null, null, "person", place(), saved);
    });
    doc.elsewhere = saved;
    tell();
    return doc.id;
  });
}

/** Keep the document in another place than a file, such as on a server: `work` gets its text, and the
 * same document as `.ifcx`, as `snapshot` has it in `now`. What is changed in the meantime is still unsaved. A document that
 * has a file, also when it got one meanwhile, is only saved when that file is. */
export async function saveElsewhere<T>(kind: string, work: (text: string, id: string, now: string) => Promise<T>): Promise<T> {
  const seenAt = swaps;
  giveDrafts();
  for (let seen; seen !== turn; ) await (seen = turn);
  draftsFirst();
  const [of, now, text] = await inTurn(async () => {
    if (swaps !== seenAt) throw new Told("Another document is in front now. Nothing was done.", "tab");
    return [doc, doc.now, await options.module.write(kind)] as const;
  });
  const answer = await work(text, of.id, now);
  if (!of.path) [of.saved, of.elsewhere] = [now, true];
  tell();
  return answer;
}

async function save(path: string, params: Params, by: By) {
  if (!kindOf(path)) path += `.${kinds()[0]}`;
  const ours = await options.module.write(kindOf(path));
  const done = await saveDocument({ path, opened: doc.opened, ours, separate: options.module.separate ?? [], overwrite: params.overwrite === true, by, chosen: doc.chosen }).catch((error: unknown) => {
    const why = String(error instanceof Error ? error.message : error);
    throw why.startsWith("Nothing was saved. Someone else") ? new Told(why, "clash") : new Error(why);
  });
  if (!done) throw new NotNow();
  if (by === "person" || done.path !== doc.path) doc.chosen = by === "person";
  doc.opened = done.opened;
  doc.saved = doc.now;
  doc.last.of = "";
  doc.path = done.path;
  tell();
  if (!done.merged) return { path: done.path };
  const merged = "Someone else changed this file too. That is kept in it; open the file again to see it.";
  if (by === "person") options.say(merged, false, "merged");
  return { path: done.path, merged };
}

async function takeBack(from: string[], to: string[]) {
  const before = from.pop();
  if (before === undefined) throw new NotNow("There is nothing to take back.");
  try {
    await orPutBack(() => options.module.open(before, IFCX));
  } catch (error) {
    from.push(before);
    throw error;
  }
  to.push(doc.now);
  doc.now = before;
  doc.last.of = "";
  dropDrafts();
  tell();
  return null;
}

async function change({ id, typing }: Command, params: Params, by: By) {
  // A command that fails changes nothing, also when the module got halfway.
  const [answer, after] = await orPutBack(async () => [await options.module.run(id, params), await options.module.write(IFCX)] as const);
  if (after === doc.now) return answer;
  const of = typing && by === "person" ? `${id} ${String(params.id ?? "")} ${Object.keys(params).join()}` : "";
  const { undo, last } = doc;
  if (!of || of !== last.of || Date.now() - last.at > 1000 || undo.length === 0) undo.push(doc.now);
  doc.last = { of, at: Date.now() };
  doc.now = after;
  doc.redo = [];
  for (let size = undo.reduce((sum, one) => sum + one.length, 0); size > UNDO && undo.length > 1; ) size -= undo.shift()!.length;
  tell();
  return answer;
}

/** A command that makes another document: nothing of the one in front goes into it, and it is in no file. */
const another = ({ id }: Command, { discard: _, ...params }: Params, by: By) =>
  orPutBack(async () => {
    await options.module.create();
    const answer = (await options.module.run(id, params)) ?? null;
    await shown(null, null, by, place(), false);
    return answer;
  });

/** Why a value is not what the command asks (openaec_command::check). */
function wrong(schema: Schema, value: unknown): string | null {
  if (schema.anyOf) {
    const why = schema.anyOf.map((one) => wrong(one, value));
    if (!why.includes(null)) return why[0] ?? null;
  }
  if (schema.enum && !schema.enum.includes(value)) return `is one of ${JSON.stringify(schema.enum)}`;
  const is = typeof value;
  const right = {
    string: is === "string",
    // The number of an empty or half typed field, NaN, is no number.
    number: Number.isFinite(value),
    integer: Number.isInteger(value),
    boolean: is === "boolean",
    array: Array.isArray(value),
    object: value !== null && is === "object" && !Array.isArray(value),
    null: value === null,
  }[schema.type ?? ""];
  if (right === false) return `is a ${schema.type}`;
  if (is === "number" && (value as number) < (schema.minimum ?? -Infinity)) return `is at least ${schema.minimum}`;
  if (is === "number" && (value as number) > (schema.maximum ?? Infinity)) return `is at most ${schema.maximum}`;
  if (schema.items && Array.isArray(value)) return value.map((one) => wrong(schema.items!, one)).find(Boolean) ?? null;
  return value && is === "object" && !Array.isArray(value) ? members(schema, value as Params, schema.additionalProperties === false) : null;
}

/** Whether an object has the parts it has to have, and no others. */
function members({ properties = {}, required = [] }: Schema, given: Params, closed: boolean, chosen = false): string | null {
  // `null` is an answer only where the schema says so; anywhere else it is the same as not given.
  const none = (name: string) => given[name] === undefined || (given[name] === null && wrong(properties[name] ?? {}, null) !== null);
  const missing = required.find((name) => none(name) && !(chosen && properties[name]?.format));
  if (missing) return `${missing} is required.`;
  for (const [name, value] of Object.entries(given)) {
    if (value === undefined) continue;
    const part = properties[name];
    if (!part && closed) return `${name} is not a parameter.`;
    const why = part && value !== null ? wrong(part, value) : null;
    if (why) return why.endsWith(".") ? `${name}: ${why}` : `${name} ${why}.`;
  }
  return null;
}

/** A button with a wrong parameter says so too, as the backend does for an assistant. A person still chooses the file. */
function check({ id, params: schema }: Command, params: Params, by: By) {
  const why = members(schema, params, true, by === "person");
  if (why) throw new Error(`${id}: ${why}`);
}

/** The document changed while the person was asked something: ask again. */
const AGAIN = Symbol();

/** The one way in for everything the app does. */
export async function execute(id: string, params: Params = {}, by: By = "person"): Promise<unknown> {
  if (by === "assistant") return afterPerson(id, id === "file.open" ? text(params.path) : null, by, (file) => give(id, params, by, file));
  // What is still being typed goes first.
  const typing = ofDraft();
  giveDrafts();
  const done = give(id, params, by);
  if (typing) track(done, handlers.has(id));
  return done;
}

async function give(id: string, params: Params, by: By, file?: string): Promise<unknown> {
  const command = options.commands.find((c) => c.id === id);
  if (!command) throw new Error(`Unknown command ${id}.`);
  check(command, params, by);
  const handler = handlers.get(id);
  if (command.newDocument && handler) throw new Error(`${id} makes another document, so the session has to run it: do not give it to onCommand.`);
  if (command.needsApp && !handler && id !== "document.select") throw new NotNow(`${id} has nothing to do now.`);

  const format = command.params.properties?.path?.format;
  const drops = id === "file.close" || (!options.tabs && (id === "file.new" || id === "file.open" || command.newDocument));
  let given = text(params.path);
  const discard = params.discard === true;
  const opens = id === "file.new" || id === "file.open" || id === "document.select" || !!command.newDocument;
  const [rightAway, typing] = [beforeThis, ofDraft()];
  const seenAt = swaps;
  const moved = () => by === "person" && !opens && (command.changes || !!format || /^(file|edit)\./.test(id)) && swaps !== seenAt;
  for (;;) {
    // The commands before this one come first: the question is about what they leave. An assistant waited for them already.
    for (let seen; !handler && by === "person" && !rightAway && seen !== turn; ) await (seen = turn);
    // A handler works on the document as it is, so with what the person typed.
    while (handler && !typing && inDocument().length) await finishDrafts(inDocument);
    if (!handler && moved()) throw new Told("Another document is in front now. Nothing was done.", "tab");
    // What a person has to choose or answer is outside the turn, so nobody waits for that.
    const asked = doc;
    const before = doc.now;
    let waited = false;
    const needsFile = !handler && (id === "file.open" || id === "file.saveAs" || (id === "file.save" && !doc.path));
    if (!handler && drops && !discard && doc.now !== doc.saved) {
      if (by === "assistant") throw new Told("The document has unsaved changes. Save it first, or pass discard: true.", "unsaved");
      waited = true;
      if (!(await options.mayDrop())) throw new NotNow();
    }
    if (!given && (needsFile || (format && by === "person"))) {
      if (by === "assistant") throw new Error("path is needed: only the person can choose a file on the screen.");
      waited = true;
      const name = asked.path ? nameOf(asked.path) : (options.name?.() ?? "");
      if (id === "file.open") given = await chooseFile("open", kinds(), name);
      else if (needsFile) given = await chooseFile("save", kinds(), name || "document", asked.path);
      else given = await chooseFile(format!.startsWith("open") ? "open" : "save", format!.split(":")[1]!.split(","), name || "document");
      if (!given) throw new NotNow();
    }
    const all = given ? { ...params, path: given, ...(by === "person" && { overwrite: true }) } : params;
    const overwrite = all.overwrite === true;
    const allowed = Object.fromEntries(Object.entries(all).filter(([name, value]) => value !== undefined && (name !== "overwrite" || command.params.properties?.overwrite)));
    if (handler) return (await handler(allowed, by, hostFor(by, overwrite, openFiles))) ?? null;

    if (by === "person") draftsFirst();
    const answer = await inTurn(async () => {
      // While the person chose a file or answered, another document can have come to the front.
      if ((doc !== asked && waited && id !== "file.new" && id !== "file.open" && !command.newDocument) || moved()) throw new Told("Another document is in front now. Nothing was done.", "tab");
      if (drops && !discard && (doc !== asked || doc.now !== before) && doc.now !== doc.saved) return AGAIN;
      switch (id) {
        case "file.new":
          await orPutBack(async () => {
            await options.module.create();
            await shown(null, null, by, options.tabs ? docs.length : 0);
          });
          return null;
        case "file.close":
          await close(by);
          return null;
        case "document.select":
          await front(docs[Number(params.index)]);
          return null;
        case "file.open":
          file ??= await reading(given!, by);
          if (drops && !discard && doc.now !== before && doc.now !== doc.saved) return AGAIN;
          return open(given!, by, file);
        case "file.save":
        case "file.saveAs":
          if (!given && !doc.path) return AGAIN;
          // The file of the document itself is merged; what a person chose in the window may be replaced.
          return save(given ?? doc.path!, given && given !== doc.path ? all : { overwrite: by === "assistant" && overwrite }, by);
        case "edit.undo":
          return takeBack(doc.undo, doc.redo);
        case "edit.redo":
          return takeBack(doc.redo, doc.undo);
      }
      return as(by, overwrite, openFiles, async () => {
        if (command.newDocument) return another(command, allowed, by);
        if (command.changes) return (await change(command, allowed, by)) ?? null;
        const answer = (await options.module.run(id, allowed)) ?? null;
        if (id !== "document.inspect") return answer;
        const documents = options.tabs && { documents: docs.map((d, index) => ({ index, path: d.path, unsaved: d.now !== d.saved, shown: d === doc })) };
        return { ...(answer as object), ...documents, path: state.path, files: openFiles(), unsaved: state.unsaved };
      });
    }, by);
    if (answer !== AGAIN) return answer;
  }
}

/** A command that the person gives, with a button or a key. */
export function runCommand(id: string, params?: Params): void {
  execute(id, params).catch((error) => {
    if (error instanceof NotNow) return;
    options.say(String(error instanceof Error ? error.message : error), true, error instanceof Told ? error.about : undefined);
  });
}
