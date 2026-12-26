// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
// The theme, text size and language a person chose in the OpenAEC launcher for every app. The backend reads them
// (src-tauri/src/openaec_update.rs); an app never writes them. A choice made in the app itself goes first.

/** Null is a value this version does not know: the app does what it does by itself. */
export interface LauncherLook {
  theme: "light" | "dark" | "blueprint" | "high-contrast-light" | "high-contrast-dark" | null;
  textSize: "compact" | "standard" | "large" | null;
  /** `auto`, the language of the computer, or a code such as `nl`, also one the app does not have. */
  language: string | null;
}

/** Calls `changed` with the look of the launcher when there is one, and again at every change: null when it is gone.
 * In the browser version it never calls. What it gives back stops it. */
export function watchLook(changed: (look: LauncherLook | null) => void): () => void {
  let last = "null";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const ask = async () => {
    let look: LauncherLook | null;
    try {
      look = await (await import("@tauri-apps/api/core")).invoke<LauncherLook | null>("launcher_look");
    } catch {
      return; // A browser, or a backend without this command.
    }
    if (stopped) return;
    timer = setTimeout(ask, 2000);
    const now = JSON.stringify(look);
    if (now === last) return;
    last = now;
    changed(look);
  };
  void ask();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
