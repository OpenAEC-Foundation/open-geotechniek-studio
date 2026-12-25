import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useCptStore } from "../store/useCptStore";
import { closeDocument } from "../module/screen";
import "./DocumentBar.css";
import { OaIcon } from "./icons/oaIcon";

interface DocumentBarProps {
  /** Optional handler for the "+" button — wired by App.tsx to open Backstage. */
  onOpenClick?: () => void;
}

export default function DocumentBar({ onOpenClick }: DocumentBarProps) {
  const { t } = useTranslation("common");
  const documents = useCptStore((s) => s.documents);
  const activeDocId = useCptStore((s) => s.activeDocId);
  const setActiveDoc = useCptStore((s) => s.setActiveDoc);

  const barRef = useRef<HTMLDivElement>(null);
  // Het actieve tabblad blijft in beeld, ook bij veel open documenten.
  useEffect(() => {
    barRef.current?.querySelector(".document-tab.active")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [activeDocId, documents.length]);

  return (
    <div className="document-bar" ref={barRef} onWheel={(e) => { if (e.deltaY) e.currentTarget.scrollLeft += e.deltaY; }}>
      <div className="document-tabs">
        {documents.map((doc) => {
          const active = doc.id === activeDocId;
          return (
            <button
              key={doc.id}
              type="button"
              className={`document-tab${active ? " active" : ""}`}
              onClick={() => setActiveDoc(doc.id)}
              title={doc.path ?? doc.title}
            >
              <span className="document-tab-icon">
                <OaIcon id={doc.kind === "project" ? "file.type-project" : "file.type-other"} />
              </span>
              <span className="document-tab-title">{doc.title}{doc.unsaved ? " *" : ""}</span>
              <span
                className="document-tab-close"
                role="button"
                tabIndex={-1}
                aria-label={t("close")}
                onClick={(e) => {
                  e.stopPropagation();
                  void closeDocument(doc.id);
                }}
              >
                <OaIcon id="document.close" />
              </span>
            </button>
          );
        })}
        {onOpenClick && (
          <button
            type="button"
            className="document-tab document-tab-add"
            onClick={onOpenClick}
            title={t("open")}
            aria-label={t("open")}
          >
            <OaIcon id="file.open" />
          </button>
        )}
      </div>
    </div>
  );
}
