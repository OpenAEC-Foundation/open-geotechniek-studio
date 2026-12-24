// Export van de draagvermogentabel voor Pile Plan Studio: twee CSV-bestanden volgens het standaard-tabelcontract
// (UTF-8, komma als scheiding, punt als decimaalteken):
//   sonderingen.csv       ID,X,Y,CPT Source ID                 — RD (EPSG:28992) in millimeters
//   funderingsadvies.csv  CPT ID,Tip,Size,FRD,CPT Source ID    — paalpunt in m NAP (hele mm), maat in mm, Rc;net;d in kN
//   met een trekberekening: CPT ID,Tip,Size,FRD,Rt;d,CPT Source ID
// Pile Plan Studio koppelt op CPT Source ID. De numerieke ID blijft voor versies die die kolom nog niet kennen.
// Een ontbrekende weerstand krijgt een lege cel, zodat die nooit met een berekende nul verward wordt.
import type { Cpt } from "../../../types/cpt";
import type { CapacityMatrix } from "./capacity-table";
import { adviceRows, type TensionSource } from "./pile-advice";

export interface PilePlanMissing { cptId: string; sizeMm: number; toeNap: number; reason: string }
export interface PilePlanExport {
  cptsCsv: string;
  adviceCsv: string;
  /** Sonderingsnaam en de numerieke ID in beide bestanden. */
  ids: { cptId: string; id: number }[];
  /** Sonderingen zonder bruikbare RD-positie; ze staan in geen van beide bestanden. */
  noPosition: string[];
  /** Combinaties zonder berekende drukweerstand (lege FRD-cel). */
  missing: PilePlanMissing[];
  /** Aantal rijen met een berekende drukweerstand. */
  rows: number;
  /** Aantal rijen met een berekende trekweerstand; null zonder trekberekening. */
  tensionRows: number | null;
}

/**
 * Numerieke ID per sondering: de cijfers aan het eind van de naam (DKM101 → 101) als die voor alle sonderingen
 * uniek en groter dan nul zijn, anders 1, 2, 3, … in de volgorde van de tabel.
 */
export function pilePlanIds(cptIds: string[]): Map<string, number> {
  const tail = cptIds.map((id) => { const m = /(\d+)\D*$/.exec(id); return m ? Number(m[1]) : NaN; });
  const usable = tail.every((n) => Number.isSafeInteger(n) && n > 0) && new Set(tail).size === tail.length;
  return new Map(cptIds.map((id, i) => [id, usable ? tail[i] : i + 1]));
}

const mm = (v: number) => String(Math.round(v * 1000));
const tip = (v: number) => (Math.round(v * 1000) / 1000).toFixed(3);
const kn = (v: number | null | undefined) => (v === null || v === undefined ? "" : (Math.round(v * 10) / 10).toFixed(1));
const text = (v: string) => (/[",;\r\n]|^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Beide CSV-bestanden uit de gerekende tabel van het hoofdtype. */
export function buildPilePlanExport(m: CapacityMatrix, cpts: Map<string, Cpt>, tension: TensionSource | null = null): PilePlanExport {
  const ids = pilePlanIds(m.cpts.map((c) => c.cptId));
  const placed = m.cpts.map((c) => c.cptId).filter((id) => { const p = cpts.get(id)?.position; return p && Number.isFinite(p.x_rd) && Number.isFinite(p.y_rd); });
  // De bron-ID is de naam waaronder de sondering in het project staat (bij de BRO het BRO-ID): die verandert niet.
  const seen = new Set<string>();
  for (const id of placed) {
    if (seen.has(id.trim())) throw new Error(`Twee sonderingen hebben dezelfde bron-ID: ${id.trim()}.`);
    seen.add(id.trim());
  }
  const cptRows = placed.map((id) => { const p = cpts.get(id)!.position!; return `${ids.get(id)},${mm(p.x_rd)},${mm(p.y_rd)},${text(id.trim())}`; });
  const rows = adviceRows(m, cpts, tension).filter((r) => placed.includes(r.cptId));
  const adviceLines = rows.map((r) => [ids.get(r.cptId), tip(r.toeNap), Math.round(r.sizeMm), kn(r.rcNetDKn), ...(tension ? [kn(r.rtDKn)] : []), text(r.cptId.trim())].join(","));
  return {
    cptsCsv: ["ID,X,Y,CPT Source ID", ...cptRows].join("\n") + "\n",
    adviceCsv: [`CPT ID,Tip,Size,FRD,${tension ? "Rt;d," : ""}CPT Source ID`, ...adviceLines].join("\n") + "\n",
    ids: placed.map((cptId) => ({ cptId, id: ids.get(cptId)! })),
    noPosition: m.cpts.map((c) => c.cptId).filter((id) => !placed.includes(id)),
    missing: rows.flatMap((r) => (r.rcNetDKn === null ? [{ cptId: r.cptId, sizeMm: r.sizeMm, toeNap: r.toeNap, reason: r.reason ?? "" }] : [])),
    rows: rows.filter((r) => r.rcNetDKn !== null).length,
    tensionRows: tension ? rows.filter((r) => typeof r.rtDKn === "number").length : null,
  };
}
