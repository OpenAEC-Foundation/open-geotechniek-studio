// Wat de open app doet bij het starten: de sessie, de opdrachten die het scherm nodig hebben, werk van voor een crash, de
// koppeling voor AI-assistenten en de vraag bij het sluiten.
import i18next from "i18next";
import { useCalculationsStore } from "../calc/framework/store";
import { activeSoilModel } from "../components/soil3d/projectModel";
import { hasRd, loadAquifers, loadGeotop, loadGroundwater } from "../components/soil3d/subsurface/actions";
import { useSoil3DStore } from "../components/soil3d/useSoil3DStore";
import { startAgent } from "../openaec-kit/agent";
import { inApp } from "../openaec-kit/file";
import { execute, mayClose, onCommand, restore, snapshot, subscribe, type About, type Snapshot } from "../openaec-kit/session";
import { openPathByExtension, useCptStore } from "../store/useCptStore";
import { parseBhrgtXml } from "../types/bore";
import { parseBroCptXmlMany } from "../types/broCptParser";
import { bro } from "../utils/platform";
import { broId, getProject, imported } from "./module";
import { offerOptimizing } from "./optimizing";
import { offerPlatform } from "./platform";
import { flush, startScreen } from "./screen";

const t = (key: string, nl: string) => i18next.t(`app:session.${key}`, { defaultValue: nl });

/** Vraag of wat niet bewaard is weg mag. */
async function mayDrop(): Promise<boolean> {
  const question = t("mayDrop", "Er zijn wijzigingen die niet zijn opgeslagen. Wilt u doorgaan zonder ze te bewaren?");
  if (!inApp) return window.confirm(question);
  const { ask } = await import("@tauri-apps/plugin-dialog");
  return ask(question, { title: "Open Geotechniek Studio", kind: "warning", okLabel: t("dropIt", "Niet bewaren"), cancelLabel: t("keepIt", "Annuleren") });
}

const ABOUT: Record<About, () => string> = {
  merged: () => i18next.t("app:backstage.savedMerged", { defaultValue: "Opgeslagen. Iemand anders wijzigde dit bestand ook; die wijzigingen zijn bewaard. Open het bestand opnieuw om ze te zien." }),
  clash: () => t("clash", "Er is niets opgeslagen. Iemand anders wijzigde hetzelfde in dit bestand. Sla op onder een andere naam, of open het bestand opnieuw."),
  tab: () => t("tab", "Er staat nu een ander document vooraan. Er is niets gedaan."),
  unsaved: () => t("unsaved", "Het document heeft wijzigingen die niet zijn opgeslagen."),
};
const say = (message: string, _wrong: boolean, about?: string) => window.alert(about && about in ABOUT ? ABOUT[about as About]() : message);

/** Opdrachten die in de open app iets anders doen dan zonder venster. */
export function offer() {
  offerPlatform();
  offerOptimizing();
  onCommand("calculation.show", async ({ id }) => {
    await flush();
    if (!getProject().calculations.some((one) => one.id === id)) throw new Error(`Berekening ${id} zit niet in dit project.`);
    useCalculationsStore.getState().navigate(String(id), "sheet", null);
    await execute("view.show", { view: "calculations" });
  });
  // Ophalen duurt; de app blijft intussen gewoon werken.
  onCommand("cpt.importBro", async ({ id, replace }, by) => {
    const name = broId(id, "CPT"), cpts = parseBroCptXmlMany(await bro.fetchCptXml(name), `${name}.xml`);
    for (const cpt of cpts) await execute("cpt.add", { cpt, replace }, by);
    return imported(cpts);
  });
  onCommand("bore.importBro", async ({ id, replace }, by) => {
    const name = broId(id, "BHR");
    return execute("bore.add", { bore: parseBhrgtXml(await bro.fetchBoreXml(name), `${name}.xml`), replace }, by);
  });
  onCommand("subsurface.load", async ({ what }) => {
    await flush();
    const model = activeSoilModel(), doc = useCptStore.getState().activeDocId;
    if (!model || !doc || !hasRd(model)) throw new Error(t("noPlace", "Hiervoor zijn sonderingen met een plaats nodig."));
    await { aquifers: loadAquifers, soilModel: loadGeotop, groundwater: loadGroundwater }[what as "aquifers" | "soilModel" | "groundwater"](doc, model);
    await flush();
    const message = useSoil3DStore.getState().message;
    if (message?.error) throw new Error(message.text);
    return message?.text ?? null;
  });
}

/** Werk dat niet is opgeslagen, blijft na een crash bewaard, los van het bestand zelf. */
const KEPT = "documents";
const recoveryStore = async () => (await import("@tauri-apps/plugin-store")).load("recovery.json", { autoSave: false, defaults: {} });

async function keepWork() {
  const store = await recoveryStore();
  const kept = await store.get<Snapshot>(KEPT);
  if (kept?.length) await restore(kept).catch((error) => console.warn("The work of before could not be opened:", error));
  let timer: ReturnType<typeof setTimeout> | undefined, there = !!kept?.length;
  subscribe(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const work = snapshot().filter((one) => one.now !== one.saved);
      if (!work.length && !there) return;
      there = work.length > 0;
      void (there ? store.set(KEPT, work) : store.delete(KEPT)).then(() => store.save()).catch((error) => console.warn("The work was not kept:", error));
    }, 2000);
  });
  return async () => {
    clearTimeout(timer);
    await store.delete(KEPT);
    await store.save();
  };
}

/** Een keer, voor het hoofdvenster. */
export async function startApp(): Promise<void> {
  await startScreen({ mayDrop, say });
  offer();
  if (!inApp) return;
  const forget = await keepWork().catch((error) => { console.warn("The work is not kept:", error); return async () => {}; });
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().onCloseRequested(async (event) => {
    await flush();
    if (!(await mayClose())) event.preventDefault();
    else await forget().catch(() => {});
  });
  await startAgent();
  // De bestanden waarmee de app is gestart, nu het scherm ze kan tonen.
  const { invoke } = await import("@tauri-apps/api/core");
  for (const path of await invoke<string[]>("start_files")) await openPathByExtension(path).catch((error) => say(String(error), true));
}
