// De app als een van de programma's in een gedeelde Linux-omgeving; zie src-tauri/src/managed.rs.
import { invoke } from "@tauri-apps/api/core";
import i18next from "i18next";
import { hasChanges, saveProject } from "../store/projectSave";
import { useCptStore } from "../store/useCptStore";
import { IS_TAURI } from "./platform";

export interface ManagedEnvironment { managed: boolean; folder: string | null; language: string | null }
const NONE: ManagedEnvironment = { managed: false, folder: null, language: null };

let environment: Promise<ManagedEnvironment> | undefined;
export const managedEnvironment = () => (environment ??= IS_TAURI ? invoke<ManagedEnvironment>("managed_environment").catch(() => NONE) : Promise.resolve(NONE));
export const workFolder = async () => (await managedEnvironment()).folder;

/** Schrijf elk gewijzigd project naar de herstelmap; het eigen bestand van de gebruiker blijft zoals het is. */
export async function writeRecovery(folder: string, now = new Date()): Promise<string[]> {
  const stamp = now.toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const written: string[] = [];
  for (const [n, doc] of useCptStore.getState().documents.entries()) {
    if (doc.kind !== "project" || !hasChanges(doc)) continue;
    const name = (doc.meta.title || "project").replace(/[^\p{L}\p{N} _.-]+/gu, "_").slice(0, 80);
    try { written.push((await saveProject(doc.id, `${folder}/${name}-${stamp}-${n + 1}.ifcx`)).path); }
    catch (error) { console.error("recovery file", error); }
  }
  return written;
}

/** Neem de taal van de omgeving over en schrijf een herstelbestand als zij de app stopt. */
export async function startManaged(): Promise<void> {
  if (!IS_TAURI) return;
  const { language, folder } = await managedEnvironment();
  if (language && Object.keys(i18next.options.resources ?? {}).includes(language)) await i18next.changeLanguage(language);
  if (!folder) return;
  const { listen } = await import("@tauri-apps/api/event");
  await listen<string>("ogs:closing", (event) => void writeRecovery(event.payload).finally(() => invoke("closing_done")));
}
