// Bestandsnaam voor een IFCX-export (app en headless kern).
/** Bestandsnaam zonder tekens die Windows of macOS weigeren. */
export function ifcxFileName(title: string): string {
  return `${(title || "project").replace(/[\\/:*?"<>|]+/g, "_").trim() || "project"}.ifcx`;
}

