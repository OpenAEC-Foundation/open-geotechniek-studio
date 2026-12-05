// Vaste kleur per berekening, uit een rustig palet (zelfde berekening, zelfde kleur, in 3D, op de kaart en in IFCX).
const PALETTE = ["#2563eb", "#9333ea", "#0891b2", "#c2410c", "#4d7c0f", "#be185d", "#0f766e", "#7c3aed", "#b45309", "#1d4ed8"];
export function calcColor(calcId: string): string {
  let h = 0;
  for (let k = 0; k < calcId.length; k++) h = (h * 31 + calcId.charCodeAt(k)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
