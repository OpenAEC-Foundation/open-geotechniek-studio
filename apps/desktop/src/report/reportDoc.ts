import { jsPDF, type jsPDFOptions } from "jspdf";
import { BASE_FONT } from "./reportText";
import { currentBrand } from "./reportBrand";

/** Tekens die een lettertype moet hebben om er een rapport mee te zetten. */
const NEEDED = "AZaz09.,;:()%-+=/ØÉéë²³°×·–—€";
type EmbeddedFont = { fontName: string; metadata?: { characterToGlyph?: (code: number) => number; name?: { postscriptName?: string } } };

/**
 * Een leeg rapport. Heeft de huisstijl een eigen lettertype, dan neemt dat de plaats van de standaardletter in, zodat
 * elk rapport het zonder verdere stappen gebruikt. Een lettertype dat jsPDF niet kan lezen of tekens mist, blijft weg.
 */
export function reportDoc(options: jsPDFOptions): jsPDF {
  const fonts = currentBrand().fonts;
  if (!fonts || !usable(fonts.normal)) return new jsPDF(options);
  const doc = new jsPDF(options);
  const bold = fonts.bold && usable(fonts.bold) ? fonts.bold : fonts.normal;
  for (const [style, font] of [["normal", fonts.normal], ["italic", fonts.normal], ["bold", bold], ["bolditalic", bold]] as const) add(doc, font, BASE_FONT, style);
  doc.setFont(BASE_FONT, "normal");
  return doc;
}

function add(doc: jsPDF, font: string, name: string, style: string) {
  const file = `${name}-${style}.ttf`;
  doc.addFileToVFS(file, font.slice(font.indexOf(",") + 1));
  doc.addFont(file, name, style, undefined, "Identity-H");
  // jsPDF zoekt het lettertype op deze naam terug; in de PDF hoort de echte naam van het lettertype.
  const added = doc.setFont(name, style).getFont() as EmbeddedFont;
  const { events } = doc.internal as unknown as { events: { subscribe: (topic: string, callback: () => void) => void } };
  events.subscribe("buildDocument", () => { added.fontName = added.metadata?.name?.postscriptName ?? name; });
  events.subscribe("postPutResources", () => { added.fontName = name; });
}

let checked: { font: string; ok: boolean }[] = [];
function usable(font: string): boolean {
  const known = checked.find((c) => c.font === font);
  if (known) return known.ok;
  let ok = false;
  try {
    const doc = new jsPDF();
    add(doc, font, "brand", "normal");
    const { metadata } = doc.setFont("brand", "normal").getFont() as EmbeddedFont;
    ok = !!metadata?.characterToGlyph && [...NEEDED].every((ch) => metadata.characterToGlyph!(ch.charCodeAt(0)) > 0);
  } catch { /* geen leesbaar TrueType-lettertype */ }
  checked = [...checked.slice(-3), { font, ok }];
  return ok;
}
