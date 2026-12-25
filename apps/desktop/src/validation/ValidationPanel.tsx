import { useTranslation } from "react-i18next";
import type { Cpt } from "../types/cpt";
import { validationOf } from "./report";
import { outliersOf, withBroOutliers } from "./depthOutliers";
import { rebaseEdits } from "../meetwaarden/state";
import { useCptStore } from "../store/useCptStore";
import { chooseFile } from "../openaec-kit/file";
import { runCommand } from "../module/screen";
export default function ValidationPanel({ cpt }: { cpt: Cpt }) {
  const { t } = useTranslation("panels");
  const outliers = outliersOf(cpt);
  const report = validationOf(cpt);
  if (!report)
    return (
      <p className="panel-empty">
        {t("validation.noReport", "Dit bestand heeft nog geen validatierapport. Importeer het opnieuw met de actuele parser.")}
      </p>
    );
  const errors = report.diagnostics.filter(
      (d) => d.severity === "error",
    ).length,
    warnings = report.diagnostics.filter(
      (d) => d.severity === "warning",
    ).length;
  const save = async (format: "json" | "csv") => {
    const path = await chooseFile("save", [format], `${cpt.id}-validatie`);
    if (path) runCommand("cpt.exportChecks", { id: cpt.id, path });
  };
  return (
    <div className="validation-panel">
      <p>
        {t("validation.counts", "{{errors}} fouten · {{warnings}} waarschuwingen", { errors, warnings })}
      </p>
      <p>
        {t("validation.points", "{{points}} meetpunten · {{voids}} voids · {{omitted}} weggelaten records", { points: cpt.points.length, voids: report.voids, omitted: report.omittedRecords })}
      </p>
      {report.depthMethod && <p>{t("validation.depth", "Diepte: {{method}}", { method: ({'corrected-depth':t("validation.depthMethod.corrected", "gemeten gecorrigeerde diepte"),'inclination-corrected':t("validation.depthMethod.inclination", "hellingcorrectie uit sondeerlengte"),'penetration-length':t("validation.depthMethod.penetration", "sondeerlengte als verticale benadering"),'mixed':t("validation.depthMethod.mixed", "gemengde methoden; per record in JSON")} as Record<string,string>)[report.depthMethod]??report.depthMethod })}</p>}
      {cpt.metadata.predrilled_depth_m != null && (
        <p>{t("validation.predrilled", "Voorgeboord: {{depth}} m", { depth: cpt.metadata.predrilled_depth_m })}</p>
      )}
      {cpt.metadata.pre_excavated_depth_m != null && (
        <p>{t("validation.preExcavated", "Voorontgraven: {{depth}} m", { depth: cpt.metadata.pre_excavated_depth_m })}</p>
      )}
      {cpt.metadata.removed_layers?.map((layer, i) => (
        <p key={i}>
          {t("validation.removedLayer", "Laag tot {{depth}} m: {{description}}", { depth: layer.bottom_depth_m, description: layer.description })}
        </p>
      ))}
      {cpt.metadata.quality_regime && (
        <p>{t("validation.regime", "Regime: {{regime}}", { regime: cpt.metadata.quality_regime })}</p>
      )}
      {cpt.metadata.measurements && cpt.metadata.measurements.length>0 && <details><summary>{t("validation.measurements", "Meetgrootheden & eenheden ({{n}})", { n: cpt.metadata.measurements.length })}</summary><dl>{cpt.metadata.measurements.map((m,i)=><div key={i}><dt>{m.name}</dt><dd>{m.value??'—'} {m.unit}</dd></div>)}</dl></details>}
      {report.measurementVariables && <details><summary>{t("validation.variables", "Meetvariabelen & nulmetingen")}</summary><dl>{Object.entries(report.measurementVariables).map(([id,m])=><div key={id}><dt>{id}: {m.description}</dt><dd>{m.value??'—'} {m.unit}</dd></div>)}</dl></details>}
      {outliers && (
        <label>
          <input
            type="checkbox"
            checked={outliers.included}
            onChange={(e) =>
              useCptStore
                .getState()
                .replaceCpt(rebaseEdits(withBroOutliers(cpt, e.target.checked)))
            }
          />{" "}
          {t("validation.showOutliers", "Toon {{n}} uitschieters (bronrecords {{records}})", { n: outliers.excluded.length, records: outliers.excluded.join(", ") })}
        </label>
      )}
      <div className="validation-actions">
        <button onClick={() => void save("json")}>JSON</button>
        <button onClick={() => void save("csv")}>CSV</button>
        <a
          href={`https://github.com/OpenAEC-Foundation/open-geotechniek-studio/issues/new?title=${encodeURIComponent("Validatie: " + cpt.id)}`}
          target="_blank"
          rel="noreferrer"
        >
          {t("validation.report", "Meld dit bestand")}
        </a>
      </div>
      {report.diagnostics.length > 0 && (
        <details>
          <summary>{t("validation.diagnostics", "Diagnostiek ({{n}})", { n: report.diagnostics.length })}</summary>
          <ol>
            {report.diagnostics.slice(0, 100).map((d, i) => (
              <li key={i}>
                <strong>{d.code}</strong> {d.line != null && t("validation.line", "regel {{n}}", { n: d.line })}{" "}
                {d.record != null && t("validation.record", "record {{n}}", { n: d.record })}{" "}
                {d.column != null && t("validation.column", "kolom {{n}}", { n: d.column })} — {d.message}
              </li>
            ))}
          </ol>
          {report.diagnostics.length > 100 && (
            <p>{t("validation.exportAll", "Exporteer het rapport voor alle meldingen.")}</p>
          )}
        </details>
      )}
    </div>
  );
}
