// Parity of the file readers and writers of the headless core with the app.
//
// The app reads BRO XML with the DOMParser of the webview (here: jsdom); the headless core reads the
// same files in Node with its own XML reader (packages/core/src/dom-node.ts). This test reads fixed
// files the way the app does and pins the outcome in packages/core/test/file-parity.json;
// packages/core/test.mjs reads the same files through the built package and compares.
// After an intended change of a reader: UPDATE_PARITY=1 npx vitest run src/types/fileParity.test.ts
import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseBroCptXmlMany } from "./broCptParser";
import { parseBhrgtXml } from "./bore";
import { parseGefBore } from "./gefBoreParser";
import { parseGef } from "./gefParser";
import { classifySource } from "./sourceKind";
import { cptCsv, cptsGeoJson } from "../utils/cptExport";

/** Same fingerprint as coreParity.test.ts and packages/core/test.mjs. */
function digest(value: unknown): string {
  const text = JSON.stringify(value, (_k, v) => (typeof v === "number" ? Number(v.toPrecision(8)) : v));
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${h.toString(16).padStart(8, "0")}-${text.length}`;
}

const ROOT = resolve(__dirname, "../../../..");
const PARITY = resolve(ROOT, "packages/core/test/file-parity.json");
// Regeleinden gelijk trekken: een checkout met autocrlf mag de vingerafdrukken niet veranderen.
const text = (path: string, enc: BufferEncoding = "utf8") => readFileSync(resolve(ROOT, path), enc).replace(/\r\n/g, "\n");
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

const BHR_XML = text("tests/fixtures/bore/bhr-gt.xml");
const GEF_BORE = text("tests/fixtures/bore/gef-bore.gef");

function cases() {
  const bro = text("tests/fixtures/bro/bedrock-example.xml");
  const diss = text("apps/desktop/src/dissipatie/__fixtures__/sondering-met-dissipatie.xml");
  const gefs = ["121882_1.gef", "121882_2.gef"].map((n) => parseGef(text(`apps/desktop/src/calc/modules/pile-bearing-capacity/__fixtures__/${n}`, "latin1"), n));
  return {
    "bro-cpt-xml": digest(plain(parseBroCptXmlMany(bro, "bedrock-example.xml"))),
    "bro-cpt-xml-dissipation": digest(plain(parseBroCptXmlMany(diss, "sondering-met-dissipatie.xml"))),
    "bhr-gt-xml": digest(plain(parseBhrgtXml(BHR_XML, "b.xml"))),
    "gef-bore": digest(plain(parseGefBore(GEF_BORE, "boring.gef"))),
    "csv": digest(gefs.map(cptCsv)),
    "geojson": digest(plain(cptsGeoJson(gefs))),
    "kinds": [classifySource(bro, "a.xml"), classifySource(BHR_XML, "b.xml"), classifySource(GEF_BORE, "b.gef"), classifySource(text("apps/desktop/src/dissipatie/__fixtures__/dissipatietest.gef", "latin1"), "d.gef")],
  };
}

describe("parity of the headless file readers with the app", () => {
  it("matches packages/core/test/file-parity.json", () => {
    const computed = cases();
    if (process.env.UPDATE_PARITY) writeFileSync(PARITY, JSON.stringify(computed, null, 1) + "\n");
    expect(computed).toEqual(JSON.parse(readFileSync(PARITY, "utf8")));
  });
});
