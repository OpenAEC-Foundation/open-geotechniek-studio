import { Blob as NodeBlob } from "node:buffer";
import { describe, expect, it } from "vitest";
import { styleFromFiles, styleFromInput, type StyleFile } from "./browserStyle";
import { styleToBrand } from "./companyBrand";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
const file = (path: string, content: string | Uint8Array): StyleFile => ({ path, file: new NodeBlob([content as string]) as unknown as Blob });
const YAML = `brand:
  name: Voorbeeldbouw
  tagline: Bouwt verder
colors:
  primary: "#1E5AA8"
logos:
  main: logos/logo.png
  white: ../buiten.png
  dark: weg.png
fonts:
  body: Huis
font_files:
  Huis: fonts/huis.ttf
stationery:
  content:
    source: brief.pdf
contact:
  website: https://voorbeeld.nl/
`;

describe("the company brand from a folder in the browser", () => {
  it("reads brand.yaml and the files it names, and nothing from outside the folder", async () => {
    const style = await styleFromFiles([
      file("brand.yaml", YAML), file("logos/logo.png", PNG), file("fonts/huis.ttf", "ttf"), file("brief.pdf", "%PDF-1.7"), file("buiten.png", PNG), file("notities.txt", "x"),
    ], "huisstijl");
    expect(style.summary).toMatchObject({ origin: "map", brand: "Voorbeeldbouw", skipped: ["../buiten.png", "weg.png"] });
    expect(Object.keys(style.files).sort()).toEqual(["brief.pdf", "fonts/huis.ttf", "logos/logo.png"]);
    expect(style.files["logos/logo.png"]).toBe(`data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`);
    expect(style.files["fonts/huis.ttf"]).toMatch(/^data:font\/ttf;base64,/);
    expect(style.dir).toBe("huisstijl");
  });

  it("gives the report its name, colour, website and font", async () => {
    const style = await styleFromFiles([file("brand.yaml", YAML), file("fonts/huis.ttf", "ttf")], "huisstijl");
    const brand = await styleToBrand(style);
    expect(brand).toMatchObject({ organization: "Voorbeeldbouw", tagline: "Bouwt verder", website: "voorbeeld.nl", accent: [30, 90, 168] });
    expect(brand.fonts?.normal).toMatch(/^data:font\/ttf/);
  });

  it("says so when brand.yaml is missing, unreadable or has no name", async () => {
    await expect(styleFromFiles([file("logo.png", PNG)], "x")).rejects.toThrow(/^brand\.yaml/);
    await expect(styleFromFiles([file("brand.yaml", "brand: [1, 2")], "x")).rejects.toThrow(/^brand\.yaml/);
    await expect(styleFromFiles([file("brand.yaml", "colors:\n  primary: '#fff'\n")], "x")).rejects.toThrow(/^brand\.yaml: brand\.name/);
  });

  it("takes the folder with brand.yaml from what the browser gives", async () => {
    const chosen = (path: string, content: string | Uint8Array) => Object.assign(new NodeBlob([content as string]), { name: path.split("/").pop(), webkitRelativePath: path }) as unknown as File;
    const style = await styleFromInput([
      chosen("bedrijf/huisstijl/brand.yaml", "brand:\n  name: Voorbeeldbouw\nlogos:\n  main: logo.png\n"), chosen("bedrijf/huisstijl/logo.png", PNG), chosen("bedrijf/logo.png", "anders"),
    ]);
    expect(style.dir).toBe("huisstijl");
    expect(style.files["logo.png"]).toBe(`data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`);
  });
});
