import { useCallback, useEffect, useRef, useState } from "react";
import { useDraft } from "../../openaec-kit/useDraft";
import { useTranslation } from "react-i18next";
import { IS_TAURI } from "../../utils/platform";
import { IS_PLATFORM } from "../../utils/buildMode";
import { reportBrand, type ReportBrand, type Rgb } from "../../report/reportBrand";
import { useReportBrand } from "../../report/useReportBrand";
import {
  applyStyle, chosenStyle, clearStyle, cloudLogin, cloudLogout, cloudStatus, fetchStyle, listTradeNames, openStyleFiles, openStyleFolder, styleError,
  type CloudStatus, type CompanyStyle, type TradeName,
} from "../../report/companyBrand";
import { BRAND_MODES, getBrandMode, getOwnBrand, saveOwnBrand, setBrandMode, type BrandMode } from "../../report/brandSettings";
import { logoToImage, pageToImage, readFileAsDataUrl } from "../../report/brandAssets";
import ThemedSelect from "../ThemedSelect";
import { COMPANY_CHANGED_EVENT, openCompanyProfile } from "../../sondeerbedrijf/CompanyDialog";

const rgb = (c?: Rgb) => (c ? `rgb(${c.join(",")})` : "transparent");
const toHex = (c?: Rgb) => (c ? `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}` : "#000000");
const fromHex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;

/**
 * Huisstijl van de rapporten: standaard OpenAEC, een eigen huisstijl (naam, kleuren, logo en een eigen voorblad of
 * briefpapier als PDF) of die van het bedrijf, uit de SuperCloud of uit een map. Wijzigingen zijn direct actief.
 */
export function BrandTabContent() {
  const { t } = useTranslation("settings");
  const [mode, setMode] = useState<BrandMode | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => { void getBrandMode().then(setMode); }, [version]);
  // Bedrijfsgegevens opslaan kiest de eigen huisstijl: neem dat hier over.
  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener(COMPANY_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(COMPANY_CHANGED_EVENT, refresh);
  }, []);
  const choose = (m: BrandMode) => { setMode(m); void setBrandMode(m); };
  const label: Record<BrandMode, [string, string]> = {
    standaard: [t("brand.modeStandard", "Standaard OpenAEC"), t("brand.modeStandardHint", "De vaste OpenAEC-stijl.")],
    eigen: [t("brand.modeOwn", "Eigen huisstijl"), t("brand.modeOwnHint", "Naam, kleuren en logo, met je eigen voorblad en briefpapier als PDF.")],
    bedrijf: [t("brand.modeCompany"), t("brand.modeCompanyHint")],
  };
  return (
    <div className="settings-section brand-tab">
      <h3>{t("brand.title", "Huisstijl")}</h3>
      <p className="settings-description" style={{ marginBottom: 10 }}>{t("brand.introModes", "Voorblad, kop en voet van de rapporten volgen de gekozen huisstijl.")}</p>
      <div className="settings-row">
        <span className="settings-label">{t("brand.company", "Bedrijfsgegevens")}<small className="settings-description">{t("brand.companyHint", "Naam, logo, kleur en contactgegevens in één scherm; wordt de eigen huisstijl.")}</small></span>
        <button className="settings-btn settings-btn-secondary" onClick={openCompanyProfile}>{t("brand.companyOpen", "Invullen…")}</button>
      </div>
      <div className="brand-modes" role="radiogroup" aria-label={t("brand.title", "Huisstijl")}>
        {BRAND_MODES.map((m) => (
          <label key={m} className={`brand-mode${mode === m ? " active" : ""}`}>
            <input type="radio" name="brand-mode" checked={mode === m} onChange={() => choose(m)} />
            <span><b>{label[m][0]}</b><small>{label[m][1]}</small></span>
          </label>
        ))}
      </div>
      {mode === "eigen" && <OwnBrandForm key={version} />}
      {mode === "bedrijf" && <CompanySection />}
      <BrandPreview />
    </div>
  );
}

function BrandText({ name, value, placeholder, onCommit }: { name: string; value: string; placeholder: string; onCommit: (value: string) => void }) {
  const field = useDraft({ of: name, shown: value, commit: onCommit });
  return <input className="settings-input brand-text" placeholder={placeholder} {...field} />;
}

/** Formulier voor de eigen huisstijl; teksten worden bewaard bij het verlaten van het veld. */
function OwnBrandForm() {
  const { t } = useTranslation("settings");
  const [own, setOwn] = useState<Partial<ReportBrand> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef<Partial<ReportBrand>>({});
  useEffect(() => { void getOwnBrand().then((b) => { latest.current = b; setOwn(b); }); }, []);
  if (!own) return null;

  const save = (patch: Partial<ReportBrand>) => {
    const next = { ...latest.current, ...patch };
    latest.current = next; setOwn(next);
    void saveOwnBrand(next);
  };
  const upload = (key: "logoDataUrl" | "logoOnDarkDataUrl" | "coverImage" | "pageImage", accept: string) => {
    const input = document.createElement("input");
    input.type = "file"; input.accept = accept;
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setBusy(key); setError(null);
      try {
        const raw = await readFileAsDataUrl(file);
        save({ [key]: key.startsWith("logo") ? await logoToImage(raw) : await pageToImage(raw) });
      } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(null); }
    };
    input.click();
  };
  const text = (key: "organization" | "tagline" | "website" | "contact", labelText: string, placeholder: string) => (
    <div className="settings-row">
      <span className="settings-label">{labelText}</span>
      <BrandText name={key} value={own[key] ?? ""} placeholder={placeholder} onCommit={value => save({ [key]: value })} />
    </div>
  );
  const color = (key: "accent" | "secondary" | "dark", labelText: string, fallback: Rgb) => (
    <label className="brand-color">
      <input type="color" value={toHex(own[key] ?? fallback)} onChange={(e) => save({ [key]: fromHex(e.target.value) })} />
      {labelText}
    </label>
  );
  const file = (key: "logoDataUrl" | "logoOnDarkDataUrl" | "coverImage" | "pageImage", labelText: string, hint: string, accept: string) => (
    <div className="settings-row brand-file">
      <span className="settings-label">{labelText}<small className="settings-description">{hint}</small></span>
      <span className="brand-inline">
        {own[key] && <img className={key.startsWith("logo") ? "brand-thumb" : "brand-thumb page"} src={own[key]} alt="" />}
        <button className="settings-btn settings-btn-secondary" disabled={!!busy} onClick={() => upload(key, accept)}>
          {busy === key ? t("brand.processing", "Verwerken…") : t("brand.chooseFile", "Kies bestand")}
        </button>
        {own[key] && <button className="settings-btn settings-btn-secondary" onClick={() => save({ [key]: undefined })}>{t("brand.remove", "Verwijderen")}</button>}
      </span>
    </div>
  );

  return (
    <div className="brand-own">
      {text("organization", t("brand.name", "Naam"), "Ingenieursbureau …")}
      {text("tagline", t("brand.tagline", "Ondertitel"), "")}
      {text("website", t("brand.website", "Website"), "www.…")}
      {text("contact", t("brand.contact", "Contactregel"), t("brand.contactPlaceholder", "Adres · telefoon · e-mail · KvK"))}
      <div className="settings-row">
        <span className="settings-label">{t("brand.colors", "Kleuren")}</span>
        <span className="brand-inline">
          {color("accent", t("brand.primary", "hoofd"), [217, 119, 6])}
          {color("secondary", t("brand.secondary", "tweede"), [245, 158, 11])}
          {color("dark", t("brand.dark", "donker vlak"), [54, 54, 62])}
        </span>
      </div>
      {file("logoDataUrl", t("brand.logo", "Logo"), t("brand.logoHint", "PNG, JPEG of SVG; voor een lichte achtergrond"), "image/png,image/jpeg,image/svg+xml")}
      {file("logoOnDarkDataUrl", t("brand.logoDark", "Logo op donker"), t("brand.logoDarkHint", "optioneel; wit of licht logo voor het voorblad"), "image/png,image/jpeg,image/svg+xml")}
      {file("coverImage", t("brand.cover", "Eigen voorblad"), t("brand.coverHint", "PDF (eerste pagina) of afbeelding op A4; titel en projectgegevens komen erop"), "application/pdf,image/png,image/jpeg")}
      {file("pageImage", t("brand.stationery", "Briefpapier"), t("brand.stationeryHint", "PDF of afbeelding op A4 als achtergrond van de vervolgpagina's"), "application/pdf,image/png,image/jpeg")}
      {error && <p className="settings-description brand-error" role="alert">{error}</p>}
    </div>
  );
}

/** De huisstijl van het bedrijf kiezen: uit een omgeving van de SuperCloud of uit een map met `brand.yaml`. */
function CompanySection() {
  const { t } = useTranslation("settings");
  const [style, setStyle] = useState<CompanyStyle | null>(null);
  const [status, setStatus] = useState<CloudStatus>({ ingelogd: false, omgevingen: [] });
  const [host, setHost] = useState("");
  const [name, setName] = useState("");
  const [names, setNames] = useState<TradeName[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const folderInput = useRef<HTMLInputElement | null>(null);

  const run = useCallback(async (label: string, job: () => Promise<void>) => {
    setBusy(label); setError(null);
    try { await job(); } catch (e) { setError(String(e instanceof Error ? e.message : e)); } finally { setBusy(null); }
  }, []);
  const use = async (next: CompanyStyle) => { setStyle(next); await applyStyle(next); };

  useEffect(() => {
    if (IS_PLATFORM) return;
    void run("start", async () => {
      const [chosen, account] = await Promise.all([chosenStyle(), cloudStatus()]);
      setStyle(chosen); setStatus(account);
      const cloud = chosen?.summary.origin === "cloud" ? chosen.summary : null;
      setHost(cloud?.host ?? account.omgevingen[0]?.host ?? "");
      setName(cloud?.tradeName ?? "");
    });
  }, [run]);

  useEffect(() => {
    setNames([]);
    if (status.ingelogd && host) void run("namen", async () => setNames((await listTradeNames(host)).filter((n) => n.actief)));
  }, [status.ingelogd, host, run]);

  if (IS_PLATFORM) return <p className="settings-description">{t("brand.desktopOnly")}</p>;

  const chooseFolder = () => run("map", async () => {
    if (!IS_TAURI) { folderInput.current?.click(); return; }
    const { open } = await import("@tauri-apps/plugin-dialog");
    const path = await open({ title: t("brand.folderTitle"), filters: [{ name: "brand.yaml", extensions: ["yaml", "yml"] }] });
    if (typeof path === "string") await use(await openStyleFolder(path));
  });
  // De browser geeft een hele map; daarna mag dezelfde map opnieuw gekozen worden.
  const folderChosen = (input: HTMLInputElement) => run("map", async () => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (files.length) await use(await openStyleFiles(files));
  });

  return (
    <div className="brand-cloud">
      <div className="settings-row">
        <span className="settings-label">{t("brand.folder")}<small className="settings-description">{t("brand.folderHint")}</small></span>
        <button className="settings-btn settings-btn-secondary" disabled={!!busy} onClick={chooseFolder}>{t(IS_TAURI ? "brand.chooseFolder" : "brand.chooseFolderBrowser")}</button>
        {!IS_TAURI && <input ref={(el) => { folderInput.current = el; el?.setAttribute("webkitdirectory", ""); }} type="file" multiple hidden aria-label={t("brand.chooseFolderBrowser")} onChange={(e) => folderChosen(e.currentTarget)} />}
      </div>
      {!IS_TAURI && <p className="settings-description">{t("brand.cloudDesktopOnly")}</p>}
      {IS_TAURI && <div className="settings-row">
        <span className="settings-label">{t("brand.account", "OpenAEC-account")}<small className="settings-description">{t("brand.accountHint")}</small></span>
        {status.ingelogd ? (
          <span className="brand-inline">
            <span className="settings-description">{status.email ?? status.naam ?? t("brand.loggedIn", "ingelogd")}</span>
            <button className="settings-btn settings-btn-secondary" disabled={!!busy} onClick={() => run("afmelden", async () => { await cloudLogout(); setStatus(await cloudStatus()); })}>
              {t("brand.logout", "Afmelden")}
            </button>
          </span>
        ) : (
          <button className="settings-btn settings-btn-primary" disabled={!!busy} onClick={() => run("inloggen", async () => { const s = await cloudLogin(); setStatus(s); setHost((h) => h || (s.omgevingen[0]?.host ?? "")); })}>
            {busy === "inloggen" ? t("brand.waiting", "Wacht op de browser…") : t("brand.login", "Inloggen met OpenAEC")}
          </button>
        )}
      </div>}
      {status.ingelogd && (
        <div className="settings-row">
          <span className="settings-label">{t("brand.environment", "Omgeving")}</span>
          {status.omgevingen.length ? (
            <ThemedSelect
              value={host}
              options={status.omgevingen.map((o) => ({ value: o.host, label: o.soort ? `${o.host} (${o.soort})` : o.host }))}
              onChange={(v) => { setHost(v); setName(""); }}
              style={{ width: 260 }}
            />
          ) : <span className="settings-description">{t("brand.noEnvironments", "Dit account heeft geen omgevingen.")}</span>}
        </div>
      )}
      {status.ingelogd && host && (
        <>
          <div className="settings-row">
            <span className="settings-label">{t("brand.tradeName", "Handelsnaam")}</span>
            <ThemedSelect
              value={name}
              options={[{ value: "", label: t("brand.defaultTradeName", "standaard") }, ...names.map((n) => ({ value: n.naam, label: n.standaard ? `${n.naam} (${t("brand.defaultTradeName", "standaard")})` : n.naam }))]}
              onChange={setName}
              style={{ width: 260 }}
            />
          </div>
          <div className="settings-row">
            <span className="settings-label" />
            <button className="settings-btn settings-btn-primary" disabled={!!busy} onClick={() => run("ophalen", async () => use(await fetchStyle(host, name || null, true)))}>
              {busy === "ophalen" ? t("brand.fetching", "Ophalen…") : t("brand.fetch", "Huisstijl ophalen")}
            </button>
          </div>
        </>
      )}
      {style && (
        <div className="settings-row">
          <span className="settings-label">{style.summary.brand}<small className="settings-description">{t(IS_TAURI ? "brand.sharedHint" : "brand.browserHint")}{style.summary.updated && ` ${t("brand.updated", "bijgewerkt")} ${style.summary.updated.slice(0, 16)}`}</small></span>
          <button className="settings-btn settings-btn-secondary" disabled={!!busy} onClick={() => run("wissen", async () => { await clearStyle(); setStyle(null); reportBrand.getState().reset(); })}>{t("brand.useOpenAec")}</button>
        </div>
      )}
      {[...(style?.summary.warnings ?? []), ...(style?.summary.skipped ?? [])].map((w) => <p key={w} className="settings-description">⚠ {w}</p>)}
      {error && <p className="settings-description brand-error" role="alert">{t(`brand.${styleError(error)}`)}</p>}
    </div>
  );
}

/** Zo ziet de huidige rapporthuisstijl eruit. */
function BrandPreview() {
  const { t } = useTranslation("settings");
  const brand = useReportBrand((s) => s.brand);
  const source = useReportBrand((s) => s.source);
  const logo = brand.logoOnDarkDataUrl ?? brand.logoDataUrl;
  return (
    <>
      <h3 style={{ marginTop: 16 }}>{t("brand.current", "Huidige rapporthuisstijl")}</h3>
      <div className="brand-preview-row">
        {brand.coverImage ? <img className="brand-cover-thumb" src={brand.coverImage} alt="" /> : (
          <div className="brand-preview" style={{ background: brand.dark ? rgb(brand.dark) : "#36363e" }}>
            {logo && <img src={logo} alt="" />}
            <span style={{ color: rgb(brand.accent) }}>{brand.organization}</span>
            <span className="brand-swatches">
              <i style={{ background: rgb(brand.accent) }} />
              {brand.secondary && <i style={{ background: rgb(brand.secondary) }} />}
            </span>
          </div>
        )}
        {brand.pageImage && <img className="brand-cover-thumb" src={brand.pageImage} alt="" />}
      </div>
      <p className="settings-description">
        {t("brand.source", "Bron")}: {source}
      </p>
      {brand.contact && <p className="settings-description">{brand.contact}</p>}
    </>
  );
}
