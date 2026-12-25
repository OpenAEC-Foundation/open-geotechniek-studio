import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { lookForUpdate, startUpdate, type Newer } from "../openaec-kit/update";
import { flush } from "../module/screen";
import { managedEnvironment } from "../utils/managed";

/** In de titelbalk: er staat een nieuwere versie klaar. Gaat het zoeken mis, dan staat er niets. */
export default function UpdateNotice() {
  const { t } = useTranslation();
  const [newer, setNewer] = useState<Newer | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // In een gedeelde omgeving regelt de beheerder de versies.
    void managedEnvironment().then(({ managed }) => (managed ? null : lookForUpdate())).then(setNewer, () => {});
  }, []);
  if (!newer) return null;
  const update = async () => {
    setBusy(true);
    try {
      await flush();
      await startUpdate();
    } catch (error) { window.alert(t("update.failed", { error: String(error) })); }
    setBusy(false);
  };
  return (
    <span className="titlebar-update" role="status">
      {t("update.ready", { version: newer.latest })}
      <button type="button" className="send-feedback-btn" disabled={busy} onClick={() => void update()}>{busy ? t("update.busy") : t("update.now")}</button>
    </span>
  );
}
