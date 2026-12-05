// XML-lezer voor Node. De XML-parsers van de app (BRO CPT-XML, BHR-GT, GMW, BRO-zoekresultaten)
// gebruiken DOMParser, dat Node niet heeft. Deze module zet een DOMParser op basis van @xmldom/xmldom
// klaar, met het gedrag van de browser waar de parsers op rekenen: een fout geeft een document met
// <parsererror> in plaats van een exception, en querySelector voor een enkele elementnaam.
// Alleen in de Node-build (build-core.mjs: "ogs:dom"); de browser heeft een eigen DOMParser.
import { DOMParser as XmlDomParser } from "@xmldom/xmldom";

type Node0 = { getElementsByTagName(name: string): ArrayLike<unknown> };
const g = globalThis as Record<string, unknown>;

function addQuerySelector(proto: object | undefined) {
  if (!proto || "querySelector" in proto) return;
  // Alleen een enkele elementnaam ("parsererror"); meer gebruiken de parsers van de app niet.
  Object.defineProperty(proto, "querySelector", {
    configurable: true,
    value(this: Node0, selector: string) {
      if (!/^[\w:-]+$/.test(selector)) throw new Error(`querySelector("${selector}") is not supported headless`);
      return (this.getElementsByTagName(selector)[0] as unknown) ?? null;
    },
  });
  Object.defineProperty(proto, "querySelectorAll", {
    configurable: true,
    value(this: Node0, selector: string) {
      if (!/^[\w:-]+$/.test(selector)) throw new Error(`querySelectorAll("${selector}") is not supported headless`);
      return Array.from(this.getElementsByTagName(selector));
    },
  });
}

class HeadlessDOMParser {
  parseFromString(text: string, type: string) {
    let problem: string | null = null;
    const parser = new XmlDomParser({ onError: (level: string, message: string) => { if (level !== "warning" && !problem) problem = message; } });
    let doc: ReturnType<XmlDomParser["parseFromString"]> | null = null;
    try { doc = parser.parseFromString(text, type === "text/xml" || type === "application/xml" ? "text/xml" : (type as "text/xml")); }
    catch (e) { problem ??= e instanceof Error ? e.message : String(e); }
    if (problem || !doc?.documentElement) {
      const err = new XmlDomParser().parseFromString("<parsererror/>", "text/xml");
      err.documentElement!.appendChild(err.createTextNode(problem ?? "XML parse error"));
      doc = err;
    }
    addQuerySelector(Object.getPrototypeOf(doc));
    addQuerySelector(Object.getPrototypeOf(doc.documentElement));
    return doc;
  }
}

if (typeof g.DOMParser === "undefined") g.DOMParser = HeadlessDOMParser;
