import i18next from "i18next";
import {decodeBoreCode,parseSoilCode} from "@bedrock-engineer/gef-parser/bore-codes";
import { calendarDate } from "./calendarDate";
import type { Bore, BoreLayer } from "./bore";

const m = (key: string, nl: string, vars?: Record<string, unknown>) =>
  i18next.t(`import:${key}`, { defaultValue: nl, ...vars }) as string;

// CUR GEF-BORE-Report 1.0.0, sections 2.2 / 2.3 and examples in section 3.
// https://publicwiki.deltares.nl/download/attachments/102204318/GEF-Bore.pdf
export function looksLikeGefBore(content: string): boolean {
  const header = content.split(/^\s*#EOH\s*=?\s*$/im)[0];
  return /^\s*#(?:REPORTCODE|PROCEDURECODE)\s*=\s*GEF-BORE(?:-Report)?\b/im.test(header);
}

function unquote(value: string): string {
  return value.trim().replace(/^['"‘’]|['"‘’]$/g, "").trim();
}

const strictGefNumber=(raw:string|undefined):number=>{
 const value=raw?.trim().replace(',', '.')??'';
 return /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(value)?Number(value):NaN;
};


export function parseGefBore(content: string, filename: string): Bore {
  if (!looksLikeGefBore(content)) throw new Error(m("gefBore.notGefBore", "Geen GEF-BORE-bestand."));
  const end = /^\s*#EOH\s*=?[^\S\r\n]*$/im.exec(content);
  if (!end) throw new Error(m("gefBore.missingEoh", "GEF-boring mist #EOH."));
  const header = new Map<string, string[]>();
  // De #EOH-regex kan tussen \r en \n beginnen; splits daarom ook op een losse \r, anders valt bij
  // Windows-regeleinden de laatste kopregel (vaak #ZID) weg.
  for (const line of content.slice(0, end.index).split(/\r\n|\r|\n/)) {
    const match = /^\s*#(\w+)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1].toUpperCase();
    header.set(key, [...(header.get(key) ?? []), match[2].trim()]);
  }
  const first = (key: string) => header.get(key)?.[0];
  const parts = (value?: string) => value?.split(",").map(v => v.trim()) ?? [];
  const text = new Map((header.get("MEASUREMENTTEXT") ?? []).map(v => { const p = parts(v); return [Number(p[0]), p[1]]; }));
  // Oudere GEF-bestanden zetten de dag voorop. De oorspronkelijke tekst blijft in de header bewaard.
  const date = (value?: string) => {
    const iso = value?.replace(/^(\d{2})-(\d{2})-(\d{4})$/, "$3-$2-$1");
    return calendarDate(iso) ? iso : undefined;
  };
  const columns = (header.get("COLUMNINFO") ?? []).map(v => {
    const p = parts(v);
    return { index: Number(p[0]) - 1, unit: p[1], label: p[2] ?? "", quantity: Number(p[3]) };
  });
  // Explicit labels resolve the inconsistent quantity-1 example in section 2.2.1.10.
  const top = columns.find(c => /bovenkant|top|upper/i.test(c.label)) ?? columns.find(c => c.quantity === 1);
  const base = columns.find(c => /onderkant|bottom|base|lower/i.test(c.label)) ?? columns.find(c => c.quantity === 2);
  if (!top || !base || top.index === base.index) throw new Error(m("gefBore.missingDepthColumns", "GEF-boring mist kolommen voor boven- en onderkant laag."));
  const factor = (unit: string) => unit === "m" ? 1 : unit === "cm" ? 0.01 : unit === "mm" ? 0.001 : NaN;
  if (!Number.isFinite(factor(top.unit)) || !Number.isFinite(factor(base.unit))) throw new Error(m("gefBore.unknownDepthUnit", "Onbekende diepte-eenheid in GEF-boring."));
  const count = Number(first("COLUMN") ?? columns.length);
  const colSep = unquote(first("COLUMNSEPARATOR") ?? ";");
  const recSep = unquote(first("RECORDSEPARATOR") ?? "!");
  const voids = new Map((header.get("COLUMNVOID") ?? []).map(v => { const p = parts(v); return [Number(p[0]) - 1, Number(p[1])]; }));
  const body = content.slice(end.index + end[0].length);
  const records = recSep ? body.split(recSep) : body.split(/\r?\n/);
  const layers: BoreLayer[] = [];
  for (const record of records) {
    if (!record.trim()) continue;
    const values = colSep ? record.trim().split(colSep) : record.trim().split(/\s+/);
    const topRaw = strictGefNumber(values[top.index]);
    const baseRaw = strictGefNumber(values[base.index]);
    const topDepth = topRaw * factor(top.unit), baseDepth = baseRaw * factor(base.unit);
    const description = unquote(values.slice(count).join(colSep).replace(/;\s*$/, ""));
    if (!values[top.index]?.trim() || !values[base.index]?.trim() || !Number.isFinite(topDepth) || !Number.isFinite(baseDepth) ||
        topDepth < 0 || baseDepth <= topDepth || topDepth < (layers[layers.length - 1]?.base_depth ?? 0) ||
        voids.get(top.index) === topRaw || voids.get(base.index) === baseRaw || !description) {
      throw new Error(m("gefBore.invalidLayer", "Ongeldige laag {{layer}} in GEF-boring: controleer diepten en grondbeschrijving.", { layer: layers.length + 1 }));
    }
    const code = description.split(";")[0].trim(),classification=parseSoilCode(code);
    layers.push({ top_depth: topDepth, base_depth: baseDepth, soil_name: decodeBoreCode(code), description, soil_code:code,
      classification:{system:"NEN5104",...classification} });
  }
  if (!layers.length) throw new Error(m("gefBore.noLayers", "GEF-boring bevat geen lagen."));
  const xy = parts(first("XYID")), z = parts(first("ZID")), project = parts(first("PROJECTID"));
  const position = xy[0] === "31000" && xy.length >= 3 && Number.isFinite(strictGefNumber(xy[1])) && Number.isFinite(strictGefNumber(xy[2]))
    ? { x_rd: strictGefNumber(xy[1]), y_rd: strictGefNumber(xy[2]), z_nap: z[0] === "31000" && z[1] && Number.isFinite(strictGefNumber(z[1])) ? strictGefNumber(z[1]) : undefined }
    : undefined;
  const checks:string[]=[];
  if(xy.length && (!position || xy[0]!=='31000'))checks.push(m("gefBore.xyNotRd", "XYID {{id}} niet als geldige RD-locatie gebruikt; bron bewaard.", { id: xy[0] }));
  if(z.length && (z[0]!=='31000'||!Number.isFinite(strictGefNumber(z[1]))))checks.push(m("gefBore.zNotNap", "ZID {{id}} niet als geldige NAP-hoogte gebruikt; bron bewaard.", { id: z[0] }));
  return {
    id: first("TESTID") || filename.replace(/\.gef$/i, ""), position,
    final_depth: layers[layers.length - 1].base_depth, layers,
    metadata: { source_file: filename, project_name: project[0], project_number: project[1],
      start_date: date(text.get(16) ?? text.get(2)), description_date: date(text.get(5)), end_date: date(text.get(19)),
      bore_method: text.get(31), description_procedure: parts(first("MEASUREMENTCODE"))[0],
      extra: {...Object.fromEntries([...header].map(([key, values]) => [key, values.join(" | ")])),"ogs:source-gef":content,...(checks.length?{"Gegevenscontrole":checks.join(" ")}:{})} },
  };
}
