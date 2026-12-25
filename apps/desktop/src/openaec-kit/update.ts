// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
// Updating the app. The backend (src-tauri/src/openaec_update.rs) knows who does it: the OpenAEC launcher when it keeps this copy
// up to date, and otherwise the app itself. The screen does not have to know. Nothing here is a command: only a person updates.
import { inApp } from "./file";
import { mayClose } from "./session";

export interface Newer {
  latest: string;
  current: string;
}

const invoke = async <T>(command: string): Promise<T> => (await import("@tauri-apps/api/core")).invoke<T>(command);

/** The newer version, or null when there is none. An error means that nobody knows: leave it at the start of the app, and show
 * it when the person asked. */
export const lookForUpdate = async (): Promise<Newer | null> => (inApp ? invoke<Newer | null>("update_check") : null);

/** For the button "Bijwerken", never by itself. It downloads, asks about work that is not saved, closes the app and opens it as
 * the new version. False when the person wants to go on first. */
export async function startUpdate(): Promise<boolean> {
  await invoke("update_prepare");
  if (!(await mayClose())) return false;
  await invoke("update_now");
  return true;
}
