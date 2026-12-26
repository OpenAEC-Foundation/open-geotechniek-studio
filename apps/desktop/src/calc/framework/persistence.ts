// apps/desktop/src/calc/framework/persistence.ts
import type { CalculationInstance } from "./types";
import { parsePlacement } from "../../placement/types";

/** Snake_case JSON-vorm zoals opgeslagen in .ifcgeo */
interface CalculationIfcx {
  id: string;
  module_id: string;
  name: string;
  input: unknown;
  created_at: string;
  updated_at: string;
  cpt_refs?: string[];
  bore_refs?: string[];
  placement?: unknown;
}

export function toIfcxArray(list: CalculationInstance[]): CalculationIfcx[] {
  return list.map((c) => {
    const out: CalculationIfcx = {
      ...c.unknownFields,
      id: c.id,
      module_id: c.moduleId,
      name: c.name,
      input: c.input,
      created_at: c.createdAt,
      updated_at: c.updatedAt,
    };
    if (c.cptRefs && c.cptRefs.length > 0) out.cpt_refs = c.cptRefs;
    if (c.boreRefs && c.boreRefs.length > 0) out.bore_refs = c.boreRefs;
    if (c.placement) out.placement = c.placement;
    return out;
  });
}

const readable = (item: unknown): item is Record<string, unknown> & { id: string; module_id: string; name: string } => {
  const r = item as Record<string, unknown> | null;
  return typeof r === "object" && typeof r?.id === "string" && typeof r.module_id === "string" && typeof r.name === "string";
};

/** Wat `fromIfcxArray` overslaat: dat blijft in het bestand staan. */
export const unreadCalculations = (raw: unknown): unknown[] => (Array.isArray(raw) ? raw.filter((item) => !readable(item)) : []);

export function fromIfcxArray(raw: unknown): CalculationInstance[] {
  if (!Array.isArray(raw)) return [];
  const out: CalculationInstance[] = [];
  for (const item of raw) {
    if (!readable(item)) continue;
    const r = item;
    const { id: _id, module_id: _module, name: _name, input: _input, created_at: _created, updated_at: _updated, cpt_refs: _cpts, bore_refs: _bores, placement: rawPlacement, ...unknownFields } = r;
    const placement = parsePlacement(rawPlacement);
    // Een plaatsing die deze versie niet kan lezen blijft in het bestand staan.
    if (rawPlacement !== undefined && !placement) unknownFields.placement = rawPlacement;
    out.push({
      ...(Object.keys(unknownFields).length ? { unknownFields } : {}),
      id: r.id,
      moduleId: r.module_id,
      name: r.name,
      input: r.input ?? {},
      createdAt: typeof r.created_at === "string" ? r.created_at : new Date().toISOString(),
      updatedAt: typeof r.updated_at === "string" ? r.updated_at : new Date().toISOString(),
      cptRefs: Array.isArray(r.cpt_refs) ? (r.cpt_refs as string[]) : undefined,
      boreRefs: Array.isArray(r.bore_refs) ? (r.bore_refs as string[]) : undefined,
      ...(placement ? { placement } : {}),
    });
  }
  return out;
}
