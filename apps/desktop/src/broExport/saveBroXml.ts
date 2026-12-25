// Opslaan van de BRO-registratieverzoeken: één bestand per sondering.
import { chooseFile, inApp } from "../openaec-kit/file";
import { give } from "../module/screen";

export interface BroFile { id: string; filename: string }

/**
 * Sla de bestanden op. Eén bestand: een gewoon opslaan-venster. Meer bestanden: in de
 * desktop-app één map kiezen, in de browser elk bestand als download.
 * Geeft het aantal opgeslagen bestanden; 0 als de gebruiker annuleert.
 */
export async function saveBroFiles(files: BroFile[]): Promise<number> {
  let start = "";
  if (files.length === 1) {
    const path = await chooseFile("save", ["xml"], files[0].filename.replace(/\.xml$/i, ""));
    return path && await give("cpt.exportBro", { id: files[0].id, path, overwrite: true }) ? 1 : 0;
  }
  if (inApp && files.length) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const folder = await open({ directory: true, multiple: false, title: "Map voor de BRO-XML-bestanden" });
    if (!folder || Array.isArray(folder)) return 0;
    start = `${folder.replace(/[\\/]+$/, "")}${folder.includes("\\") ? "\\" : "/"}`;
  }
  for (const { id, filename } of files) await give("cpt.exportBro", { id, path: start + filename, overwrite: true });
  return files.length;
}
