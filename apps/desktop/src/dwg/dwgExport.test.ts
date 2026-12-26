import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exportWith } from "./dwgExport";

const code = await WebAssembly.compile(readFileSync("src/dwg/ogs-dwg.wasm"));
const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const payload = {
  entities: [
    { layer: "SONDERINGEN", type: "point", points: [[155000, 463000]] },
    { layer: "SONDERINGEN", type: "text", points: [[155001, 463001]], text: "S01", height: 0.5 },
    { layer: "LIJNEN", type: "line", points: [[155000, 463000], [155010, 463005]] },
    { layer: "VLAKKEN", type: "polyline", points: [[0, 0], [4, 0], [4, 3]], closed: true },
  ],
  layer_colors: { SONDERINGEN: 1, LIJNEN: 7 },
};

describe("the DWG and DXF export outside the desktop app", () => {
  it("writes a DXF with the layers, the text and the coordinates", async () => {
    const files = await exportWith(code, payload, "dxf");
    expect(files).toHaveLength(1);
    expect(files[0][0]).toBe("");
    const text = new TextDecoder().decode(bytes(files[0][1]));
    for (const part of ["SONDERINGEN", "LIJNEN", "VLAKKEN", "S01", "LWPOLYLINE", "155010", "EOF"]) expect(text).toContain(part);
  });

  it("writes a DWG", async () => {
    const [[, data]] = await exportWith(code, payload, "dwg");
    const file = bytes(data);
    expect(new TextDecoder().decode(file.subarray(0, 4))).toBe("AC10");
    expect(file.length).toBeGreaterThan(1000);
  });

  it("gives an image next to the drawing its own file", async () => {
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    const files = await exportWith(code, { entities: [], images: [{ name: "kaart", ext: "png", data_base64: png, insertion: [0, 0], world_width: 10, world_height: 5, px_w: 1000, px_h: 500 }] }, "dxf");
    expect(files.map(([name]) => name)).toEqual(["", "kaart_afb1.png"]);
    expect(files[1][1]).toBe(png);
  });

  it("says what is wrong with a drawing it cannot read", async () => {
    await expect(exportWith(code, { entities: "nee" }, "dxf")).rejects.toThrow(/entities|sequence/);
  });
});
