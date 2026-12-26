// Opslaan van een project. De sessie bewaart het, met wat een ander in het bestand zette. Hier staat waar het heen gaat, en dat
// een nieuw bestand het project zijn naam geeft.
import i18next from "i18next";
import { filesElsewhere, inApp } from "../openaec-kit/file";
import { execute, getState, NotNow } from "../openaec-kit/session";
import { hasForeignNodes, readJson } from "../types/projectFile";
import { chooseBrowserTarget, type BrowserTarget } from "../utils/browserSave";
import { IS_PLATFORM } from "../utils/buildMode";
import { docsTarget, siteHost } from "../utils/siteHost";
import { openedFile, withDocument } from "../module/screen";
import { useCptStore, type ProjectDocument } from "./useCptStore";

const extension = (path: string) => /\.([^.\\/]+)$/.exec(path)?.[1].toLowerCase() ?? "";
export const projectNameFromFilename = (path: string) => (path.split(/[\\/]/).pop() ?? path).replace(/\.(ifcgeo|ifcgis|ifcx|json)$/i, "").trim() || "project";

/** De soorten om uit te kiezen: `.ifcx` vooraan, dan `.ifcgeo` (dezelfde inhoud), en het formaat dat het bestand al had. */
export function saveKinds(doc: ProjectDocument): string[] {
  const own = extension(doc.path ?? "");
  return own && own !== "ifcx" && own !== "ifcgeo" ? ["ifcx", "ifcgeo", own] : ["ifcx", "ifcgeo"];
}

/** Laat de persoon kiezen waar het project heen gaat. Niets als die annuleert. */
async function choose(doc: ProjectDocument, saveAs: boolean): Promise<{ path: string; target?: BrowserTarget } | null> {
  const own = doc.path, kinds = saveKinds(doc), name = own ? projectNameFromFilename(own) : doc.meta.title || "project";
  if (!inApp) {
    const suggested = `${name}.${saveAs ? kinds[0] : extension(own ?? "") || kinds[0]}`;
    const target = siteHost() || IS_PLATFORM ? docsTarget(doc.id, suggested, saveAs) : await chooseBrowserTarget(suggested, { "application/json": [`.${extension(suggested)}`] });
    return target && { path: target.name, target };
  }
  if (own && !saveAs) return { path: own };
  const { save } = await import("@tauri-apps/plugin-dialog");
  const path = await save({
    defaultPath: own ? own.replace(/\.[^.\\/]+$/, `.${kinds[0]}`) : `${name}.${kinds[0]}`,
    filters: kinds.map((kind) => ({ name: kind === "ifcx" ? "IFCX (.ifcx)" : i18next.t("app:backstage.projectFilter", { defaultValue: "Open Geotechniek Studio bestand" }), extensions: [kind] })),
  });
  return path ? { path: /\.(ifcx|ifcgeo|ifcgis)$/i.test(path) ? path : `${path}.${kinds[0]}` } : null;
}

/** Vraag zo nodig waarheen, en sla het project op. Niet waar als de persoon annuleert. */
export async function saveProject(docId: string, saveAs = false): Promise<boolean> {
  const doc = useCptStore.getState().documents.find((one) => one.id === docId);
  if (doc?.kind !== "project") throw new Error(i18next.t("app:store.noProject", { defaultValue: "Geen project actief." }));
  const chosen = await choose(doc, saveAs);
  return !!chosen && saveProjectTo(docId, chosen.path, chosen.target);
}

/** Sla het project op in `path`. Met `target` in de browser: de plek die de persoon koos. */
export async function saveProjectTo(docId: string, path: string, target?: BrowserTarget): Promise<boolean> {
  return withDocument(docId, async () => {
    const own = getState().path, opened = openedFile(docId), kind = extension(path);
    if (opened && kind !== "ifcx" && extension(opened.path) !== kind && hasForeignNodes(opened.text) && /^\s*\{/.test(opened.text) && Array.isArray((readJson(opened.text) as { data?: unknown }).data)) {
      throw new Error(i18next.t("app:store.foreignContent", { defaultValue: "Dit bestand bevat gegevens van andere software. Die passen niet in dit formaat; sla op als .ifcx." }));
    }
    // Een nieuw bestand geeft het project zijn naam; opslaan in hetzelfde bestand laat de titel met rust.
    const doc = useCptStore.getState().documents.find((one) => one.id === docId) as ProjectDocument;
    const title = projectNameFromFilename(path);
    const rename = !(own && projectNameFromFilename(own) === title) && title !== doc.meta.title;
    if (target) {
      filesElsewhere(() => ({
        write: async (_name, text) => {
          // Niets gewijzigd: elke byte zoals hij was, ook van een bestand dat geen IFCX is.
          const same = opened && opened.base === text && extension(opened.path) === kind;
          await target.write(new Blob([same ? opened.text : text], { type: "application/json" }));
          return path;
        },
      }));
    }
    if (rename) await execute("project.update", { title });
    try {
      if (path === own) await execute("file.save");
      else await execute("file.saveAs", { path });
      return true;
    } catch (error) {
      if (rename) await execute("edit.undo");
      if (error instanceof NotNow) return false;
      throw error;
    } finally {
      if (target) filesElsewhere(() => undefined);
    }
  });
}
