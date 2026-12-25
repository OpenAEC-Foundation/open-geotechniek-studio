import { describe, expect, it } from "vitest";
import { rdToWgs84 } from "../utils/coordinates";
import { parseGeotopAscii } from "../components/soil3d/subsurface/geotop";
import { crossesCell, groundColumn, toDepth, wgs84ToRd } from "./column";

const at = { xmin: 126_210, xmax: 126_210, ymin: 426_590, ymax: 426_590 };
const text = "lithok.z, -1, -0.5, 0, 0.5, 1\nlithok.lithok[lithok.x=126200][lithok.y=426600], 5, 2, 2, 1, -127\n";

describe("grondkolom onder de telefoon", () => {
  it("rekent de positie terug naar RD, gelijk aan de kaart", () => {
    for (const [x, y] of [[126_210, 426_590], [93_000, 437_000], [250_000, 580_000], [30_000, 370_000]]) {
      const p = rdToWgs84(x, y), rd = wgs84ToRd(p.lat, p.lon)!;
      expect(Math.hypot(rd.x - x, rd.y - y)).toBeLessThan(0.1);
    }
    expect(wgs84ToRd(48.85, 2.35)).toBeNull();
  });
  it("voegt voxels samen tot lagen vanaf maaiveld", () => {
    const column = groundColumn(parseGeotopAscii(text, at, -1, 1), 126_210, 426_590)!;
    expect(column.surface).toBe(0.75);
    expect(column.layers).toEqual([{ code: 1, top: 0.75, bottom: 0.25 }, { code: 2, top: 0.25, bottom: -0.75 }, { code: 5, top: -0.75, bottom: -1.25 }]);
    expect(toDepth(column, 1)).toEqual([{ code: 1, top: 0.75, bottom: 0.25 }, { code: 2, top: 0.25, bottom: -0.25 }]);
  });
  it("zegt wanneer de meetfout over de rand van de modelcel gaat", () => {
    const column = { x: 126_210, y: 426_590, surface: 0, layers: [], cell: 100, dz: 0.5 };
    expect(crossesCell(column, 12)).toBe(false);
    expect(crossesCell(column, 60)).toBe(true);
    expect(crossesCell({ ...column, x: 126_248 }, 12)).toBe(true);
  });
});
