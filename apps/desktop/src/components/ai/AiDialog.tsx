import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { agentInfo, agentSettings, type AgentInfo, type AgentSettings } from "../../openaec-kit/agent";
import { inApp } from "../../openaec-kit/file";
import { OaIcon } from "../icons/oaIcon";
import Modal from "../Modal";
import "./AiDialog.css";

const OPEN = "ogs:open-ai";
export const openAi = () => void window.dispatchEvent(new Event(OPEN));

function CopyBlock({ label, text }: { label: string; text: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch { /* Zonder klembord blijft de tekst hieronder te selecteren. */ }
  };
  return (
    <div className="ai-copy">
      <div className="ai-copy-head">
        <span>{label}</span>
        <button type="button" className="ai-btn" onClick={() => void copy()} aria-label={`${t("ai.copy")}: ${label}`}>{copied ? t("ai.copied") : t("ai.copy")}</button>
      </div>
      <pre className="ai-code">{text}</pre>
    </div>
  );
}

/** Het venster "Verbinden met AI". Alleen een persoon kiest wat een assistent mag: daar is geen opdracht voor. */
export default function AiDialog() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<AgentInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN, show);
    return () => window.removeEventListener(OPEN, show);
  }, []);
  useEffect(() => {
    if (!open || !inApp) return;
    setError(null);
    agentInfo().then(setInfo, (cause) => setError(String(cause)));
  }, [open]);

  if (!open) return null;
  const settings = info?.settings, launcher = !!info?.launcher;
  const choose = async (change: Partial<AgentSettings>) => {
    if (!settings) return;
    setError(null);
    try {
      await agentSettings({ ...settings, ...change });
      setInfo(await agentInfo());
    } catch (cause) { setError(t("ai.notKept", { error: String(cause) })); }
  };
  const pick = async (key: "readFolder" | "writeFolder") => {
    const { open: openDialog } = await import("@tauri-apps/plugin-dialog");
    const folder = await openDialog({ directory: true, multiple: false, defaultPath: settings?.[key] || undefined });
    if (typeof folder === "string") await choose({ [key]: folder });
  };
  return (
    <Modal open onClose={() => setOpen(false)} title={t("ai.title")} width={520} className="ai-dialog"
      footer={<button type="button" className="ai-btn" onClick={() => setOpen(false)}>{t("close")}</button>}>
      <div className="ai-content">
        {!inApp && <p>{t("ai.browser")}</p>}
        {info && settings && <>
          <p>{t("ai.text")}</p>
          <CopyBlock label={t("ai.ask")} text={t("ai.say", { command: info.connect })} />
          <CopyBlock label={t("ai.json")} text={info.json} />
          <label className="ai-allow">
            <input type="checkbox" checked={settings.allow} disabled={launcher} onChange={(event) => void choose({ allow: event.target.checked })} />
            <span>{t("ai.allow")}</span>
          </label>
          {launcher && <p className="ai-muted">{t("ai.launcher")}</p>}
          {settings.allow && <>
            <label className="ai-choice">
              <span>{t("ai.whenClosed")}</span>
              <select value={settings.whenAppClosed} disabled={launcher} onChange={(event) => void choose({ whenAppClosed: event.target.value as AgentSettings["whenAppClosed"] })}>
                <option value="launch">{t("ai.closed.launch")}</option>
                <option value="headless">{t("ai.closed.headless")}</option>
                <option value="error">{t("ai.closed.error")}</option>
              </select>
            </label>
            {(["readFolder", "writeFolder"] as const).map((key) => (
              <div className="ai-choice" key={key}>
                <span>{key === "readFolder" ? t("ai.readFolder") : t("ai.writeFolder")}</span>
                <span className="ai-folder" title={settings[key]}>{settings[key] || t("ai.documents")}</span>
                <button type="button" className="ai-btn" disabled={launcher} onClick={() => void pick(key)}><OaIcon id="file.open" /> {t("ai.choose")}</button>
              </div>
            ))}
          </>}
        </>}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
