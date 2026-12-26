// De huisstijl van het bedrijf: uit de OpenAEC SuperCloud (schema `huisstijl/1`) of uit een map met `brand.yaml`.
//
// De Rust-kant (`commands/huisstijl.rs`) haalt hem op en bewaart hem als map; de keuze geldt voor elke OpenAEC-tool op
// deze computer en werkt zonder internet. Hier wordt die map de rapporthuisstijl. In de browser kiest de gebruiker een
// map met `brand.yaml` (`browserStyle.ts`); ophalen uit de SuperCloud kan daar niet. In de werkplek van de SuperCloud
// is er geen keuze en gelden de standaard en de eigen huisstijl.
import { invoke } from "@tauri-apps/api/core";
import { IS_TAURI } from "../utils/platform";
import { IS_PLATFORM } from "../utils/buildMode";
import { browserStyle, clearBrowserStyle, keepBrowserStyle, styleFromInput } from "./browserStyle";
import { logoToImage, pageToImage } from "./brandAssets";
import { reportBrand, type ReportBrand, type Rgb } from "./reportBrand";

type Values = Record<string, string | null | undefined>;
export interface CompanyStyle {
  dir: string;
  summary: { origin: "cloud" | "map"; host: string; tradeName: string; brand: string; updated?: string | null; warnings: string[]; skipped: string[] };
  brand: {
    brand?: Values; colors?: Values; fonts?: Values; font_files?: Values; logos?: Values; contact?: Values;
    /** Paginatype -> achtergrond; `cover` = voorblad, `content` = rapportpagina. */
    stationery?: Record<string, { source?: string | null } | null>;
  };
  kvk?: string | null;
  files: Record<string, string>;
}
export interface TradeName { naam: string; standaard: boolean; actief: boolean; bedrijf?: string | null }
export interface CloudEnvironment { host: string; soort?: string | null }
export interface CloudStatus { ingelogd: boolean; email?: string | null; naam?: string | null; omgevingen: CloudEnvironment[] }

/** Logovarianten voor een lichte achtergrond (kop, voet) en voor het donkere voorblad, in volgorde van voorkeur. */
const LOGO_ON_LIGHT = ["main", "main_hires", "dark", "tagline", "symbol"];
const LOGO_ON_DARK = ["white", "light", "symbol_transparent"];

const filled = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const luminance = ([r, g, b]: Rgb) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

export function hexRgb(hex: string | null | undefined): Rgb | undefined {
  const m = hex?.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : undefined;
}

/** Zet de map om naar de rapporthuisstijl; wat ontbreekt of niet leesbaar is, valt terug op de standaard. */
export async function styleToBrand({ brand: b, files, kvk, summary }: CompanyStyle): Promise<Partial<ReportBrand>> {
  const image = async (path: string | null | undefined, convert: (dataUrl: string) => Promise<string>) => {
    const file = path ? files[path] : undefined;
    return file ? convert(file).catch(() => undefined) : undefined;
  };
  const logo = (variants: string[]) => image(variants.map((v) => b.logos?.[v]).find((p) => p && files[p]), logoToImage);
  const font = (role: string) => files[b.font_files?.[b.fonts?.[role] ?? ""] ?? ""];
  const [logoDataUrl, logoOnDarkDataUrl, coverImage, pageImage] = await Promise.all([
    logo(LOGO_ON_LIGHT), logo(LOGO_ON_DARK), image(b.stationery?.cover?.source, pageToImage), image(b.stationery?.content?.source, pageToImage),
  ]);
  const color = (key: string) => hexRgb(b.colors?.[key]);
  const dark = ["dark", "donker", "text", "text_dark", "secondary"].map(color).find((c) => c && luminance(c) < 0.3);
  const contact = b.contact ?? {};
  const kvkNumber = [kvk, contact.kvk].find(filled);
  return {
    organization: summary.brand || b.brand?.name || "",
    tagline: b.brand?.tagline ?? contact.tagline ?? "",
    website: (contact.website ?? "").replace(/^https?:\/\//, "").replace(/\/$/, ""),
    accent: color("primary") ?? color("accent"),
    secondary: color("secondary"),
    dark,
    contact: [contact.address?.replace(/\s*\|\s*/g, ", "), contact.phone, contact.email, kvkNumber && `KvK ${kvkNumber}`].filter(filled).join(" · "),
    badges: [],
    logoDataUrl, logoOnDarkDataUrl, coverImage, pageImage,
    fonts: font("body") ? { normal: font("body"), bold: font("body_bold") } : undefined,
  };
}

export const cloudStatus = () => (IS_TAURI ? invoke<CloudStatus>("cloud_status") : Promise.resolve<CloudStatus>({ ingelogd: false, omgevingen: [] }));
export const cloudLogin = () => invoke<CloudStatus>("cloud_login");
export const cloudLogout = () => invoke<void>("cloud_logout");
export const listTradeNames = (host: string) => invoke<TradeName[]>("huisstijl_trade_names", { host });

/** De gekozen huisstijl op deze computer, of null. */
export const chosenStyle = () => (IS_TAURI ? invoke<CompanyStyle | null>("huisstijl_status") : IS_PLATFORM ? Promise.resolve(null) : browserStyle());
export const fetchStyle = (host: string, tradeName: string | null, force: boolean) => invoke<CompanyStyle>("huisstijl_fetch", { host, tradeName, force });
export const openStyleFolder = (path: string) => invoke<CompanyStyle>("huisstijl_open_folder", { path });
/** In de browser: de map die de gebruiker koos, gelezen en bewaard. */
export const openStyleFiles = async (files: FileList | File[]) => keepBrowserStyle(await styleFromInput(files));
export const clearStyle = () => (IS_TAURI ? invoke<void>("huisstijl_clear") : clearBrowserStyle());

export async function applyStyle(style: CompanyStyle) {
  const from = style.summary.origin === "cloud" ? `SuperCloud · ${style.summary.host}` : style.dir.replace(/^\\\\\?\\(UNC\\)?/, (_, unc) => (unc ? "\\\\" : ""));
  reportBrand.getState().setBrand(await styleToBrand(style), from);
}

/** De sleutel van de tekst bij een fout van de Rust-kant. */
export function styleError(error: string): string {
  if (error.includes("niet ingelogd")) return "errorSignedOut";
  if (error === "unauthorized") return "errorUnauthorized";
  if (error === "forbidden") return "errorForbidden";
  if (error === "not_found") return "errorNotFound";
  if (error.startsWith("offline") || error.includes("niet bereikbaar")) return "errorOffline";
  if (error.startsWith("brand.yaml")) return "errorFolder";
  return "errorGeneric";
}
