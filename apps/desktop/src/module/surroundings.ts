// Wat de lezers en jsPDF verwachten en er zonder venster niet is. In de app blijft alles van de browser. Dit gaat voor de rest.
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";

const g = globalThis as Record<string, unknown>;
// jsPDF zoekt hierin zijn globale object.
g.self ??= g;
// De overzichtskaart breekt haar aanvraag af; zonder netwerk is er niets af te breken.
g.AbortController ??= class { signal = undefined; abort() {} };
if (!g.DOMParser) {
  Object.assign(g, { DOMParser, XMLSerializer });
  const document = new DOMParser().parseFromString("<a/>", "text/xml");
  // Wat de lezers gebruiken en deze parser niet heeft.
  const element = Object.getPrototypeOf(document.documentElement) as object;
  const missing: PropertyDescriptorMap = {
    children: { get(this: Node) { return Array.from(this.childNodes).filter((node) => node.nodeType === 1); } },
    remove: { value(this: Node) { this.parentNode?.removeChild(this); } },
  };
  for (const [name, how] of Object.entries(missing)) if (!(name in element)) Object.defineProperty(element, name, how);
}

try {
  new TextDecoder("latin1");
} catch {
  // jsPDF maakt bij het laden een lezer voor de tekst in PNG-bestanden.
  const Utf8 = TextDecoder;
  g.TextDecoder = class {
    constructor(readonly encoding = "utf-8") {
      return /^(latin1|iso-8859-1)$/i.test(encoding) ? this : (new Utf8(encoding) as never);
    }
    decode(bytes: Uint8Array = new Uint8Array()) {
      return Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
    }
  };
}
