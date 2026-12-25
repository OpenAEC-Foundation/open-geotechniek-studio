// Waar de IFCX van het open document uit wordt gemaakt.
import { useCalculationsStore } from "../calc/framework/store";
import { useCptStore } from "../store/useCptStore";
import type { IfcxSource } from "./documentIfcx";

/** Bron voor de IFCX van het actieve document; null zonder sonderingen. */
export function activeIfcxSource(): IfcxSource | null {
  const state = useCptStore.getState();
  const doc = state.documents.find((d) => d.id === state.activeDocId);
  if (!doc) return null;
  const calculations = useCalculationsStore.getState().getList(doc.id);
  if (doc.kind === "project") return doc.cpts.size ? { id: doc.id, meta: doc.meta, cpts: [...doc.cpts.values()], calculations } : null;
  if (doc.kind === "cpt") return { id: doc.id, meta: { ...state.projectMeta, title: doc.title || doc.cpt.id }, cpts: [doc.cpt], calculations };
  return null;
}
