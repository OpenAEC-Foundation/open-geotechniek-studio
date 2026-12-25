// Ondergrondgegevens per project: watervoerende pakketten (REGIS II), voxelmodel (GeoTOP), peilbuizen (BRO) en de
// grondwaterstanden die de gebruiker vastlegt. Gaat mee in het projectbestand onder `subsurface`.
import { create } from "zustand";
import { emptySubsurface, parseSubsurface, type GroundwaterLevels, type SubsurfaceData } from "./data";

interface SubsurfaceState {
  byDoc: Map<string, SubsurfaceData>;
  get: (docId: string | null) => SubsurfaceData;
  update: (docId: string, patch: Partial<SubsurfaceData>) => void;
  setGroundwater: (docId: string, patch: Partial<GroundwaterLevels>) => void;
  load: (docId: string, data: unknown) => void;
  remove: (docId: string) => void;
}

export const useSubsurfaceStore = create<SubsurfaceState>((set, get) => ({
  byDoc: new Map(),
  get: (docId) => (docId && get().byDoc.get(docId)) || emptySubsurface(),
  update: (docId, patch) => set((s) => {
    const byDoc = new Map(s.byDoc);
    byDoc.set(docId, { ...(s.byDoc.get(docId) ?? emptySubsurface()), ...patch });
    return { byDoc };
  }),
  setGroundwater: (docId, patch) => set((s) => {
    const cur = s.byDoc.get(docId) ?? emptySubsurface();
    const byDoc = new Map(s.byDoc);
    byDoc.set(docId, { ...cur, groundwater: { ...cur.groundwater, ...patch } });
    return { byDoc };
  }),
  load: (docId, data) => set((s) => { const byDoc = new Map(s.byDoc); byDoc.set(docId, parseSubsurface(data)); return { byDoc }; }),
  remove: (docId) => set((s) => { const byDoc = new Map(s.byDoc); byDoc.delete(docId); return { byDoc }; }),
}));

/** Het blok voor het projectbestand; null als er niets is opgehaald of vastgelegd. */
export function subsurfaceForProject(docId: string): SubsurfaceData | null {
  const d = useSubsurfaceStore.getState().byDoc.get(docId);
  if (!d) return null;
  const empty = !d.regis && !d.geotop && !d.wells && d.groundwater.phreaticNap === null && !d.groundwater.heads.some((h) => h !== null);
  return empty ? null : d;
}
