// Opslaan van een project. Elke weg (knop, Ctrl+S, Opslaan als, MCP) gaat hierlangs, zodat wat een ander in het bestand
// zette blijft staan. Het samenvoegen doet openaec-file: in de app via de opdracht `document_save`, in de browser als WebAssembly.
import { invoke } from "@tauri-apps/api/core";
import i18next from "i18next";
import { filesElsewhere, saveDocument, type Opened } from "../openaec-kit/file";
import { SEPARATE } from "../ifcx/projectNodes";
import type { BrowserTarget } from "../utils/browserSave";
import { IS_TAURI } from "../utils/platform";
import { hasForeignNodes, type Layout } from "../types/projectFile";
import { projectDocument, projectNameFromFilename, projectText } from "./projectSerialization";
import { markProjectSaved, type ProjectDocument } from "./useCptStore";

const extension = (path: string) => /\.([^.\\/]+)$/.exec(path)?.[1].toLowerCase() ?? "";

/** Het eigen bestand van het project, als het dat heeft. */
export const ownFile = (doc: ProjectDocument): string | undefined => doc.file?.opened?.path;

/** De soorten om uit te kiezen: `.ifcx` vooraan, en het formaat dat het bestand al had. */
export function saveKinds(doc: ProjectDocument): string[] {
  const own = extension(ownFile(doc) ?? "");
  return own && own !== "ifcx" ? ["ifcx", own] : ["ifcx"];
}

/** In welke opbouw het project naar `path` gaat, en van welk bestand het afstamt. */
function plan(doc: ProjectDocument, path: string): { layout: Layout; opened: Opened | null; overwrite: boolean } {
  const file = doc.file, opened = file?.opened ?? null, kind = extension(path);
  const nodes: Layout = { kind: "nodes" };
  if (!file || !opened) return { layout: kind === "ifcx" ? nodes : { kind: "plain" }, opened: null, overwrite: false };
  if (extension(opened.path) === kind) return { layout: file.layout, opened, overwrite: false };
  const embedded = file.layout.kind === "embedded" || file.layout.kind === "header";
  // Van `.ifcx` naar het oude formaat van de app, dat geen plek heeft voor nodes van een ander.
  if (file.layout.kind === "nodes") {
    if (hasForeignNodes(opened.text)) {
      throw new Error(i18next.t("app:store.foreignContent", { defaultValue: "Dit bestand bevat gegevens van andere software. Die passen niet in dit formaat; sla op als .ifcx." }));
    }
    return { layout: { kind: "plain" }, opened: null, overwrite: false };
  }
  // Van een ouder formaat naar `.ifcx`: de nieuwe opbouw, tenzij er iets van een ander in staat dat dan zou verdwijnen.
  if (kind === "ifcx" && !(embedded && hasForeignNodes(opened.text))) return { layout: nodes, opened: null, overwrite: false };
  if (!embedded) return { layout: file.layout, opened: null, overwrite: false };
  // Zelfde inhoud onder een andere extensie. `overwrite`: een bestand dat daar al staat is niet het onze.
  return { layout: file.layout, opened: { ...opened, path: opened.path.replace(/\.[^.\\/]+$/, `.${kind}`) }, overwrite: true };
}

/** Of er iets in staat dat nog niet in het eigen bestand is opgeslagen. */
export function hasChanges(doc: ProjectDocument): boolean {
  const own = ownFile(doc);
  if (!own) return true;
  const { layout, opened } = plan(doc, own);
  return opened?.base !== projectText(doc, layout, doc.file?.paths ?? new Map(), doc.meta);
}

let last: Promise<unknown> = Promise.resolve();

/** Sla het project op in `path`. Met `target` in de browser: de plek die de gebruiker koos. */
export function saveProject(docId: string, path: string, target?: BrowserTarget): Promise<{ path: string; title: string; merged: boolean }> {
  // Twee opslagen na elkaar: anders ziet de tweede de eerste aan voor het werk van een ander.
  const run = last.catch(() => {}).then(() => write(docId, path, target));
  last = run;
  return run;
}

async function write(docId: string, path: string, target?: BrowserTarget) {
  const doc = projectDocument(docId);
  const { layout, opened, overwrite } = plan(doc, path);
  // Een nieuw bestand geeft het project zijn naam; opslaan in hetzelfde bestand laat de titel met rust.
  const own = ownFile(doc), title = own && projectNameFromFilename(own) === projectNameFromFilename(path) ? doc.meta.title : projectNameFromFilename(path);
  const paths = doc.file?.paths ?? new Map();
  const ours = projectText(doc, layout, paths, { ...doc.meta, title });
  let saved: { path: string; opened: Opened; merged: boolean } | null;
  if (IS_TAURI) saved = await invoke("document_save", { path, opened, ours, separate: SEPARATE, overwrite });
  else if (target && opened && opened.base === ours && extension(opened.path) === extension(path)) {
    // Niets gewijzigd: elke byte zoals hij was, ook van een bestand dat geen IFCX is.
    await target.write(new Blob([opened.text], { type: "application/json" }));
    saved = { path, opened: { ...opened, path }, merged: false };
  } else {
    filesElsewhere(() => target && { write: async (_, text) => { await target.write(new Blob([text], { type: "application/json" })); return path; } });
    saved = await saveDocument({ path, opened, ours, separate: SEPARATE, overwrite, by: "person", chosen: true });
  }
  if (!saved) throw new Error(i18next.t("app:store.notSaved", { defaultValue: "Er is niets opgeslagen." }));
  markProjectSaved(docId, title, { layout, paths, opened: saved.opened }, IS_TAURI ? path : undefined, doc.meta.title);
  return { path, title, merged: saved.merged };
}
