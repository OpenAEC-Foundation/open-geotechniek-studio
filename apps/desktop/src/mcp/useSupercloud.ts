import { useEffect } from "react";
import i18next from "i18next";
import { IS_PLATFORM } from "../utils/buildMode";
import { bindDocsDocument, readDocsFile, siteHost, type SiteHost } from "../utils/siteHost";
import { openContentByFilename, useCptStore } from "../store/useCptStore";
import { registerSiteAppTools } from "./siteAppTools";

const initial = new WeakMap<SiteHost, Map<string, Promise<void>>>();
function openInitialFile(host: SiteHost) {
  if (!host.initialFileId) return Promise.resolve();
  const fileId = host.initialFileId;
  let requests = initial.get(host);
  if (!requests) { requests = new Map(); initial.set(host, requests); }
  let request = requests.get(fileId);
  if (!request) {
    request = (async () => {
      const file = await readDocsFile(host, fileId);
      if (siteHost() !== host) return;
      if (!await openContentByFilename(file.text, file.name, undefined, file.diagnostics)) throw new Error(i18next.t("common:docs.unsupported"));
      const id = useCptStore.getState().activeDocId;
      if (id && file.docs) bindDocsDocument(id, file.docs, host);
    })();
    requests.set(fileId, request);
    void request.catch(() => { requests.delete(fileId); });
  }
  return request;
}
export function useSupercloud(changeView: (view: string) => void, changeTheme: (theme: string) => void) {
  useEffect(() => {
    let active = true;
    const apply = () => {
      const host = siteHost();
      if (!host) return;
      if (host.taal) void i18next.changeLanguage(host.taal);
      if (host.thema) changeTheme(host.thema);
      void openInitialFile(host).catch(error => { if (active) window.alert(i18next.t("common:docs.openFailed", { error: String(error) })); });
    };
    const preferences = () => {
      const host = siteHost();
      if (host?.taal) void i18next.changeLanguage(host.taal);
      if (host?.thema) changeTheme(host.thema);
    };
    const stopTools = IS_PLATFORM ? registerSiteAppTools(changeView) : undefined;
    const preventNavigation = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (IS_PLATFORM && link && !link.hasAttribute("download") && !link.getAttribute("href")?.startsWith("#")) {
        event.preventDefault(); event.stopImmediatePropagation();
      }
    };
    apply();
    window.addEventListener("openaec-host-ready", apply);
    window.addEventListener("openaec-host-preferences", preferences);
    document.addEventListener("click", preventNavigation, true);
    return () => {
      active = false; stopTools?.();
      window.removeEventListener("openaec-host-ready", apply);
      window.removeEventListener("openaec-host-preferences", preferences);
      document.removeEventListener("click", preventNavigation, true);
    };
  }, [changeView, changeTheme]);
}
