import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BRAND, mergeBrand, useReportBrand } from "./reportBrand";
import { hexRgb, styleError, styleToBrand, type CompanyStyle } from "./companyBrand";
import { reportDoc } from "./reportDoc";
import { richWidth } from "./reportText";
import { coverPalette } from "../utils/browserReportBrand";

vi.mock("../utils/platform", () => ({ IS_TAURI: false }));

const ttf = (name: string) => `data:font/ttf;base64,${readFileSync(resolve(__dirname, "../../../../openaec/crates/openaec-huisstijl/openaec/fonts", name)).toString("base64")}`;
const png = "data:image/png;base64,iVBORw0KGgo=";
const summary: CompanyStyle["summary"] = { origin: "cloud", host: "voorbeeld.cloud.open-aec.eu", tradeName: "Voorbeeldbouw B.V.", brand: "Voorbeeldbouw", warnings: [], skipped: [] };
const style: CompanyStyle = {
  dir: "C:/huis", summary, kvk: "12345678",
  brand: {
    brand: { name: "Voorbeeldbouw", tagline: "Bouwt voort" },
    colors: { primary: "#1E5AA8", secondary: "#7FB2E5", text: "#1A1A1A" },
    fonts: { heading: "Kop", body: "Inter-Regular", body_bold: "Inter-SemiBold" }, font_files: { "Inter-Regular": "fonts/r.ttf", "Inter-SemiBold": "fonts/b.ttf" },
    logos: { main: "logos/weg.png", main_hires: "logos/main.png", white: "logos/white.png" },
    contact: { name: "Voorbeeldbouw B.V.", address: "Kade 1  |  3311 AA Dordrecht", website: "https://www.voorbeeld.nl/", phone: "078 123 45 67", email: "info@voorbeeld.nl" },
    stationery: { content: { source: "stationery/content.png" } },
  },
  files: { "logos/main.png": png, "logos/white.png": png, "stationery/content.png": png, "fonts/r.ttf": ttf("Inter-Regular.ttf"), "fonts/b.ttf": ttf("Inter-SemiBold.ttf") },
};

afterEach(() => useReportBrand.getState().reset());

describe("huisstijl van het bedrijf", () => {
  it("neemt naam, kleuren, logo's, briefpapier, lettertype en contact over", async () => {
    const b = mergeBrand(await styleToBrand(style));
    expect(b).toMatchObject({
      organization: "Voorbeeldbouw", tagline: "Bouwt voort", website: "www.voorbeeld.nl", accent: [30, 90, 168], secondary: [127, 178, 229], dark: [26, 26, 26],
      contact: "Kade 1, 3311 AA Dordrecht · 078 123 45 67 · info@voorbeeld.nl · KvK 12345678",
      logoDataUrl: png, logoOnDarkDataUrl: png, pageImage: png, coverImage: undefined, badges: [],
    });
    expect(b.fonts?.normal).toBe(style.files["fonts/r.ttf"]);
    expect(coverPalette(b)).toMatchObject({ a: [30, 90, 168], b: [127, 178, 229], dark: [26, 26, 26] });
  });

  it("valt terug op de standaard als velden, bestanden of beheervelden ontbreken", async () => {
    const b = mergeBrand(await styleToBrand({ dir: "x", summary: { ...summary, brand: "Alleen naam" }, brand: {}, files: {}, kvk: null }));
    expect(b).toMatchObject({ organization: "Alleen naam", accent: DEFAULT_BRAND.accent, contact: undefined, logoDataUrl: undefined, fonts: undefined });
    expect(hexRgb("rood")).toBeUndefined();
    expect([styleError("offline: x"), styleError("brand.yaml: x"), styleError("http_500")]).toEqual(["errorOffline", "errorFolder", "errorGeneric"]);
  });
});

describe("lettertype van het rapport", () => {
  const pdf = () => { const doc = reportDoc({ unit: "mm", format: "a4", compress: false }); doc.setFont("helvetica", "bold"); doc.text("Paal Ø320 — 12 m²", 10, 10); return { doc, text: doc.output() }; };

  it("gebruikt de letter van het bedrijf, ook waar een rapport de standaardletter kiest", async () => {
    useReportBrand.getState().setBrand(await styleToBrand(style), "test");
    const { doc, text } = pdf();
    expect([...new Set([...text.matchAll(/\/FontName \/(\S+)/g)].map((m) => m[1]))]).toEqual(["Inter-Regular", "Inter-SemiBold"]);
    expect(text.length).toBeLessThan(400_000);
    expect(richWidth(doc, "m²", { size: 10 })).toBeCloseTo((doc.setFont("helvetica", "normal").setFontSize(10), doc.getTextWidth("m²")), 5);
  });

  it("houdt de standaardletter zonder huisstijl of bij een onbruikbaar lettertype", () => {
    expect(pdf().text).not.toContain("FontFile2");
    useReportBrand.getState().setBrand({ fonts: { normal: "data:font/ttf;base64,AAEAAAc=" } }, "test");
    expect(pdf().text).not.toContain("FontFile2");
  });
});
