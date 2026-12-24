// De bestandsvensters van Tauri, met de map van de gebruiker als beginpunt. In een gedeelde Linux-omgeving
// staat die in OPENAEC_MAP. Elke import van "@tauri-apps/plugin-dialog" komt hier uit (alias in vite.config.ts).
import * as tauri from "../../node_modules/@tauri-apps/plugin-dialog/dist-js/index.js";
import { workFolder } from "./managed";

export * from "../../node_modules/@tauri-apps/plugin-dialog/dist-js/index.js";

const absolute = (path: string) => /^([\\/]|[a-z]:)/i.test(path);

/** Een los bestand of niets krijgt de map ervoor; een volledig pad blijft. */
export function inFolder(folder: string | null, path?: string): string | undefined {
  if (!folder || (path && absolute(path))) return path;
  const base = folder.replace(/[\\/]+$/, "");
  return path ? `${base}/${path}` : base;
}

export const save: typeof tauri.save = async (options) => tauri.save({ ...options, defaultPath: inFolder(await workFolder(), options?.defaultPath) });
export const open = (async (options?: tauri.OpenDialogOptions) =>
  tauri.open({ ...options, defaultPath: inFolder(await workFolder(), options?.defaultPath) })) as typeof tauri.open;
