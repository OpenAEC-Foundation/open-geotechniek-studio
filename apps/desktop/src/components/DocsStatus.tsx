import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCptStore } from "../store/useCptStore";
import { docsDocument } from "../utils/siteHost";
export function DocsStatus() {
  const { t } = useTranslation("common");
  const id = useCptStore(s => s.activeDocId);
  const [, refresh] = useState(0);
  useEffect(() => {
    const changed = () => refresh(n => n + 1);
    window.addEventListener("ogs:docs-changed", changed);
    return () => window.removeEventListener("ogs:docs-changed", changed);
  }, []);
  const ref = id ? docsDocument(id) : undefined;
  return ref ? <span role="status">Docs: {ref.name} · v{ref.version}{ref.readOnly ? ` · ${t("docs.readOnly")}` : ""}</span> : null;
}
