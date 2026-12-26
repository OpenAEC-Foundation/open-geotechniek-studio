// De huisstijl van het bedrijf buiten de desktop-app: een map met `brand.yaml` die de gebruiker in de browser kiest.
// De inhoud wordt hetzelfde gelezen als aan de Rust-kant (`commands/huisstijl.rs`) en blijft in deze browser bewaard,
// zodat een rapport hem ook zonder internet krijgt.
import { parse } from "yaml";
import type { CompanyStyle } from "./companyBrand";

const MAX_FILE = 25 * 1024 * 1024;
const KINDS: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", svg: "image/svg+xml", pdf: "application/pdf", ttf: "font/ttf" };

/** Een bestand uit de gekozen map: het pad vanaf de map met `brand.yaml`, met `/` ertussen. */
export interface StyleFile { path: string; file: Blob }

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

async function dataUrl(file: Blob, kind: string) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${kind};base64,${btoa(out)}`;
}

/** Het pad binnen de map, of niets als het erbuiten wijst. */
function inside(path: string) {
  const parts: string[] = [];
  for (const part of path.replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") return undefined;
    parts.push(part);
  }
  return parts.join("/");
}

/** Maakt van de bestanden van een map de huisstijl. De fout begint met `brand.yaml` als die ontbreekt of niet klopt. */
export async function styleFromFiles(files: StyleFile[], folder: string): Promise<CompanyStyle> {
  const yaml = files.find((f) => /^brand\.ya?ml$/i.test(f.path));
  if (!yaml) throw new Error("brand.yaml: niet gevonden in deze map");
  let brand: CompanyStyle["brand"];
  try { brand = record(parse(await yaml.file.text())) as CompanyStyle["brand"]; } catch (e) { throw new Error(`brand.yaml: ${e instanceof Error ? e.message : e}`); }
  const name = text(record(brand.brand).name);
  if (!name) throw new Error("brand.yaml: brand.name ontbreekt");

  const wanted = new Set<string>();
  for (const path of Object.values(record(brand.logos))) if (text(path)) wanted.add(path as string);
  for (const page of ["cover", "content"]) {
    const source = text(record(record(brand.stationery)[page]).source);
    if (source) wanted.add(source);
  }
  for (const role of ["body", "body_bold"]) {
    const font = text(record(brand.font_files)[text(record(brand.fonts)[role]) ?? ""]);
    if (font) wanted.add(font);
  }

  const found: Record<string, string> = {};
  const skipped: string[] = [];
  const byPath = new Map(files.map((f) => [f.path, f.file]));
  for (const path of [...wanted].sort()) {
    const kind = KINDS[path.split(".").pop()?.toLowerCase() ?? ""];
    const file = byPath.get(inside(path) ?? "");
    if (kind && file && file.size <= MAX_FILE) found[path] = await dataUrl(file, kind);
    else skipped.push(path);
  }
  return { dir: folder, summary: { origin: "map", host: "", tradeName: "", brand: name, warnings: [], skipped }, brand, kvk: null, files: found };
}

/** De bestanden van `<input type="file" webkitdirectory>`: het pad begint daar met de naam van de map. */
export function styleFromInput(list: FileList | File[]): Promise<CompanyStyle> {
  const all = Array.from(list).map((file) => ({ file, parts: (file.webkitRelativePath || file.name).split("/") }));
  // De map met brand.yaml die het minst diep ligt, is de huisstijl.
  const yaml = all.filter((f) => /^brand\.ya?ml$/i.test(f.parts[f.parts.length - 1])).sort((a, b) => a.parts.length - b.parts.length)[0];
  const start = yaml ? yaml.parts.slice(0, -1) : [];
  const files = all.filter((f) => start.every((part, i) => f.parts[i] === part)).map((f) => ({ path: f.parts.slice(start.length).join("/"), file: f.file }));
  return styleFromFiles(files, start[start.length - 1] ?? "");
}

const DB = "ogs-huisstijl", STORE = "keuze", KEY = "actief";
function store<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode), request = work(tx.objectStore(STORE));
      tx.oncomplete = () => { open.result.close(); resolve(request.result); };
      tx.onerror = tx.onabort = () => { open.result.close(); reject(tx.error); };
    };
  });
}

/** De huisstijl die in deze browser is gekozen, of null. */
export async function browserStyle(): Promise<CompanyStyle | null> {
  if (typeof indexedDB === "undefined") return null;
  return (await store<CompanyStyle | undefined>("readonly", (s) => s.get(KEY)).catch(() => undefined)) ?? null;
}
export const keepBrowserStyle = (style: CompanyStyle) => store("readwrite", (s) => s.put(style, KEY)).then(() => style);
export const clearBrowserStyle = () => store("readwrite", (s) => s.delete(KEY)).then(() => undefined);
