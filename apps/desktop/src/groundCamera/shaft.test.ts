import { describe, expect, it } from "vitest";
import { EYE, project, shaftPicture, shaftRadius, viewOf } from "./shaft";

const frame = { width: 400, height: 800 };
const layers = [{ code: 2, top: 0, bottom: -3 }, { code: 5, top: -3, bottom: -10 }];

describe("schacht onder de telefoon", () => {
  it("kijkt recht omlaag als het toestel plat ligt en naar de horizon als het rechtop staat", () => {
    expect(viewOf(0, 0).forward.map((v) => Math.round(v) + 0)).toEqual([0, 0, -1]);
    expect(viewOf(90, 0).forward.map((v) => Math.round(v) + 0)).toEqual([0, 1, 0]);
    expect(viewOf(90, 0).up.map((v) => Math.round(v) + 0)).toEqual([0, 0, 1]);
  });

  it("zet de rand recht omlaag als cirkel rond het midden, en de bodem kleiner daarbinnen", () => {
    const picture = shaftPicture(layers, 0, 10, viewOf(0, 0), frame);
    const size = (points: [number, number][]) => Math.max(...points.map(([x, y]) => Math.hypot(x - 200, y - 400)));
    const f = 400 / Math.tan(Math.PI / 6);
    expect(size(picture.rim)).toBeCloseTo((f * shaftRadius(10)) / EYE, 3);
    expect(size(picture.floor)).toBeCloseTo((f * shaftRadius(10)) / (EYE + 10), 3);
    expect(picture.patches).toHaveLength(48 * (6 + 14));
    expect(picture.edges).toHaveLength(1);
    expect(picture.edges[0]).toHaveLength(49);
    // Van diep naar ondiep: het laatste vlak is van de bovenste laag.
    expect(picture.patches[0].code).toBe(5);
    expect(picture.patches[picture.patches.length - 1].code).toBe(2);
  });

  it("laat weg wat achter de camera ligt", () => {
    const view = viewOf(90, 0);
    expect(project(view, frame, 2, -Math.PI / 2, 1)).toBeNull();
    const ahead = project(view, frame, 2, Math.PI / 2, 1)!;
    expect(ahead[0]).toBeCloseTo(200);
    expect(ahead[1]).toBeGreaterThan(400);
    const picture = shaftPicture(layers, 0, 10, view, frame);
    expect(picture.rim).toEqual([]);
    expect(picture.patches.length).toBeGreaterThan(0);
    expect(picture.patches.length).toBeLessThan(48 * 20);
  });

  it("zet de naam van een laag op de wand voor de camera, met de diepte onder maaiveld", () => {
    const picture = shaftPicture(layers, 1.5, 10, viewOf(45, 0), frame);
    expect(picture.labels.map(({ code, from, to }) => [code, from, to])).toEqual([[2, 1.5, 4.5], [5, 4.5, 11.5]]);
    for (const label of picture.labels) expect(label.x).toBeCloseTo(200);
    expect(picture.labels[0].y).toBeLessThan(picture.labels[1].y);
  });

  it("draait mee met een scherm dat op zijn kant staat", () => {
    const view = viewOf(0, 0, 90);
    expect(view.right.map((v) => Math.round(v) + 0)).toEqual([0, -1, 0]);
    expect(view.up.map((v) => Math.round(v) + 0)).toEqual([1, 0, 0]);
  });
});
