import { expect, it, vi } from "vitest";
import type { Cpt } from "../types/cpt";
import { newProjectDocument, placeCpt, useCptStore } from "./useCptStore";

vi.mock("../utils/platform", () => ({ IS_TAURI: false }));

const cpt = (x: number, qc = 1): Cpt => ({ id: "S1", metadata: { source_file: "S1.gef" }, position: { x_rd: x, y_rd: 450000 }, points: [{ depth: 1, qc }] });

it("houdt een andere sondering met dezelfde naam apart en vernieuwt dezelfde", () => {
  newProjectDocument();
  placeCpt(cpt(100), "S1.gef");
  expect(placeCpt(cpt(200), "S1.gef").id).toBe("S1 (2)");
  placeCpt(cpt(100.2, 5), "S1.gef");
  expect(placeCpt(cpt(200.1, 7), "S1.gef").id).toBe("S1 (2)");
  const doc = useCptStore.getState().documents.find((d) => d.kind === "project");
  expect(doc?.kind === "project" && [...doc.cpts.values()].map((c) => [c.id, c.points[0].qc])).toEqual([["S1", 5], ["S1 (2)", 7]]);
});
