import { useState } from "react";
import { useTranslation } from "react-i18next";
import RibbonGroup from "./RibbonGroup";
import RibbonButton from "./RibbonButton";
import { exportSubsurfaceIfcx } from "../soil3d/subsurface/exportIfcx";
import { activeSoilModel } from "../soil3d/projectModel";
import { useSoil3DStore } from "../soil3d/useSoil3DStore";
import { exportActiveIfcx } from "../../ifcx/exportActive";
import { useCptStore } from "../../store/useCptStore";
import PlatformExportDialog from "../panels/PlatformExportDialog";

/**
 * IFC ribbon tab — informational only.
 *
 * IFC4x3 + IFCX are now generated automatically in the background
 * whenever a project opens or its CPT list changes (see
 * `scheduleIfcGenerate` in useCptStore). The user never needs to push
 * "Genereer" — the IfcView always shows the latest live output. This
 * ribbon tab therefore has no actionable buttons; it just confirms
 * the auto-generation status for the active doc.
 */
export default function IfcTab() {
  const { t } = useTranslation("ribbon");
  // Subscribe to primitives separately — a single selector returning a
  // fresh object literal breaks Zustand v5's strict equality check and
  // produces "Maximum update depth exceeded" the moment the ribbon
  // shows this tab.
  const activeDocId = useCptStore((s) => s.activeDocId);
  const documents = useCptStore((s) => s.documents);
  const ifcCache = useCptStore((s) => s.ifcCache);
  const doc = activeDocId ? documents.find((d) => d.id === activeDocId) : undefined;
  const cached = doc ? ifcCache.get(doc.id) : undefined;
  const ifcxReady = Boolean(cached?.ifcx);
  const cptCount = !doc
    ? 0
    : doc.kind === "cpt"
      ? 1
      : doc.kind === "project"
        ? doc.cpts.size
        : 0; // bore docs: IFC export not yet wired
  const hasContent = cptCount > 0;

  const [platformOpen, setPlatformOpen] = useState(false);
  const exportMessage = useSoil3DStore((st) => st.message);
  const exportSubsurface = () => {
    const model = activeSoilModel();
    if (model && activeDocId) void exportSubsurfaceIfcx(activeDocId, model);
  };

  let statusLabel: string;
  if (!hasContent) {
    statusLabel = t("ifc.autoNoCpt", "Geen sonderingen — voeg eerst toe");
  } else if (ifcxReady) {
    statusLabel = t("ifc.ifc5Ready", "Live — IFC5 (IFCX)");
  } else {
    statusLabel = t("ifc.autoGenerating", "Bezig met genereren...");
  }

  return (
    <div className="ribbon-content">
      <div className="ribbon-groups">
        <RibbonGroup label={t("ifc.autoGroup", "Automatisch gegenereerd")}>
          <div className="ribbon-info-block">
            <div className="ribbon-info-title">{statusLabel}</div>
            <div className="ribbon-info-sub">
              {t("ifc.ifc5Hint", "Sonderingen, laagindeling, grondmodel en palen; wordt automatisch bijgewerkt.")}
            </div>
          </div>
        </RibbonGroup>
        <RibbonGroup label={t("ifc.exportGroup", "Exporteren")}>
          <RibbonButton
            icon="file.export"
            label={t("ifc.export", "IFCX\nexporteren")}
            title={t("ifc.exportHint", "Sla het project op als IFC5-bestand (.ifcx) voor een openBIM-platform")}
            disabled={!hasContent}
            onClick={() => void exportActiveIfcx()}
          />
          <RibbonButton
            icon="file.export"
            label={t("ifc.platformExport", "Naar\nBIM-platform")}
            title={t("ifc.platformHint", "Schrijf de ondergrond als IFCX met per sondering een sondeerrapport, om onder het gebouwmodel in het BIM-platform te leggen")}
            disabled={!hasContent}
            onClick={() => setPlatformOpen(true)}
          />
        </RibbonGroup>
        <RibbonGroup label={t("ifc.subsurfaceGroup", "Ondergrond")}>
          <RibbonButton icon="file.export" label={t("ifc.subsurfaceExport", "Ondergrondmodel (IFCX)")}
            title={t("ifc.subsurfaceHint", "IfcGeomodel met strata, sonderingen als IfcBorehole en peilbuizen als IfcSensor (IFC 4.3-klassen, IFCX)")}
            disabled={!hasContent || !activeDocId} onClick={exportSubsurface} />
          {exportMessage && <div className={`ribbon-info-sub${exportMessage.error ? " ribbon-info-error" : ""}`} style={{ maxWidth: 220 }}>{exportMessage.text}</div>}
        </RibbonGroup>
      </div>
      <PlatformExportDialog open={platformOpen} onClose={() => setPlatformOpen(false)} />
    </div>
  );
}
