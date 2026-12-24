import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { numberLocale } from "../../calc/i18n";
import Modal from "../Modal";
import { useCptStore } from "../../store/useCptStore";
import { serializeActiveProject } from "../../store/projectSerialization";
import "./IfcxPreviewDialog.css";

/**
 * Voorbeeld van het projectbestand: dezelfde tekst als bij opslaan, zonder wat
 * andere software in het bestand zette. Alleen om te bekijken en te kopiëren.
 */

export interface IfcxPreviewDialogProps {
  open: boolean;
  onClose: () => void;
}

export default function IfcxPreviewDialog({ open, onClose }: IfcxPreviewDialogProps) {
  const { t } = useTranslation("panels");
  const documents = useCptStore((s) => s.documents);
  const activeDocId = useCptStore((s) => s.activeDocId);
  const activeDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId),
    [documents, activeDocId],
  );

  const [ifcxText, setIfcxText] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  // Re-genereer telkens als de dialog opent OF het actieve document
  // verandert (anders krijg je een stale preview).
  useEffect(() => {
    if (!open) return;
    if (!activeDoc) {
      setIfcxText("");
      setError(t("ifcxPreview.noDoc", "Geen actief document — open of maak een project om een IFCX-preview te zien."));
      return;
    }
    if (activeDoc.kind !== "project") {
      setIfcxText("");
      setError(t("ifcxPreview.projectOnly", "De IFCX-preview werkt alleen voor project-documenten. Voor losse sonderingen of boringen gebruik de IFC-tab."));
      return;
    }
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const text = await serializeActiveProject(activeDoc.id);
        setIfcxText(text);
      } catch (err) {
        console.error("ifcx preview failed", err);
        setError(String(err));
      } finally {
        setLoading(false);
      }
    })();
  }, [open, activeDoc]);

  const onCopy = async () => {
    if (!ifcxText) return;
    try {
      await navigator.clipboard.writeText(ifcxText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.error("clipboard write failed", err);
    }
  };

  if (!open) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("ifcxPreview.title", "IFCX-preview van het project")}
      width={900}
      height="78vh"
      className="ifcx-preview-modal"
      footer={
        <div className="ifcx-preview-footer">
          <span className="ifcx-preview-info">
            {ifcxText
              ? t("ifcxPreview.size", "{{bytes}} bytes IFCX (IFC5 alpha)", { bytes: ifcxText.length.toLocaleString(numberLocale()) })
              : ""}
          </span>
          <button
            type="button"
            className="ifcx-preview-btn-secondary"
            onClick={onClose}
          >
            {t("ifcxPreview.close", "Sluiten")}
          </button>
          <button
            type="button"
            className="ifcx-preview-btn-primary"
            onClick={() => void onCopy()}
            disabled={!ifcxText}
          >
            {copied ? t("ifcxPreview.copied", "Gekopieerd") : t("ifcxPreview.copy", "Kopieer JSON")}
          </button>
        </div>
      }
    >
      <p className="ifcx-preview-hint">{t("ifcxPreview.hint", "Dit schrijft de app van het project in het bestand. Elke sondering, boring, berekening en elk object van de tekening is een eigen node. Wat andere software in het bestand zette, blijft bij het opslaan staan en staat hier niet bij.")}</p>
      {loading && (
        <div className="ifcx-preview-status">{t("ifcxPreview.generating", "IFCX genereren…")}</div>
      )}
      {error && (
        <div className="ifcx-preview-error">
          <strong>{t("ifcxPreview.failed", "Kon geen preview maken:")}</strong>
          <pre>{error}</pre>
        </div>
      )}
      {ifcxText && !error && (
        <pre className="ifcx-preview-content">{ifcxText}</pre>
      )}
    </Modal>
  );
}
