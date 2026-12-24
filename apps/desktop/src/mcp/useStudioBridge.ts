import { useEffect } from "react";
import { IS_TAURI } from "../utils/platform";
import { activeIfcxSource } from "../ifcx/exportActive";
import { buildPlatformExport, cptReport, listPlatformProjects, pushPlatformExport, type PlatformPlacement } from "../ifcx/platformExport";

const BRIDGE = "http://127.0.0.1:3021";

interface BridgeCall { id: string; tool: string; arguments: Record<string, unknown> }

/** De opdrachten die alleen de brug kent, naast die van de desktop-app. */
async function run(call: BridgeCall, changeView: (view: string) => void): Promise<unknown> {
  const args = call.arguments ?? {};
  const address = typeof args.address === "string" ? args.address : "http://localhost:5180";
  if (call.tool === "studio_list_platform_projects") return listPlatformProjects(address);
  if (call.tool === "studio_push_bim_platform") {
    const open = activeIfcxSource();
    if (!open) throw new Error("Er staat geen project of sondering open.");
    // posities voor deze export alleen (RD), voor sonderingen die er zelf geen hebben: het project blijft zoals het is
    const positions = (args.positions ?? {}) as Record<string, { x: number; y: number }>;
    const source = { ...open, cpts: open.cpts.map((c) => (!c.position && positions[c.id] ? { ...c, position: { x_rd: positions[c.id].x, y_rd: positions[c.id].y, z_nap: c.metadata.ground_level_nap } } : c)) };
    const projects = await listPlatformProjects(address);
    const target = projects.find((p) => p.id === args.project || p.file === args.project);
    if (!target) throw new Error(`Project ${String(args.project)} staat niet op het platform (${projects.map((p) => p.id).join(", ")}).`);
    const placement = (args.placement ?? null) as PlatformPlacement | null;
    const result = await buildPlatformExport(source, { placement, report: args.reports === false ? undefined : (cpt) => cptReport(source, cpt) });
    const files = await pushPlatformExport(result, address, target);
    return { project: target.label, title: source.meta.title, open: open.cpts.length, withoutPosition: source.cpts.filter((c) => !c.position).map((c) => c.id), cpts: result.cpts, reports: result.reports, files, model: result.files[0].name };
  }
  const { executeStudioTool } = await import("./studioTools");
  return executeStudioTool(call.tool, args, changeView);
}

// De pagina voert uit wat hier het laatst geladen is: na een wijziging van dit bestand tijdens het
// ontwikkelen blijft de verbinding staan en neemt ze de nieuwe opdrachten over.
const current = globalThis as unknown as { __ogsBridgeRun?: typeof run };
current.__ogsBridgeRun = run;

/**
 * De webversie in ontwikkeling luistert naar de brug op deze computer
 * (scripts/studio-bridge.mjs), zodat een programma haar kan aansturen zoals
 * de MCP-server dat bij de desktop-app doet. Zonder brug gebeurt er niets.
 */
export function useStudioBridge(changeView: (view: string) => void) {
  useEffect(() => {
    if (IS_TAURI || !import.meta.env.DEV || typeof EventSource === "undefined") return;
    const events = new EventSource(`${BRIDGE}/events`);
    events.onmessage = (event) => {
      void (async () => {
        let call: BridgeCall;
        try { call = JSON.parse(event.data) as BridgeCall; } catch { return; }
        let result: unknown = null, error: string | undefined;
        try { result = await (current.__ogsBridgeRun ?? run)(call, changeView); }
        catch (cause) { error = cause instanceof Error ? cause.message : String(cause); }
        await fetch(`${BRIDGE}/result`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: call.id, result, error }) }).catch(() => {});
      })();
    };
    return () => events.close();
  }, [changeView]);
}
