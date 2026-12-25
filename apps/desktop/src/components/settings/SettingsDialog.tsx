import { APP_VERSION } from "../../version";
import { useState, useEffect, useRef, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { LANGUAGES, changeLanguage } from "../../i18n/config";
import { getSetting, setSetting } from "../../store";
import { DEFAULT_DRAG_SNAP_M, normalizeSnap, useDragSnapStore } from "../../store/useDragSnapStore";
import { useAllExtensions, setExtension, type ExtensionId } from "../../hooks/useExtensions";
import { CALC_REGISTRY } from "../../calc/framework/registry";
import { moduleText } from "../../calc/framework/moduleText";
import Modal from "../Modal";
import ThemedSelect from "../ThemedSelect";
import { BrandTabContent } from "./BrandTab";
import "../ThemedSelect.css";
import "./SettingsDialog.css";
import { OaIcon } from "../icons/oaIcon";
import { IS_PLATFORM } from "../../utils/buildMode";

const THEME_OPTIONS = [
  { value: "light", labelKey: "appearance.light", swatches: ["#F1EEEA", "#FFFFFF", "#D97706", "#2A2A32"] },
  { value: "dark", labelKey: "appearance.dark", swatches: ["#2A2A32", "#33333C", "#D97706", "#EDEBE8"] },
  { value: "blueprint", labelKey: "appearance.blueprint", swatches: ["#142842", "#1B3556", "#60A5FA", "#E0E7FF"] },
  { value: "high-contrast-dark", labelKey: "appearance.contrast", swatches: ["#000000", "#FFFFFF", "#FFD700", "#FFFFFF"] },
  { value: "high-contrast-light", labelKey: "appearance.contrastLight", swatches: ["#FFFFFF", "#000000", "#92400E", "#000000"] },
];

/* ─── Tab configuratie ──────────────────────────────────────
   Pas deze array aan voor jouw project.
   Voeg domein-specifieke tabs toe, verwijder wat je niet nodig hebt.

   Voorbeeld met domein-tab:
     const TAB_IDS = ["general", "appearance", "calculation", "about"] as const;
   ─────────────────────────────────────────────────────────── */
const TAB_IDS = ["general", "appearance", "brand", "extensions", "about"] as const;

export function applyTheme(theme?: string) {
  const aliases: Record<string, string> = { forge: "dark", openaec: "dark", contrast: "high-contrast-dark" };
  const selected = aliases[theme ?? ""] ?? theme ?? "light";
  const resolved = THEME_OPTIONS.some((option) => option.value === selected) ? selected : "light";
  document.documentElement.setAttribute("data-theme", resolved);
  document.documentElement.setAttribute("data-oa-theme", resolved);
  return resolved;
}

/** Open de instellingen op een tabblad, vanaf elke plek in de app. */
export const OPEN_SETTINGS_EVENT = "ogs:open-settings";
export const openSettings = (tab: (typeof TAB_IDS)[number]) => window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: tab }));

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  theme: string;
  onThemeChange: (theme: string) => void;
}

export default function SettingsDialog({
  open,
  onClose,
  theme,
  onThemeChange,
}: SettingsDialogProps) {
  const { t } = useTranslation("settings");
  const { t: tCommon } = useTranslation("common");
  const [activeTab, setActiveTab] = useState("general");
  useEffect(() => {
    const show = (e: Event) => setActiveTab((e as CustomEvent<string>).detail);
    window.addEventListener(OPEN_SETTINGS_EVENT, show);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, show);
  }, []);

  // Draft state — only committed on Save
  const [draftTheme, setDraftTheme] = useState(theme);
  const [draftLang, setDraftLang] = useState("auto");
  const snapM = useDragSnapStore((s) => s.snapM);
  const setSnapM = useDragSnapStore((s) => s.setSnapM);
  const [draftSnap, setDraftSnap] = useState(String(snapM));
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  // Snapshot of original values when dialog opens, for reverting on Cancel
  const originalTheme = useRef(theme);
  const originalLang = useRef("");

  // Reset draft to current values when dialog opens
  useEffect(() => {
    if (open) {
      originalTheme.current = theme;
      setDraftTheme(theme);
      setDraftSnap(String(useDragSnapStore.getState().snapM).replace(".", ","));
      getSetting("language", "auto").then((lang) => {
        originalLang.current = lang;
        setDraftLang(lang);
      });
    }
  }, [open, theme]);

  // Live theme preview — apply immediately when the user picks one in the dropdown.
  // Saved only on Save; reverted on Cancel.
  const handleThemePreview = (value: string) => {
    setDraftTheme(value);
    applyTheme(value);
  };

  // Live language preview — switch i18n immediately on selection.
  const handleLangPreview = (value: string) => {
    setDraftLang(value);
    changeLanguage(value);
  };

  // Cancel — discard all draft changes, revert live preview
  const handleCancel = () => {
    setDraftTheme(originalTheme.current);
    applyTheme(originalTheme.current);
    setDraftLang(originalLang.current);
    changeLanguage(originalLang.current);
    onClose();
  };

  // Save — commit all draft changes
  const handleSave = async () => {
    try {
    await Promise.all([setSetting("theme", draftTheme), setSetting("language", draftLang)]);
    onThemeChange(draftTheme);
    applyTheme(draftTheme);
    changeLanguage(draftLang);

    setSnapM(normalizeSnap(draftSnap));

    onClose();
    } catch (error) { window.alert(tCommon("app:backstage.saveFailed", { error: String(error) })); }
  };

  // Reset to defaults — resets draft values (still requires Save to apply)
  const handleReset = () => {
    setConfirmResetOpen(true);
  };

  const handleConfirmReset = () => {
    setDraftTheme("light");
    applyTheme("light");
    setDraftLang("auto");
    changeLanguage("auto");
    setDraftSnap(String(DEFAULT_DRAG_SNAP_M).replace(".", ","));
    setConfirmResetOpen(false);
  };

  const footer = (
    <>
      <button className="settings-btn settings-btn-secondary" onClick={handleReset}>
        {t("resetToDefaults")}
      </button>
      <div className="settings-footer-right">
        <button className="settings-btn settings-btn-secondary" onClick={handleCancel}>
          {tCommon("cancel")}
        </button>
        <button className="settings-btn settings-btn-primary" onClick={handleSave}>
          {tCommon("save")}
        </button>
      </div>
    </>
  );

  return (
    <>
    <Modal open={open} onClose={handleCancel} title={t("title")} width={560} height={500} className="settings-dialog" footer={footer}>
      <div className="settings-body">
        <div className="settings-sidebar">
          {TAB_IDS.filter(id => !IS_PLATFORM || !["extensions", "brand"].includes(id)).map((id) => (
            <button
              key={id}
              className={`settings-tab${activeTab === id ? " active" : ""}`}
              onClick={() => setActiveTab(id)}
            >
              {t(`tabs.${id}`)}
            </button>
          ))}
        </div>

        <div className="settings-content">
          {activeTab === "general" && (
            <GeneralTabContent lang={draftLang} onLangChange={handleLangPreview} snap={draftSnap} onSnapChange={setDraftSnap} />
          )}
          {activeTab === "appearance" && (
            <AppearanceTabContent theme={draftTheme} onThemeSelect={handleThemePreview} />
          )}
          {activeTab === "brand" && <BrandTabContent />}
          {activeTab === "extensions" && <ExtensionsTabContent />}
          {activeTab === "about" && <AboutTabContent />}
        </div>
      </div>
    </Modal>

    <Modal
      open={confirmResetOpen}
      onClose={() => setConfirmResetOpen(false)}
      title={t("resetToDefaults")}
      width={340}
      footer={
        <>
          <button className="settings-btn settings-btn-secondary" onClick={() => setConfirmResetOpen(false)}>
            {tCommon("cancel")}
          </button>
          <button className="settings-btn settings-btn-primary" onClick={handleConfirmReset}>
            {t("resetToDefaults")}
          </button>
        </>
      }
    >
      <div style={{ padding: 12, fontSize: 12 }}>{t("resetConfirm")}</div>
    </Modal>
    </>
  );
}

/* ─── General Tab ───────────────────────────────────────────
   Taalselectie werkt out-of-the-box.
   Pas de overige secties aan of verwijder ze naar behoefte.
   ─────────────────────────────────────────────────────────── */
function GeneralTabContent({
  lang,
  onLangChange,
  snap,
  onSnapChange,
}: {
  lang: string;
  onLangChange: (value: string) => void;
  snap: string;
  onSnapChange: (value: string) => void;
}) {
  const { t } = useTranslation("settings");

  return (
    <div className="settings-section">
      <h3>{t("general.application")}</h3>
      <div className="settings-row">
        <span className="settings-label">{t("general.language")}</span>
        <ThemedSelect
          value={lang}
          options={LANGUAGES.map((l) => ({ value: l.code, label: l.name }))}
          onChange={onLangChange}
          style={{ width: 180 }}
        />
      </div>
      <h3>{t("general.calculations", "Berekeningen")}</h3>
      <div className="settings-row">
        <label className="settings-label" htmlFor="settings-drag-snap">{t("general.dragSnap", "Snapafstand bij slepen")}</label>
        <span className="settings-snap">
          <input id="settings-drag-snap" className="settings-input" inputMode="decimal" value={snap} onChange={(e) => onSnapChange(e.target.value)} style={{ width: 80 }} />
          <span>m</span>
        </span>
      </div>
      <p className="settings-hint">{t("general.dragSnapHint", "Niveaus die je in de sondeergrafiek van de paalberekeningen (druk en trek) versleept, springen naar veelvouden van deze afstand. 0 = niet snappen.")}</p>
    </div>
  );
}

/* ─── Appearance Tab ────────────────────────────────────────
   Themaselectie werkt out-of-the-box.
   ─────────────────────────────────────────────────────────── */
function AppearanceTabContent({
  theme,
  onThemeSelect,
}: {
  theme: string;
  onThemeSelect: (value: string) => void;
}) {
  const { t } = useTranslation("settings");
  return (
    <div className="settings-section">
      <h3>{t("appearance.theme")}</h3>
      <ThemeDropdown theme={theme} onThemeSelect={onThemeSelect} />
    </div>
  );
}

function ThemeDropdown({
  theme,
  onThemeSelect,
}: {
  theme: string;
  onThemeSelect: (value: string) => void;
}) {
  const { t } = useTranslation("settings");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  const selected = THEME_OPTIONS.find((o) => o.value === theme) || THEME_OPTIONS[0];

  const swatchRow = (swatches: string[]) => (
    <div className="theme-dropdown-swatches">
      {swatches.map((color, i) => (
        <span key={i} className="theme-dropdown-swatch" style={{ backgroundColor: color } as CSSProperties} />
      ))}
    </div>
  );

  return (
    <div className="theme-dropdown" ref={ref}>
      <button className="theme-dropdown-trigger" onClick={() => setOpen(!open)}>
        {swatchRow(selected.swatches)}
        <span className="theme-dropdown-label">{t(selected.labelKey)}</span>
        <OaIcon id="ui.dropdown" className="theme-dropdown-chevron" />
      </button>
      {open && (
        <div className="theme-dropdown-menu">
          {THEME_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              className={`theme-dropdown-item${theme === opt.value ? " active" : ""}`}
              onClick={() => { onThemeSelect(opt.value); setOpen(false); }}
            >
              {swatchRow(opt.swatches)}
              <span className="theme-dropdown-label">{t(opt.labelKey)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─── Extensies Tab ────────────────────────────────────────
   Optionele app-modules die de gebruiker handmatig aanzet.
   Default UIT zodat een verse installatie alleen het kern-
   werkflow toont; de gebruiker kiest welke extra tabs/knoppen
   ze willen. State zit in `preferences.json` via `useExtensions`.
   ─────────────────────────────────────────────────────────── */
function ExtensionsTabContent() {
  const { t } = useTranslation("settings");
  const exts = useAllExtensions();

  const items: Array<{
    id: ExtensionId;
    title: string;
    description: string;
  }> = [
    {
      id: "tekening",
      title: t("extensions.tekening.title", "Situatietekening"),
      description: t(
        "extensions.tekening.description",
        "Voegt de tab 'Situatietekening' toe — CAD-papier (A2/A3) met sonderingen op kaart, kader, schaalbalk, snap-systeem, overlays en export naar PDF.",
      ),
    },
    {
      id: "offertes",
      title: t("extensions.offertes.title", "Offertes opvragen"),
      description: t(
        "extensions.offertes.description",
        "Voegt de knop 'Offertes opvragen' toe aan de Situatietekening-ribbon (vereist de Situatietekening-extensie). Opent een dialog met de dichtsbijzijnde sondeerbedrijven + automatische mailto-offerte.",
      ),
    },
    ...CALC_REGISTRY.map((m) => ({
      id: `calc.${m.id}` as ExtensionId,
      title: moduleText(m, "name") ?? m.name,
      description: `${moduleText(m, "subtitle") ?? m.subtitle} (${moduleText(m, "norm") ?? m.norm})${m.status === "coming-soon" ? ` — ${t("extensions.comingSoon", "komt binnenkort")}` : ""}`,
    })),
  ];

  return (
    <div className="settings-section">
      <h3>{t("extensions.title", "Extensies")}</h3>
      <p style={{ fontSize: 11, lineHeight: 1.5, color: "var(--theme-dialog-content-secondary)", marginBottom: 12 }}>
        {t("extensions.intro", "Optionele modules — schakel aan wat je gebruikt. Wijzigingen zijn direct actief (geen herstart nodig).")}
      </p>
      {items.map((item) => (
        <div
          key={item.id}
          style={{
            display: "flex",
            gap: 12,
            padding: "10px 0",
            borderBottom: "1px solid var(--theme-border-subtle)",
            alignItems: "flex-start",
          }}
        >
          <label style={{ display: "flex", gap: 10, alignItems: "flex-start", flex: 1, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={exts[item.id]}
              onChange={(e) => { void setExtension(item.id, e.target.checked); }}
              style={{ marginTop: 2 }}
            />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "var(--theme-text)" }}>{item.title}</div>
              <div style={{ fontSize: 11, color: "var(--theme-dialog-content-secondary)", marginTop: 2, lineHeight: 1.4 }}>
                {item.description}
              </div>
            </div>
          </label>
        </div>
      ))}
    </div>
  );
}

// ─── About Tab ───────────────────────────────────────────────
// Open GEO Studio — naam, versie en links staan in i18n keys
// in locales/{lang}/settings.json, sectie "about".
// ─────────────────────────────────────────────────────────────
function AboutTabContent() {
  const { t } = useTranslation("settings");
  return (
    <div className="settings-section">
      <h3>{t("about.appName")}</h3>
      <div style={{ fontSize: 11, lineHeight: 1.8 }}>
        <p><strong>{t("about.version")}:</strong> {APP_VERSION}</p>
        <p><strong>{t("about.license")}:</strong> MIT</p>
        <p style={{ marginTop: 8, color: "var(--theme-dialog-content-secondary)" }}>
          {t("about.description")}
        </p>
        <p style={{ marginTop: 8 }}>
          <a
            href="https://github.com/OpenAEC-Foundation"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "var(--theme-accent)", textDecoration: "none" }}
          >
            {t("about.openaecLink")}
          </a>
          {" — "}
          <span style={{ color: "var(--theme-dialog-content-secondary)" }}>
            {t("about.builtOn")}
          </span>
        </p>
        {/* TODO: replace with the real source repo URL once the project is published. */}
        <p>
          <a
            href="https://github.com/OpenAEC-Foundation/open-geo-studio"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "var(--theme-accent)", textDecoration: "none" }}
          >
            {t("about.sourceLink")}
          </a>
        </p>
      </div>
    </div>
  );
}
