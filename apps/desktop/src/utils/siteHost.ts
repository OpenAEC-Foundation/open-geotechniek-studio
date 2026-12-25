/** SuperCloud transport only: the host owns permissions, versions and persistence. */
import i18next from "i18next";
import { decodeSource } from "./sourceEncoding";
import type { BrowserPickedFile } from "./browserFilePicker";
import type { BrowserTarget } from "./browserSave";

export interface DocsRef { id: string; name: string; version: string | number }
export interface DocsDocument extends DocsRef { readOnly: boolean }
export interface SiteHost {
  taal?: string;
  thema?: string;
  initialFileId?: string;
  open(id: string, version?: string | number): Promise<DocsDocument & { bytes: ArrayBuffer | Uint8Array }>;
  save(bytes: Uint8Array, options: { id?: string; name?: string; expectedVersion?: string | number }): Promise<DocsRef>;
  list(): Promise<{ id: string; name: string; modified: string }[]>;
  versions?(id: string): Promise<{ version: string | number; modified: string; author?: string }[]>;
  settings?: {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<unknown>;
    delete(key: string): Promise<unknown>;
  };
}
declare global { interface Window { openaecHost?: SiteHost } }

export function siteHost(): SiteHost | null {
  const host = typeof window !== "undefined" ? window.openaecHost : undefined;
  return host && typeof host.open === "function" && typeof host.save === "function" && typeof host.list === "function" ? host : null;
}
const documents = new Map<string, { host: SiteHost; ref: DocsDocument }>();
const saving = new Set<string>();
export function docsDocument(docId: string): DocsDocument | undefined {
  const binding = documents.get(docId);
  return binding?.host === siteHost() ? binding.ref : undefined;
}
export function bindDocsDocument(docId: string, ref: DocsDocument, host = siteHost()) {
  if (host && ref.id) documents.set(docId, { host, ref: { id: ref.id, name: ref.name, version: ref.version, readOnly: ref.readOnly } });
  else documents.delete(docId);
  window.dispatchEvent(new Event("ogs:docs-changed"));
}

export async function readDocsFile(host: SiteHost, id: string): Promise<BrowserPickedFile> {
  const f = await host.open(id);
  const bytes = f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes);
  return { name: f.name, ...decodeSource(bytes), docs: { id: f.id, name: f.name, version: f.version, readOnly: f.readOnly } };
}

/**
 * Where the project goes in Docs, or null when the user cancels. A normal Save addresses the opened id and version;
 * Save As always creates a copy.
 */
export function docsTarget(docId: string, suggestedName: string, saveAs = false): BrowserTarget | null {
  const host = siteHost();
  if (!host) throw new Error(i18next.t("common:docs.unavailable"));
  const current = docsDocument(docId);
  if (current?.readOnly && !saveAs) throw new Error(i18next.t("common:docs.readOnly"));
  const existing = !saveAs && current && /\.(ifcgeo|ifcgis|ifcx)$/i.test(current.name) ? current : undefined;
  const name = existing?.name ?? window.prompt(i18next.t("common:docs.nameInDocs"), suggestedName);
  if (!name) return null;
  if (!/\.(ifcgeo|ifcgis|ifcx)$/i.test(name)) throw new Error(i18next.t("common:docs.projectExtension"));
  return {
    name,
    write: async (blob) => {
      const ref = await host.save(new Uint8Array(await blob.arrayBuffer()), existing
        ? { id: existing.id, expectedVersion: existing.version }
        : { name });
      // An empty id is a download, not a document in Docs.
      bindDocsDocument(docId, { ...ref, readOnly: false }, host);
    },
  };
}

/** Save one file as it is; a project goes through saveProject, with docsTarget as its place. */
export async function saveDocsDocument(
  docId: string, blob: Blob | ((name: string) => Blob), suggestedName: string, saveAs = false,
): Promise<string | null> {
  if (saving.has(docId)) return null;
  saving.add(docId);
  try {
    const target = docsTarget(docId, suggestedName, saveAs);
    if (!target) return null;
    await target.write(typeof blob === "function" ? blob(target.name) : blob);
    return docsDocument(docId)?.name ?? target.name;
  } finally { saving.delete(docId); }
}

/** File picker in the current Docs folder; source encoding and identity survive import. */
export async function kiesUitDocs(host: SiteHost, accept?: string): Promise<BrowserPickedFile[]> {
  const extensions = (accept ?? "").split(",").map(s => s.trim().toLowerCase()).filter(s => s.startsWith("."));
  const list = (await host.list()).filter(f => !extensions.length || extensions.some(s => f.name.toLowerCase().endsWith(s)));
  if (!list.length) { window.alert(i18next.t("common:docs.noFiles")); return []; }
  const choice = window.prompt(`${i18next.t("common:docs.choose")}\n\n${list.map((f, i) => `${i + 1}. ${f.name}`).join("\n")}`, "1");
  if (!choice || !/^\d+$/.test(choice.trim())) return [];
  const index = Number(choice) - 1;
  if (!Number.isInteger(index) || index < 0 || index >= list.length) return [];
  return [await readDocsFile(host, list[index].id)];
}
