import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Cpt } from "../../../../types/cpt";
import type { CapacityMatrix } from "../capacity-table";
import { useCalculationsStore } from "../../../framework/store";
import { getTensionPileType } from "../../tension-pile/catalog";
import type { TensionInput } from "../../tension-pile/compute";
import { pileTypeName, resolvePileType } from "../catalog";
import { tensionSource } from "../pile-advice";
import type { PileInput } from "../types";
import { buildPilePlanExport, type PilePlanExport } from "../pile-plan-export";
import { IS_TAURI } from "../../../../utils/platform";
import { downloadBlobAsFile } from "../../../../utils/browserSave";
import { numberLocale } from "../../../i18n";

/** Schrijft één CSV-bestand: in de app via een opslagvenster, in de browser als download. Null = geannuleerd. */
async function writeCsv(name: string, text: string, folder: string | null, filterName: string): Promise<string | null> {
  if (!IS_TAURI) { downloadBlobAsFile(new Blob([text], { type: "text/csv;charset=utf-8" }), name); return name; }
  const { save } = await import("@tauri-apps/plugin-dialog");
  const path = await save({ defaultPath: folder ? `${folder}/${name}` : name, filters: [{ name: filterName, extensions: ["csv"] }] });
  if (!path) return null;
  const { writeTextFile } = await import("@tauri-apps/plugin-fs");
  await writeTextFile(path, text);
  return path;
}

/**
 * Knop bij de draagvermogentabel: de sonderingslocaties en de weerstanden als twee CSV-bestanden voor Pile Plan
 * Studio, met daaronder wat er is geschreven en wat ontbreekt.
 */
export function PilePlanExportButton({ m, cpts, input, onTension }: {
  m: CapacityMatrix; cpts: Map<string, Cpt>; input: PileInput;
  /** Koppel een trekberekening aan dit advies, of maak de koppeling los. */
  onTension: (calcId: string | undefined) => void;
}) {
  const { t } = useTranslation("calcPile");
  const [done, setDone] = useState<(PilePlanExport & { files: string[] }) | null>(null);
  const [error, setError] = useState("");
  // De trekberekeningen uit hetzelfde project; `cpts` hoort bij het actieve document.
  const byDoc = useCalculationsStore((s) => s.byDoc), activeId = useCalculationsStore((s) => s.activeCalcId);
  const calcs = [...byDoc.values()].find((list) => list.some((c) => c.id === activeId)) ?? [];
  const pulls = calcs.filter((c) => c.moduleId === "tension-pile");
  const tension = tensionSource(input, calcs), type = resolvePileType(input);
  const pullType = (value: TensionInput) => getTensionPileType(value.pileTypeId)?.name ?? value.pileTypeId;
  const nap = (v: number) => v.toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const run = async () => {
    setError("");
    try {
      const out = buildPilePlanExport(m, cpts, tension);
      if (!out.ids.length) { setDone(null); setError(t("pilePlan.noneWithPosition", "Geen van de sonderingen heeft een RD-positie; er is niets geëxporteerd.")); return; }
      const filter = t("pilePlan.filter", "CSV voor Pile Plan Studio");
      const first = await writeCsv("sonderingen.csv", out.cptsCsv, null, filter);
      if (!first) return;
      const folder = IS_TAURI ? first.replace(/[\\/][^\\/]*$/, "") : null;
      const second = await writeCsv("funderingsadvies.csv", out.adviceCsv, folder, filter);
      if (!second) { setDone({ ...out, files: [first] }); return; }
      setDone({ ...out, files: [first, second] });
    } catch (e) { setDone(null); setError(e instanceof Error ? e.message : String(e)); }
  };
  return <div className="capacity-export">
   <button type="button" onClick={run}>{t("pilePlan.button", "Exporteer voor Pile Plan Studio (CSV)")}</button>
   <span className="capacity-export-hint">{t("pilePlan.hint", "Twee bestanden: sonderingen.csv (ID, X, Y in RD, millimeters, bron-ID) en funderingsadvies.csv (CPT ID, punt in m NAP, maat in mm, Rc;net;d in kN) van het hoofdtype.")}</span>
   {pulls.length > 0 && <label className="capacity-export-tension">{t("pilePlan.tension", "Trekweerstand Rt;d uit")}{" "}
    <select value={tension?.calcId ?? ""} onChange={(e) => onTension(e.target.value || undefined)}>
     <option value="">{t("pilePlan.noTension", "geen, alleen druk")}</option>
     {pulls.map((c) => <option key={c.id} value={c.id}>{c.name} ({pullType(c.input as TensionInput)})</option>)}
    </select></label>}
   {tension && <p className="capacity-export-hint">{t("pilePlan.tensionTypes", "Druk is berekend voor {{pile}}, trek voor {{tension}}. Controleer dat dit dezelfde paal is.", { pile: type ? pileTypeName(type) : input.pileTypeId, tension: pullType(tension.input) })}
    {tension.input.group && <> {t("pilePlan.group", "De trekweerstand geldt voor een paalgroep met een stramien van {{x}} × {{y}} m, niet voor een losse paal.", { x: nap(tension.input.group.spacingXM), y: nap(tension.input.group.spacingYM) })}</>}</p>}
   {error && <p role="alert" className="capacity-grid-error">{error}</p>}
   {done && <div role="status" className="capacity-export-result">
    <p>{done.files.length === 2
     ? t("pilePlan.written", "Geschreven: {{cpts}} sonderingen en {{rows}} weerstanden. X en Y staan in RD in millimeters.", { cpts: done.ids.length, rows: done.rows })
     : t("pilePlan.onlyFirst", "Alleen sonderingen.csv is geschreven; funderingsadvies.csv is geannuleerd.")}</p>
    {done.tensionRows !== null && <p>{t("pilePlan.tensionWritten", "Met een berekende trekweerstand: {{n}}.", { n: done.tensionRows })}</p>}
    <p>{t("pilePlan.ids", "Sonderings-ID's in beide bestanden: {{list}}", { list: done.ids.map((x) => `${x.cptId} → ${x.id}`).join(", ") })}</p>
    {done.noPosition.length > 0 && <p className="capacity-grid-error">{t("pilePlan.noPosition", "Zonder RD-positie, niet geëxporteerd: {{list}}", { list: done.noPosition.join(", ") })}</p>}
    {done.missing.length > 0 && <details>
     <summary>{t("pilePlan.missing", "{{n}} combinaties zonder berekende weerstand (lege FRD-cel, geen nul)", { n: done.missing.length })}</summary>
     <ul>{done.missing.slice(0, 40).map((x, i) => <li key={i}>{x.cptId} · {x.sizeMm} mm · NAP {nap(x.toeNap)}: {x.reason}</li>)}</ul>
     {done.missing.length > 40 && <p>{t("pilePlan.more", "en nog {{n}}", { n: done.missing.length - 40 })}</p>}
    </details>}
   </div>}
  </div>;
}
