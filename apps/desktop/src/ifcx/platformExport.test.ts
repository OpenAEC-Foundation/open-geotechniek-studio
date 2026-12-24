import { describe, expect, it } from "vitest";
import type { Cpt, ProjectMeta } from "../types/cpt";
import { buildPlatformExport, DOCUMENT_ATTRIBUTE, PLACEMENT_ATTRIBUTE, placementTransform, platformBaseName, withSubsurfaceModel } from "./platformExport";

function cpt(id: string, x: number, y: number, ground: number): Cpt {
  const points = [];
  for (let d = 0.1; d <= 12 + 1e-9; d += 0.1) points.push({ depth: Math.round(d * 10) / 10, qc: d > 6 ? 15 : 0.8, rf: 2, fs: 0.02 });
  return { id, metadata: { ground_level_nap: ground, source_file: `${id}.gef`, date: "2026-11-01" } as Cpt["metadata"], position: { x_rd: x, y_rd: y }, points } as Cpt;
}

const meta: ProjectMeta = { title: "Werf", client: "Klant", location: "Dorp", project_number: "2321", author: "Ingenieur", date: "2026-12-09" };
const source = { id: "doc-1", meta, cpts: [cpt("S1", 74500, 412200, 0.1), cpt("S2", 74530, 412200, 0.3), cpt("S3", 74515, 412230, 0.2)], calculations: [] };
const classOf = (e: { attributes?: Record<string, unknown> }) => (e.attributes?.["bsi::ifc::class"] as { code?: string } | undefined)?.code;

/** Een punt door de transformatie: rijen, verplaatsing in de laatste rij. */
function apply(m: number[][], [x, y, z]: number[]): number[] {
  return [0, 1, 2].map((k) => x * m[0][k] + y * m[1][k] + z * m[2][k] + m[3][k]);
}

describe("export naar het BIM-platform", () => {
  it("noemt de bestanden naar het project", () => {
    expect(platformBaseName(source)).toBe("2321 Werf - ondergrond");
    expect(platformBaseName({ ...source, meta: { ...meta, title: "A/B: C", project_number: "" } })).toBe("A_B_ C - ondergrond");
  });

  it("zet een punt in RD en NAP in het assenstelsel van het gebouwmodel", () => {
    // gebouw: oorsprong op RD (100, 200), x-as 90 graden gedraaid (naar het noorden), nulpeil op NAP +0,20
    const placement = { originX: 100, originY: 200, rotationDeg: 90, levelNap: 0.2 };
    const m = placementTransform({ x: 110, y: 230 }, placement);
    // het referentiepunt zelf ligt 10 m oost en 30 m noord van de oorsprong: 30 m langs x, 10 m naar -y
    const at = apply(m, [0, 0, 0]);
    expect(at[0]).toBeCloseTo(30, 6);
    expect(at[1]).toBeCloseTo(-10, 6);
    expect(at[2]).toBeCloseTo(-0.2, 6);
    // 5 m verder naar het noorden op NAP -3: 5 m verder langs x, 3,2 m onder het nulpeil
    const north = apply(m, [0, 5, -3]);
    expect(north[0]).toBeCloseTo(35, 6);
    expect(north[1]).toBeCloseTo(-10, 6);
    expect(north[2]).toBeCloseTo(-3.2, 6);
    // zonder draaiing en met de oorsprong op het referentiepunt verandert alleen de hoogte
    expect(placementTransform({ x: 5, y: 6 }, { originX: 5, originY: 6, rotationDeg: 0, levelNap: 1 })).toEqual([[1, -0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, -1, 1]]);
  });

  it("levert het IFCX-bestand met per sondering een rapport", async () => {
    const asked: string[] = [];
    const result = await buildPlatformExport(source, {
      timestamp: "2026-12-09T10:00:00Z",
      report: async (c) => {
        asked.push(c.id);
        return new Uint8Array([37, 80, 68, 70]);
      },
    });
    expect(result.files[0].name).toBe("2321 Werf - ondergrond.ifcx");
    expect(result.files.slice(1).map((f) => f.name)).toEqual([
      "2321 Werf - ondergrond - sondering S1.pdf",
      "2321 Werf - ondergrond - sondering S2.pdf",
      "2321 Werf - ondergrond - sondering S3.pdf",
    ]);
    expect(asked).toEqual(["S1", "S2", "S3"]);
    expect([result.cpts, result.reports]).toEqual([3, 3]);

    const doc = JSON.parse(result.files[0].text!) as typeof result.ifcx;
    const holes = doc.data.filter((e) => classOf(e) === "IfcBorehole");
    expect(holes).toHaveLength(3);
    for (const hole of holes) {
      const link = hole.attributes![DOCUMENT_ATTRIBUTE] as { label: string; path: string; kind: string };
      expect(link.kind).toBe("cpt-report");
      expect(result.files.some((f) => f.name === link.path)).toBe(true);
      expect(link.label).toBe(`Sondeerrapport ${hole.attributes!["bsi::ifc::prop::Name"]}`);
      // de meetreeks gaat mee, zodat het platform de grafiek ook zelf kan tekenen
      expect((hole.attributes!["openaec::geotechniek::cpt::qc"] as { value: number[] }).value.length).toBeGreaterThan(100);
    }
    expect(doc.schemas[DOCUMENT_ATTRIBUTE]).toBeDefined();
    // het grondmodel zit erin, en zonder plaatsing staat het terrein op zijn eigen plek
    expect(doc.data.some((e) => classOf(e) === "IfcGeotechnicalStratum")).toBe(true);
    const site = doc.data.find((e) => classOf(e) === "IfcSite")!;
    expect(site.attributes!["usd::xformop"]).toBeUndefined();
  });

  it("koppelt het ondergrondmodel één keer aan het project van het platform", () => {
    const project = {
      data: [{
        path: "p",
        attributes: {
          "openaec::project": { version: 1, models: [{ path: "x/gebouw.ifc", visible: true }] },
          "openaec::platform": { number: "2321", models: [{ path: "x/gebouw.ifc", name: "Gebouw" }] },
        },
      }],
    };
    const once = withSubsurfaceModel(project, "x/ondergrond.ifcx", "Ondergrond", 4.01, "2026-12-09");
    const twice = withSubsurfaceModel(once, "x/ondergrond.ifcx", "Ondergrond", 4.2, "2026-12-10");
    const linked = twice.data[0].attributes!["openaec::project"] as { models: { path: string; discipline?: string }[] };
    const described = twice.data[0].attributes!["openaec::platform"] as { number: string; models: { path: string; versions?: { date: string }[] }[] };
    expect(linked.models.map((m) => m.path)).toEqual(["x/gebouw.ifc", "x/ondergrond.ifcx"]);
    expect(linked.models[1].discipline).toBe("IFCX · 4,2 MB");
    expect(described.models.map((m) => m.path)).toEqual(["x/gebouw.ifc", "x/ondergrond.ifcx"]);
    expect(described.models[1].versions![0].date).toBe("2026-12-10");
    expect(described.number).toBe("2321");
    // het oorspronkelijke bestand blijft zoals het was
    expect((project.data[0].attributes["openaec::project"].models as unknown[]).length).toBe(1);
  });

  it("zet het terrein met een plaatsing onder het gebouwmodel", async () => {
    const placement = { originX: 74500, originY: 412200, rotationDeg: 0, levelNap: 0.2 };
    const result = await buildPlatformExport(source, { placement, timestamp: "2026-12-09T10:00:00Z" });
    expect(result.files).toHaveLength(1);
    expect(result.reports).toBe(0);
    const site = result.ifcx.data.find((e) => classOf(e) === "IfcSite")!;
    expect(site.attributes![PLACEMENT_ATTRIBUTE]).toEqual(placement);
    const reference = result.ifcx.data.find((e) => e.attributes?.epsg28992)!.attributes!.epsg28992 as { eastings: number; northings: number };
    const m = (site.attributes!["usd::xformop"] as { transform: number[][] }).transform;
    // sondering S1 staat op de oorsprong van het gebouw; haar maaiveld (NAP +0,10) 0,10 m onder het nulpeil
    const s1 = apply(m, [74500 - reference.eastings, 412200 - reference.northings, 0.1]);
    expect(s1[0]).toBeCloseTo(0, 3);
    expect(s1[1]).toBeCloseTo(0, 3);
    expect(s1[2]).toBeCloseTo(-0.1, 6);
    expect(result.ifcx.data.some((e) => e.attributes?.[DOCUMENT_ATTRIBUTE])).toBe(false);
  });
});
