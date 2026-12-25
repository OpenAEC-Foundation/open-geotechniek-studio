import { useEffect } from "react";
import { IS_TAURI } from "../utils/platform";
import { execute } from "../openaec-kit/session";

const BRIDGE = "http://127.0.0.1:3021";

interface BridgeCall { id: string; tool: string; arguments: Record<string, unknown> }

/** De opdrachten staan in src/module/commands.json; de brug zelf hoeft er geen te kennen. */
const run = (call: BridgeCall): Promise<unknown> => execute(call.tool, call.arguments ?? {}, "assistant");

// De pagina voert uit wat hier het laatst geladen is: na een wijziging van dit bestand tijdens het
// ontwikkelen blijft de verbinding staan en neemt ze de nieuwe opdrachten over.
const current = globalThis as unknown as { __ogsBridgeRun?: typeof run };
current.__ogsBridgeRun = run;

/**
 * De webversie in ontwikkeling luistert naar de brug op deze computer
 * (scripts/studio-bridge.mjs), zodat een programma haar kan aansturen zoals
 * geo-cli dat bij de desktop-app doet. Zonder brug gebeurt er niets.
 */
export function useStudioBridge() {
  useEffect(() => {
    if (IS_TAURI || !import.meta.env.DEV || typeof EventSource === "undefined") return;
    const events = new EventSource(`${BRIDGE}/events`);
    events.onmessage = (event) => {
      void (async () => {
        let call: BridgeCall;
        try { call = JSON.parse(event.data) as BridgeCall; } catch { return; }
        let result: unknown = null, error: string | undefined;
        try { result = await (current.__ogsBridgeRun ?? run)(call); }
        catch (cause) { error = cause instanceof Error ? cause.message : String(cause); }
        await fetch(`${BRIDGE}/result`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: call.id, result, error }) }).catch(() => {});
      })();
    };
    return () => events.close();
  }, []);
}
