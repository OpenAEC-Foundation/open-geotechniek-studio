// Wat voor bestand is dit? Eén beslissing voor het openen in de app (openContentByFilename) en
// het inlezen in de headless kern, zodat beide hetzelfde bestand op dezelfde manier lezen.
import { looksLikeGefBore, parseGefBore } from "./gefBoreParser";
import { looksLikeBoringXml, parseBhrgtXml, type Bore } from "./bore";
import { looksLikeGwpXml } from "./gwp";
import { isProjectFile, readJson } from "./projectFile";
import { looksLikeGefDissipation } from "../dissipatie/gefDissipation";

/**
 * - `bore`: GEF-BORE of BRO BHR-(GT-)XML (boorstaat)
 * - `gwp`: BRO GMW-XML (grondwaterput)
 * - `project`: projectbestand (.ifcgeo/.ifcgis/.ifcx met projectgegevens)
 * - `dissipation`: GEF met een dissipatietest (hoort bij een sondering)
 * - `cpt`: sondering(en): GEF, BRO CPT-XML (één of meer) of een CPT-snapshot (.ifcgeo/.json)
 */
export type SourceKind = "bore" | "gwp" | "project" | "dissipation" | "cpt";

export function classifySource(content: string, filename: string): SourceKind {
  if (looksLikeGefBore(content)) return "bore";
  const lower = filename.toLowerCase();
  if (lower.endsWith(".xml")) {
    // Eerste 4 KB: GMW (grondwaterput) eerst, dan boring; anders een CPT.
    const head = content.slice(0, 4096);
    if (looksLikeGwpXml(head)) return "gwp";
    if (looksLikeBoringXml(head)) return "bore";
  }
  if (/\.(ifcgeo|ifcgis|ifcx)$/i.test(filename)) {
    if (/\.(ifcgis|ifcx)$/i.test(filename) || isProjectFile(readJson(content))) return "project";
  }
  if (looksLikeGefDissipation(content)) return "dissipation";
  return "cpt";
}

/** Een boring uit GEF-BORE of BRO BHR-(GT-)XML. */
export function parseBoreSource(content: string, filename: string): Bore {
  return looksLikeGefBore(content) ? parseGefBore(content, filename) : parseBhrgtXml(content, filename);
}
