/**
 * Browser-fallback voor `@tauri-apps/plugin-dialog`'s `save()` —
 * gebruikt de File System Access API als die beschikbaar is
 * (Chrome/Edge/Opera), valt anders terug op een verborgen
 * `<a download>` zodat álle moderne browsers iets kunnen opslaan.
 *
 * API:
 *   saveBlobAsFile(blob, suggestedName, mimeAccept?) → Promise<string | null>
 *
 * `mimeAccept` is een object zoals dat aan showSaveFilePicker wordt
 * gegeven: `{ "application/json": [".ifcgeo", ".json"] }`. Wordt
 * genegeerd in de `<a download>`-fallback want browsers laten daar
 * geen filter-keuze toe.
 */

import { IS_PLATFORM } from "./buildMode";
export type MimeAcceptMap = Record<string, string[]>;

/** True als de moderne File System Access API (showSaveFilePicker)
 *  beschikbaar is — dan krijgt de gebruiker een echte save-dialog met
 *  pad-keuze. Anders gaan we via een download-link in de Downloads-map. */
function hasFileSystemAccess(): boolean {
  return (
    typeof window !== "undefined" &&
    "showSaveFilePicker" in window &&
    typeof (window as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker === "function"
  );
}

interface ShowSaveOptions {
  suggestedName?: string;
  types?: Array<{ description?: string; accept: MimeAcceptMap }>;
}
interface FileSystemFileHandle {
  name: string;
  createWritable(): Promise<FileSystemWritableFileStream>;
}
interface FileSystemWritableFileStream {
  write(data: Blob | ArrayBuffer | string): Promise<void>;
  close(): Promise<void>;
}

/** Waar de gebruiker in de browser naartoe opslaat. */
export interface BrowserTarget {
  name: string;
  write(blob: Blob): Promise<void>;
}

/** Laat de gebruiker een bestand kiezen; zonder keuzevenster wordt het een download. Geeft null bij annuleren. */
export async function chooseBrowserTarget(suggestedName: string, mimeAccept?: MimeAcceptMap): Promise<BrowserTarget | null> {
  if (IS_PLATFORM) return { name: suggestedName, write: async (blob) => downloadBlobAsFile(blob, suggestedName) };
  const handle = await pickHandle(suggestedName, mimeAccept);
  if (handle === null) return null;
  if (!handle) return { name: suggestedName, write: async (blob) => downloadBlobAsFile(blob, suggestedName) };
  return {
    name: handle.name || suggestedName,
    write: async (blob) => { const file = await handle.createWritable(); await file.write(blob); await file.close(); },
  };
}

export async function saveBlobAsFile(
  blob: Blob | ((filename: string) => Blob),
  suggestedName: string,
  mimeAccept?: MimeAcceptMap,
): Promise<string | null> {
  const target = await chooseBrowserTarget(suggestedName, mimeAccept);
  if (!target) return null;
  await target.write(typeof blob === "function" ? blob(target.name) : blob);
  return target.name;
}

/** Het gekozen bestand, null bij annuleren, undefined als de browser geen keuzevenster heeft. */
async function pickHandle(suggestedName: string, mimeAccept?: MimeAcceptMap): Promise<FileSystemFileHandle | null | undefined> {
  if (hasFileSystemAccess()) {
    const picker = (
      window as unknown as {
        showSaveFilePicker: (opts: ShowSaveOptions) => Promise<FileSystemFileHandle>;
      }
    ).showSaveFilePicker;
    try {
      return await picker({
        suggestedName,
        types: mimeAccept
          ? [{ description: "Open Geotechniek Studio", accept: mimeAccept }]
          : undefined,
      });
    } catch (err) {
      // AbortError = user cancel, stop silently. Anders: log + fall
      // back op anchor-download zodat we tóch íets opslaan.
      const name = (err as { name?: string } | null)?.name;
      if (name === "AbortError") return null;
      console.warn("showSaveFilePicker failed, fallback to <a download>:", err);
    }
  }
  return undefined;
}

/** Deterministic browser download, also supported by embedded browser hosts. */
export function downloadBlobAsFile(blob: Blob, suggestedName: string): void {
  // Fallback: anchor-download. Werkt overal maar geen save-dialog —
  // bestand belandt direct in de Downloads-map.
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = suggestedName;
  a.style.position = "fixed";
  a.style.left = "-9999px";
  document.body.appendChild(a);
  a.click();
  // Cleanup met kleine vertraging zodat de browser tijd heeft om de
  // download te initiëren voordat we de URL revoken.
  setTimeout(() => {
    URL.revokeObjectURL(url);
    if (a.parentNode) a.parentNode.removeChild(a);
  }, 1000);
}

/** Convenience: serialiseer plain text en sla op. */
export async function saveTextAsFile(
  text: string,
  suggestedName: string,
  mime: string = "text/plain",
): Promise<void> {
  const blob = new Blob([text], { type: mime });
  const extension = "." + (suggestedName.split(".").pop() ?? "txt");
  await saveBlobAsFile(blob, suggestedName, { [mime]: [extension] });
}
