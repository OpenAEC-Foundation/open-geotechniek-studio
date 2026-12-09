import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import Modal from "../Modal";
import { activeIfcxSource } from "../../ifcx/exportActive";
import { buildPlatformExport, cptReport, savePlatformExport, type PlatformPlacement } from "../../ifcx/platformExport";

interface Props {
  open: boolean;
  onClose: () => void;
}

interface Stored {
  placed: boolean;
  originX: string;
  originY: string;
  rotationDeg: string;
  levelNap: string;
  reports: boolean;
}

const EMPTY: Stored = { placed: false, originX: "", originY: "", rotationDeg: "0", levelNap: "0", reports: true };
const keyOf = (project: string) => `ogs.platformExport.${project}`;
const number = (text: string) => Number(text.replace(",", "."));

/** De plaatsing uit het formulier; null als een veld geen getal is. */
export function placementOf(form: Stored): PlatformPlacement | null {
  const values = [form.originX, form.originY, form.rotationDeg, form.levelNap].map(number);
  if ([form.originX, form.originY].some((v) => v.trim() === "") || values.some((v) => !Number.isFinite(v))) return null;
  return { originX: values[0], originY: values[1], rotationDeg: values[2], levelNap: values[3] };
}

/**
 * Export naar het BIM-platform: de ondergrond als IFCX met per sondering een
 * rapport. Wie het model onder een gebouw wil leggen geeft op waar dat
 * gebouwmodel staat; de opgave wordt per project onthouden.
 */
export default function PlatformExportDialog({ open, onClose }: Props) {
  const { t } = useTranslation("ribbon");
  const [form, setForm] = useState<Stored>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const source = open ? activeIfcxSource() : null;
  const project = source ? `${source.meta.project_number}|${source.meta.title}` : "";

  useEffect(() => {
    if (!open) return;
    setMessage(null);
    try {
      const stored = window.localStorage.getItem(keyOf(project));
      setForm(stored ? { ...EMPTY, ...(JSON.parse(stored) as Partial<Stored>) } : EMPTY);
    } catch {
      setForm(EMPTY);
    }
  }, [open, project]);

  const set = (change: Partial<Stored>) => setForm((f) => ({ ...f, ...change }));
  const placement = form.placed ? placementOf(form) : null;
  const ready = Boolean(source) && (!form.placed || placement !== null) && !busy;

  async function run() {
    if (!source) return;
    setBusy(true);
    setMessage(null);
    try {
      window.localStorage.setItem(keyOf(project), JSON.stringify(form));
      const result = await buildPlatformExport(source, { placement, report: form.reports ? (cpt) => cptReport(source, cpt) : undefined });
      const folder = await savePlatformExport(result);
      if (folder) setMessage({ text: t("ifc.platformDone", "{{cpts}} sonderingen en {{reports}} rapporten geschreven naar {{folder}}.", { cpts: result.cpts, reports: result.reports, folder }), error: false });
    } catch (e) {
      setMessage({ text: t("ifc.platformFailed", "De export is mislukt: {{error}}", { error: e instanceof Error ? e.message : String(e) }), error: true });
    } finally {
      setBusy(false);
    }
  }

  const field = (label: string, key: "originX" | "originY" | "rotationDeg" | "levelNap", unit: string) => (
    <label style={{ display: "grid", gridTemplateColumns: "1fr 130px 34px", alignItems: "center", gap: 8, opacity: form.placed ? 1 : 0.5 }}>
      <span>{label}</span>
      <input type="text" inputMode="decimal" value={form[key]} disabled={!form.placed} onChange={(e) => set({ [key]: e.target.value })} />
      <span>{unit}</span>
    </label>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("ifc.platformTitle", "Exporteren naar BIM-platform")}
      width={520}
      footer={
        <>
          <button type="button" onClick={onClose}>{t("ifc.platformClose", "Sluiten")}</button>
          <button type="button" className="primary" disabled={!ready} onClick={() => void run()}>
            {busy ? t("ifc.platformBusy", "Bezig...") : t("ifc.platformSave", "Map kiezen en exporteren")}
          </button>
        </>
      }
    >
      <div style={{ display: "grid", gap: 10 }}>
        <p style={{ margin: 0 }}>
          {t("ifc.platformIntro", "Schrijft het grondmodel en de sonderingen als één IFCX-bestand, met per sondering een sondeerrapport (PDF) ernaast. Het BIM-platform toont de ondergrond in 3D en opent het rapport van de sondering waarop geklikt wordt.")}
        </p>
        {!source && <p style={{ margin: 0 }} className="ribbon-info-error">{t("ifc.exportNothing", "Open eerst een project of sondering met RD-coördinaten.")}</p>}
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input type="checkbox" checked={form.reports} onChange={(e) => set({ reports: e.target.checked })} />
          <span>{t("ifc.platformReports", "Sondeerrapport per sondering meenemen")}</span>
        </label>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input type="checkbox" checked={form.placed} onChange={(e) => set({ placed: e.target.checked })} />
          <span>{t("ifc.platformPlaced", "Onder een gebouwmodel leggen (assenstelsel van dat model)")}</span>
        </label>
        {field(t("ifc.platformOriginX", "RD-x van de oorsprong van het gebouwmodel"), "originX", "m")}
        {field(t("ifc.platformOriginY", "RD-y van de oorsprong van het gebouwmodel"), "originY", "m")}
        {field(t("ifc.platformRotation", "Draaiing van de x-as t.o.v. oost, tegen de klok in"), "rotationDeg", "°")}
        {field(t("ifc.platformLevel", "NAP-hoogte van het nulpeil van het gebouwmodel"), "levelNap", "m")}
        {message && <p style={{ margin: 0 }} className={message.error ? "ribbon-info-error" : undefined}>{message.text}</p>}
      </div>
    </Modal>
  );
}
