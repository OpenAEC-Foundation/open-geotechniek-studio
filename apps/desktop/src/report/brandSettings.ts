// Welke huisstijl de rapporten gebruiken: de standaard OpenAEC-stijl, een eigen huisstijl die de gebruiker in de
// app instelt (naam, kleuren, logo, voorblad- en briefpapier-PDF), of die van het bedrijf: uit de SuperCloud of uit een
// map, gedeeld met de andere OpenAEC-tools op deze computer.
//
// De eigen huisstijl staat in een eigen bestand (huisstijl.json) naast de voorkeuren, omdat logo's en
// achtergronden als afbeelding erin staan en dat bestand dus groter is.
import { load, type Store } from "@tauri-apps/plugin-store";
import { getSetting, setSetting } from "../store";
import { IS_TAURI } from "../utils/platform";
import { IS_PLATFORM } from "../utils/buildMode";
import { reportBrand, type ReportBrand } from "./reportBrand";
import { applyStyle, chosenStyle, cloudStatus, fetchStyle } from "./companyBrand";

export type BrandMode = "standaard" | "eigen" | "bedrijf";
export const BRAND_MODES: BrandMode[] = ["standaard", "eigen", "bedrijf"];
const KEY_MODE = "brand.mode", KEY_OWN = "eigen", BROWSER_KEY = "ogs:huisstijl.eigen";

let store: Store | null = null;
async function brandStore() {
  if (!store) store = await load("huisstijl.json", { autoSave: true, defaults: {} });
  return store;
}

export async function getOwnBrand(): Promise<Partial<ReportBrand>> {
  try {
    if (IS_PLATFORM) return getSetting<Partial<ReportBrand>>("brand.own", {});
    if (IS_TAURI) return (await (await brandStore()).get<Partial<ReportBrand>>(KEY_OWN)) ?? {};
    return JSON.parse(window.localStorage.getItem(BROWSER_KEY) ?? "{}");
  } catch { return {}; }
}

export async function saveOwnBrand(brand: Partial<ReportBrand>) {
  if (IS_PLATFORM) await setSetting("brand.own", brand);
  else if (IS_TAURI) await (await brandStore()).set(KEY_OWN, brand);
  else window.localStorage.setItem(BROWSER_KEY, JSON.stringify(brand));
  if ((await getBrandMode()) === "eigen") reportBrand.getState().setBrand(brand, "Eigen huisstijl");
}

export async function getBrandMode(): Promise<BrandMode> {
  const mode = await getSetting<BrandMode | "supercloud" | null>(KEY_MODE, null);
  if (mode === "supercloud") return "bedrijf";
  if (mode && BRAND_MODES.includes(mode)) return mode;
  // Nog niets gekozen in deze app: volg de huisstijl die in een andere OpenAEC-tool is gekozen.
  return (await chosenStyle().catch(() => null)) ? "bedrijf" : "standaard";
}

/** Zet de bron en past de huisstijl direct toe. */
export async function setBrandMode(mode: BrandMode) {
  await setSetting(KEY_MODE, mode);
  await applyBrandMode(mode);
}

export async function applyBrandMode(mode: BrandMode) {
  const state = reportBrand.getState();
  if (mode === "eigen") state.setBrand(await getOwnBrand(), "Eigen huisstijl");
  else if (mode === "bedrijf") {
    const style = await chosenStyle();
    if (style) await applyStyle(style); else state.reset();
  } else state.reset();
}

/** Bij het starten van de app: eerst wat op schijf staat, daarna stil bijwerken als de gebruiker is ingelogd. */
export async function initBrand() {
  if (IS_PLATFORM) { await applyBrandMode("standaard"); return; }
  try {
    const mode = await getBrandMode();
    await applyBrandMode(mode);
    if (mode !== "bedrijf") return;
    const style = await chosenStyle();
    // Van voor de gedeelde keuze: de omgeving die toen in deze app is gekozen.
    const host = style ? style.summary.origin === "cloud" && style.summary.host : await getSetting<string | null>("cloudBrand.host", null);
    if (!host || !(await cloudStatus()).ingelogd) return;
    const tradeName = style?.summary.tradeName ?? (await getSetting<string | null>("cloudBrand.handelsnaam", null));
    const fresh = await fetchStyle(host, tradeName || null, false);
    if ((await getBrandMode()) === "bedrijf") await applyStyle(fresh);
  } catch (err) {
    reportBrand.setState({ error: err instanceof Error ? err.message : String(err) });
  }
}
