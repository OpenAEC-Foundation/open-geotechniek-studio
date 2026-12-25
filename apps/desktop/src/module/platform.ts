// De ondergrond naar een BIM-platform: als bestanden in een map, of rechtstreeks in een project van dat platform.
import { inApp } from "../openaec-kit/file";
import { NotNow, onCommand } from "../openaec-kit/session";
import { activeIfcxSource } from "../ifcx/exportActive";
import { buildPlatformExport, cptReport, listPlatformProjects, pushPlatformExport, savePlatformExport, type PlatformPlacement } from "../ifcx/platformExport";
import { flush } from "./screen";

const ADDRESS = "http://localhost:5180";

export function offerPlatform() {
  onCommand("model.platformProjects", ({ address }) => listPlatformProjects(String(address ?? ADDRESS)));
  onCommand("model.toPlatform", async ({ project, address, folder, placement, positions, reports }, _by, host) => {
    await flush();
    const open = activeIfcxSource();
    if (!open) throw new Error("Er staat geen project of sondering met metingen open.");
    // Alleen voor deze export, voor sonderingen die zelf geen plaats hebben: het project blijft zoals het is.
    const given = (positions ?? {}) as Record<string, { x: number; y: number }>;
    const source = { ...open, cpts: open.cpts.map((c) => (!c.position && given[c.id] ? { ...c, position: { x_rd: given[c.id].x, y_rd: given[c.id].y, z_nap: c.metadata.ground_level_nap } } : c)) };
    const at = String(address ?? ADDRESS);
    const projects = folder === undefined ? await listPlatformProjects(at) : [];
    const target = projects.find((p) => p.id === project || p.file === project);
    if (folder === undefined && !target) throw new Error(`Project ${String(project)} staat niet op het platform (${projects.map((p) => p.id).join(", ")}).`);
    const result = await buildPlatformExport(source, { placement: (placement ?? null) as PlatformPlacement | null, report: reports === false ? undefined : (cpt) => cptReport(source, cpt) });
    let place = String(folder ?? "");
    if (target) await pushPlatformExport(result, at, target);
    else if (inApp) {
      const start = `${place.replace(/[\\/]+$/, "")}${place.includes("\\") ? "\\" : "/"}`;
      for (const file of result.files) {
        if (file.text !== undefined) await host.writeText(start + file.name, "ifcx", file.text);
        else await host.writeBytes(start + file.name, "pdf", file.bytes!);
      }
    } else {
      // Een browser kent geen paden: daar kiest de persoon de map, of wordt het een download.
      const chosen = await savePlatformExport(result);
      if (!chosen) throw new NotNow();
      place = chosen;
    }
    return { ...(target ? { project: target.label } : { folder: place }), cpts: result.cpts, reports: result.reports, files: result.files.map((file) => file.name), withoutPosition: source.cpts.filter((c) => !c.position).map((c) => c.id) };
  });
}
