// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
// The files of the app: through the backend (src-tauri/src/openaec_agent.rs), or as a download in the browser version.
// Either way saving changes only what the person changed (crate openaec-file, docs/ifcx.md). The text of a file goes
// through the app as text: a number in JavaScript loses digits. A file that is not text is `data:;base64,…`.
import type { By } from "./session";

/** This is the app, not a browser. A page in a frame of another Tauri app has its internals too, but not its commands. */
export const inApp = "__TAURI_INTERNALS__" in globalThis && globalThis.self === globalThis.top;

/** The file a document came from (openaec_file::Opened): its text, and what the tool made of it right then. */
export interface Opened {
  path: string;
  text: string;
  base: string;
}

const invoke = async <T>(command: string, params: Record<string, unknown>): Promise<T> => (await import("@tauri-apps/api/core")).invoke<T>(command, params);

const BINARY = "data:;base64,";
const toBase64 = (data: Uint8Array) => {
  let out = "";
  for (let i = 0; i < data.length; i += 0x8000) out += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(out);
};
const fromBase64 = (data: string) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
const toBytes = (text: string) => (text.startsWith(BINARY) ? fromBase64(text.slice(BINARY.length)) : new TextEncoder().encode(text));
const toText = (data: Uint8Array) => {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
  } catch {
    return BINARY + toBase64(data);
  }
};

/** What the person picked in the browser, by name. */
const picked = new Map<string, Uint8Array>();
export const downloaded = (name: string) => (picked.has(name) ? toText(picked.get(name)!) : undefined);

/** Where the browser version has its files when that is not the downloads, such as an app that has this one in a frame. */
export interface Elsewhere {
  /** Let the person choose one of these kinds; null when they did not. Without it, or without an answer, the browser asks. */
  open?(kinds: string[]): Promise<{ path: string; text: string } | null> | undefined;
  /** Gives the path it got, or null when the person did not choose one. A path that is new is one that `open` never gave. */
  write(path: string, text: string): Promise<string | null>;
}
let elsewhere: () => Elsewhere | undefined = () => undefined;
export const filesElsewhere = (where: () => Elsewhere | undefined) => void (elsewhere = where);

async function pick(kinds: string[]): Promise<string | null> {
  const asked = elsewhere()?.open?.(kinds);
  if (asked) {
    const file = await asked;
    if (file) picked.set(file.path, toBytes(file.text));
    return file && file.path;
  }
  return new Promise((resolve) => {
    const field = Object.assign(document.createElement("input"), { type: "file", accept: kinds.map((k) => `.${k}`).join() });
    field.onchange = async () => {
      const file = field.files?.[0];
      if (!file) return resolve(null);
      picked.set(file.name, new Uint8Array(await file.arrayBuffer()));
      if (/^\s*\{/.test(toText(picked.get(file.name)!.subarray(0, 64)))) readySaver().catch(() => {});
      resolve(file.name);
    };
    field.oncancel = () => resolve(null);
    field.click();
  });
}

function download(name: string, data: Uint8Array) {
  const url = URL.createObjectURL(new Blob([data as BlobPart]));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Let the person choose a file. `own` is the one the document has. */
export async function chooseFile(what: "open" | "save", kinds: string[], name: string, own?: string | null): Promise<string | null> {
  if (!inApp) return what === "open" ? pick(kinds) : `${name}.${kinds[0]}`;
  const { open, save } = await import("@tauri-apps/plugin-dialog");
  const filters = what === "open" ? [{ name: kinds.map((k) => `.${k}`).join(" "), extensions: kinds }] : kinds.map((k) => ({ name: `.${k}`, extensions: [k] }));
  if (what === "open") return (await open({ multiple: false, directory: false, filters })) as string | null;
  const chosen = await save({ defaultPath: own ? own.replace(/\.[^./\\]+$/, `.${kinds[0]}`) : `${name}.${kinds[0]}`, filters });
  return chosen && (/\.[^./\\]+$/.test(chosen) ? chosen : `${chosen}.${kinds[0]}`);
}

export async function readDocument(path: string, by: By): Promise<string> {
  return invoke<string>("document_read", { path, assistant: by === "assistant" });
}

/** By what is in it: an older format of a tool can be IFCX too, such as `.ifcenergy`. */
function isIfcx(text: string): boolean {
  if (!/^\s*\{/.test(text)) return false;
  try {
    const file = JSON.parse(text);
    return Array.isArray(file.data) && typeof file.header === "object";
  } catch {
    return false;
  }
}

interface Save {
  path: string;
  opened: Opened | null;
  ours: string;
  separate: string[];
  overwrite: boolean;
  by: By;
  /** A person opened or chose the file of the document, so an assistant may save it there too. */
  chosen: boolean;
}

export async function saveDocument({ path, opened, ours, separate, overwrite, by, chosen }: Save): Promise<{ path: string; opened: Opened; merged: boolean } | null> {
  if (inApp) return invoke("document_save", { path, opened, ours, separate, overwrite, chosen, assistant: by === "assistant" });
  // A download is a new file, with everything that was in the opened one.
  const kind = (of: string) => /\.([^.]+)$/.exec(of)?.[1]?.toLowerCase();
  const same = opened && kind(opened.path) === kind(path) && (kind(path) === "ifcx" || isIfcx(ours));
  const text = same ? await merged(opened, ours, separate) : ours;
  const place = elsewhere();
  const to = place ? await place.write(path, text) : path;
  if (!to) return null;
  if (!place) download(path, toBytes(text));
  return { path: to, opened: { path: to, text, base: ours }, merged: false };
}

export async function readBytes(path: string, assistant: boolean): Promise<Uint8Array> {
  const here = picked.get(path);
  return here ?? fromBase64(await invoke<string>("host_read", { path, assistant }));
}

/** `open` are the files of the open documents: only saving writes those, not an export. */
export async function writeBytes(path: string, kind: string, data: Uint8Array, overwrite: boolean, assistant: boolean, open: string[]): Promise<string> {
  if (inApp) return invoke<string>("host_write", { path, kind, data: toBase64(data), overwrite, assistant, open });
  download(path, data);
  return path;
}

type Saver = { memory: WebAssembly.Memory; openaec_file_alloc(size: number): number; openaec_file_merged(at: number, size: number): number };
let saver: Promise<Saver> | undefined;

/** Get it when a file is opened: by the time of saving there may be no network, or a newer version on the server. */
export const readySaver = () =>
  (saver ??= fetch(new URL("./openaec-file.wasm", import.meta.url))
    .then((file) => (file.ok ? file.arrayBuffer() : Promise.reject(new Error(`openaec-file.wasm: ${file.status}`))))
    .then(async (code) => (await WebAssembly.instantiate(code)).instance.exports as unknown as Saver)
    .catch((why) => {
      saver = undefined;
      throw new Error(`Nothing was saved. The part of the app that saves could not be loaded; try again. (${why instanceof Error ? why.message : why})`);
    }));

/** The text a save writes, with everything the tool does not know: for a page that shows the file or copies it.
 * openaec_file::merged, as WebAssembly (openaec-file.wasm next to this file). */
export async function merged({ text, base }: Opened, ours: string, separate: string[]): Promise<string> {
  const { memory, openaec_file_alloc, openaec_file_merged } = await readySaver();
  const asked = new TextEncoder().encode(JSON.stringify({ text, base, ours, separate }));
  const at = openaec_file_alloc(asked.length);
  new Uint8Array(memory.buffer).set(asked, at);
  const answer = openaec_file_merged(at, asked.length);
  const size = new DataView(memory.buffer).getUint32(answer, true);
  const said = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(memory.buffer, answer + 5, size - 1));
  if (new Uint8Array(memory.buffer)[answer + 4]) throw new Error(said);
  return said;
}
