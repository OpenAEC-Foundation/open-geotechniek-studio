// ogs: command line for the headless core.
import fs from "node:fs";
import path from "node:path";
import {
  version,
  listModules,
  moduleSchema,
  defaultInput,
  compute,
  report,
  cptReport,
  cptLayers,
  parseCpts,
  parseBore,
  decodeSource,
  migrateInput,
  MODULE_IDS,
  OPERATIONS,
  runOperation,
} from "./index";

const OPS = OPERATIONS.map((o) => `  ${o.cli}`).join("\n");

const HELP = `ogs ${version} - Open Geotechniek Studio, headless (Beta release)

Calculation modules:
  ogs modules [--lang en] [--json]
  ogs schema <module> [--lang en] [-o schema.json]
  ogs default <module> [--cpt a.gef] [-o input.json]
  ogs compute <module> input.json [--cpt a.gef ...] [--project project.json] [--calcs calcs.json] [--lang en] [--strict] [-o result.json]
  ogs report <module> input.json -o report.pdf [--cpt a.gef ...] [--project project.json] [--calcs calcs.json] [--lang en] [--brand brand.json]

CPTs, bores and reports:
  ogs parse a.gef [-o cpt.json]                CPT snapshot (GEF, BRO CPT XML, snapshot)
  ogs cpt-report a.gef [b.xml ...] -o report.pdf [--bore b.xml ...] [--project project.json] [--sondeerrapport]
                 [--sections sections.json] [--company profile.json] [--brand brand.json] [--basemap] [--lang en]
${OPS}

Generic:
  ogs ops                                      list the operations (HTTP path, MCP tool)
  ogs call <operation> [args.json|-] [-o out]  run an operation with JSON arguments (as HTTP/MCP)
  ogs serve                                    HTTP API (PORT, OGS_HOST, OGS_API_TOKEN)
  ogs mcp                                      MCP server on stdio
  ogs version

input.json is the module input, or a stored calculation {moduleId, inputVersion, input, cpts}.
--cpt and file arguments take GEF, BRO CPT XML or CPT JSON snapshots; --bore GEF-BORE or BHR-GT XML;
--calc a stored calculation {moduleId, name?, id?, input, placement?}. '-' as input file reads stdin.
A project file is the .ifcgeo the app saves (also .ifcgis/.ifcx).
Modules: ${MODULE_IDS.join(", ")}`;

const REPEAT = ["cpt", "bore", "calc"];
const VALUED = ["manual", "changes", "lang", "project", "calcs", "to", "supplement", "by", "settings", "config", "kind", "part", "title", "client", "location", "number", "author", "date", "company", "brand", "sections", "today", "bearing-qc", "bearing-thickness"];
interface Args { _: string[]; list: Record<string, string[]>; flags: Record<string, string | true> }
function parseArgs(argv: string[]): Args {
  const out: Args = { _: [], list: { cpt: [], bore: [], calc: [] }, flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-o" || a === "--out") { out.flags.out = argv[++i]; continue; }
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=", 2);
      const value = v ?? (REPEAT.includes(k) || VALUED.includes(k) ? argv[++i] : undefined);
      if (REPEAT.includes(k)) { if (value === undefined) throw new Error(`--${k} needs a file`); out.list[k].push(value); }
      else out.flags[k] = value ?? true;
      continue;
    }
    out._.push(a);
  }
  return out;
}

const readText = (file: string) => (file === "-" ? fs.readFileSync(0, "utf8") : decodeSource(new Uint8Array(fs.readFileSync(file))).text);
const readJson = (file: string) => JSON.parse(readText(file));
const source = (file: string) => ({ content: readText(file), filename: path.basename(file) });
/** CPTs in a file: GEF, BRO CPT XML (one or more), or JSON (a snapshot, {cpt}, {cpts} or a list). */
function readCpts(file: string) {
  const text = readText(file);
  if (/\.json$/i.test(file) && !/^#GEFID/m.test(text)) {
    const v = JSON.parse(text);
    return Array.isArray(v) ? v : Array.isArray(v.cpts) ? v.cpts : [v.cpt ?? v];
  }
  return parseCpts(text, path.basename(file));
}
const str = (flags: Args["flags"], key: string) => (typeof flags[key] === "string" ? (flags[key] as string) : undefined);

function output(flags: Args["flags"], data: string | Uint8Array) {
  const out = str(flags, "out");
  if (out) { fs.writeFileSync(out, data); process.stderr.write(`Written: ${out}\n`); }
  else if (typeof data === "string") process.stdout.write(data.endsWith("\n") ? data : data + "\n");
  else throw new Error("A binary file needs -o <file>");
}
const outputJson = (flags: Args["flags"], value: unknown) => output(flags, JSON.stringify(value, null, 2));

/** Writes the files of an operation: one file to -o <file> (or stdout when text), several into -o <dir>. */
function writeFiles(flags: Args["flags"], files: Array<{ filename: string; text?: string; bytes?: Uint8Array; warnings?: string[] }>, meta?: unknown) {
  const out = str(flags, "out");
  for (const f of files) for (const w of f.warnings ?? []) process.stderr.write(`${f.filename}: ${w}\n`);
  if (files.length === 1 && out && !(fs.existsSync(out) && fs.statSync(out).isDirectory()) && /\.[a-z0-9]+$/i.test(out)) {
    output(flags, files[0].bytes ?? files[0].text ?? "");
  } else if (out) {
    fs.mkdirSync(out, { recursive: true });
    for (const f of files) { const p = path.join(out, f.filename); fs.writeFileSync(p, f.bytes ?? f.text ?? ""); process.stderr.write(`Written: ${p}\n`); }
  } else if (files.length === 1 && files[0].text !== undefined) {
    process.stdout.write(files[0].text.endsWith("\n") ? files[0].text : files[0].text + "\n");
  } else throw new Error("Give -o <dir> for these files");
  if (meta && typeof meta === "object" && Object.keys(meta).length) process.stderr.write(JSON.stringify(meta, null, 2) + "\n");
}

async function runOp(flags: Args["flags"], name: string, args: Record<string, unknown>): Promise<number> {
  const out = await runOperation(name, args);
  if ("json" in out) { outputJson(flags, out.json); return 0; }
  if ("file" in out) { writeFiles(flags, [out.file], out.meta); return 0; }
  // No files (e.g. BRO-XML check, or every CPT stopped by missing data): the report is the answer.
  if (!out.files.length) { outputJson(flags, out.meta ?? {}); return args.checkOnly ? 0 : 2; }
  writeFiles(flags, out.files, out.meta);
  return 0;
}

function projectMetaFlags(flags: Args["flags"]) {
  const meta: Record<string, string> = {};
  for (const [flag, key] of [["title", "title"], ["client", "client"], ["location", "location"], ["number", "project_number"], ["author", "author"], ["date", "date"]] as const)
    if (typeof flags[flag] === "string") meta[key] = flags[flag] as string;
  return meta;
}

async function project(a: Args): Promise<number> {
  const [, sub, file] = a._;
  const f = a.flags, lang = str(f, "lang");
  const cpts = a.list.cpt.flatMap(readCpts), bores = a.list.bore.map((b) => parseBore(readText(b), path.basename(b)));
  const calculations = a.list.calc.map((c) => { const v = readJson(c); return { ...v, input: v.moduleId && v.input ? migrateInput(v.moduleId, v.input, v.inputVersion ?? 1, { cpts }).input : v.input }; });
  const need = () => { if (!file) throw new Error(`ogs project ${sub} needs a project file`); return readText(file); };
  switch (sub) {
    case "info": return runOp(f, "project_read", { project: need(), full: f.full === true });
    case "new": case "add": {
      const base = sub === "add" ? need() : undefined;
      if (sub === "add" && !f.out) f.out = file;
      return runOp(f, "project_save", { ...(base ? { project: base } : {}), meta: projectMetaFlags(f), cpts, bores, calculations });
    }
    case "compute": {
      const only = a._.slice(3);
      const out = await runOperation("project_compute", { project: need(), full: f.full === true, lang, ...(only.length ? { only } : {}) });
      const value = (out as { json: { calculations: Array<{ ok: boolean; name: string; status: { text: string } | null; governingUc: number | null }> } }).json;
      outputJson(f, value);
      for (const c of value.calculations) process.stderr.write(`${c.ok ? "  " : "! "}${c.name}: ${c.status?.text ?? (c.ok ? "" : "not computed")}\n`);
      return value.calculations.every((c) => c.ok) ? 0 : 2;
    }
    case "report": {
      if (!f.out) throw new Error("ogs project report needs -o <dir> (or -o <file.pdf> with --part)");
      const sections = f.sondeerrapport ? "sondeerrapport" : str(f, "sections") ? readJson(str(f, "sections")!) : undefined;
      return runOp(f, "project_report", { project: need(), part: str(f, "part"), sections, lang, brand: str(f, "brand") ? readJson(str(f, "brand")!) : undefined });
    }
    case "ifcx": return runOp(f, "project_ifcx", { project: need(), subsurface: f.subsurface === true });
    case "placements": return runOp(f, "project_placements", { project: need() });
    default: throw new Error(`Unknown project command "${sub ?? ""}". Use info, new, add, compute, report, ifcx or placements.`);
  }
}

async function main(argv: string[]): Promise<number> {
  if (argv[0] === "--version" || argv[0] === "-v") { process.stdout.write(`${version}\n`); return 0; }
  if (argv[0] === "--help" || argv[0] === "-h") { process.stdout.write(`${HELP}\n`); return 0; }
  const a = parseArgs(argv);
  const [cmd, ...rest] = a._;
  const f = a.flags;
  const lang = str(f, "lang");
  const projectMeta = str(f, "project") ? readJson(str(f, "project")!) : undefined;
  const calculations = str(f, "calcs") ? readJson(str(f, "calcs")!) : undefined;
  const cpts = a.list.cpt.flatMap(readCpts);
  const brand = str(f, "brand") ? readJson(str(f, "brand")!) : undefined;
  const loadInput = (moduleId: string, file: string | undefined) => {
    if (!file) throw new Error("Give an input file (JSON)");
    const raw = readJson(file);
    if (raw && typeof raw === "object" && "moduleId" in raw && "input" in raw) {
      if (raw.moduleId !== moduleId) throw new Error(`${file} is a ${raw.moduleId} calculation, not ${moduleId}`);
      if (Array.isArray(raw.cpts)) cpts.push(...raw.cpts);
      return migrateInput(moduleId, raw.input, raw.inputVersion ?? 1, { cpts }).input;
    }
    return raw;
  };
  switch (cmd) {
    case undefined: case "help": case "--help": case "-h": process.stdout.write(HELP + "\n"); return 0;
    case "--version": case "-v": case "version": process.stdout.write(version + "\n"); return 0;
    case "modules": {
      const list = listModules({ lang });
      if (f.json) outputJson(f, list);
      else output(f, list.map((m) => `${m.id.padEnd(24)} ${m.label.padEnd(34)} ${m.cpts.padEnd(9)} ${m.report.padEnd(8)} ${m.norm}`).join("\n"));
      return 0;
    }
    case "schema": outputJson(f, moduleSchema(rest[0], { lang })); return 0;
    case "default": outputJson(f, defaultInput(rest[0], { cpts, lang })); return 0;
    case "compute": {
      const r = compute(rest[0], loadInput(rest[0], rest[1]), { cpts, project: projectMeta, calculations, lang });
      if (f.strict && !r.validation.valid) { process.stderr.write(`Invalid input:\n${r.validation.errors.join("\n")}\n`); return 3; }
      outputJson(f, r);
      if (!f.out) process.stderr.write(`${r.status?.text ?? ""}\n`);
      return r.ok ? 0 : 2;
    }
    case "report": {
      if (typeof f.out !== "string") throw new Error("report needs -o <file.pdf>");
      output(f, await report(rest[0], loadInput(rest[0], rest[1]), { cpts, project: projectMeta, calculations, lang, brand }));
      return 0;
    }
    case "cpt-report": {
      if (typeof f.out !== "string") throw new Error("cpt-report needs -o <file.pdf>");
      const list = [...rest.flatMap(readCpts), ...cpts];
      const bores = a.list.bore.map((b) => parseBore(readText(b), path.basename(b)));
      const chosen = f.sondeerrapport ? "sondeerrapport" as const : str(f, "sections") ? readJson(str(f, "sections")!) : {};
      const sections = typeof chosen === "string" ? chosen : { ...chosen, ...(f.basemap === true ? { basemap: true } : {}) };
      const company = str(f, "company") ? readJson(str(f, "company")!) : undefined;
      output(f, await cptReport(list, { project: projectMeta, lang, sections, bores, company, brand }));
      return 0;
    }
    case "parse": { const list = readCpts(rest[0]); outputJson(f, list.length === 1 ? list[0] : list); return 0; }
    case "layers": {
      const cpt = readCpts(rest[0])[0], settings = str(f, "settings") ? readJson(str(f, "settings")!) : undefined;
      if (!str(f, "manual") && !str(f, "out")) { outputJson(f, cptLayers(cpt, settings)); return 0; }
      return runOp(f, "cpt_layer_interpretation", { cpt, settings, layers: str(f, "manual") ? readJson(str(f, "manual")!) : undefined });
    }
    case "read": return runOp(f, "read_file", source(rest[0]));
    case "export": {
      const to = str(f, "to");
      if (!to) throw new Error("export needs --to gef|csv|json");
      const list = readCpts(rest[0]);
      if (list.length > 1 && !f.out) throw new Error(`${rest[0]} holds ${list.length} CPTs; give -o <dir>`);
      const files = [];
      for (const cpt of list) { const out = await runOperation("cpt_export", { cpt, format: to }); if ("file" in out) files.push(out.file); }
      writeFiles(f, files);
      return 0;
    }
    case "geojson": return runOp(f, "cpt_geojson", { cpts: rest.flatMap(readCpts) });
    case "bro-xml": return runOp(f, "bro_xml", { cpts: rest.flatMap(readCpts), supplement: str(f, "supplement") ? readJson(str(f, "supplement")!) : undefined, today: str(f, "today"), checkOnly: f.check === true });
    case "edit": {
      const edits = rest[1] ? readJson(rest[1]) : [];
      return runOp(f, "cpt_edit", { cpt: readCpts(rest[0])[0], edits: Array.isArray(edits) ? edits : edits.edits ?? [], replace: f.replace === true, reset: f.reset === true, by: str(f, "by"), lang });
    }
    case "coordinates": {
      const out = await runOperation("cpt_coordinates", { coordinates: readText(rest[0]), cpts: rest.slice(1).flatMap(readCpts) });
      const r = (out as { json: { cpts: Array<{ id: string }>; matched: string[]; missing: string[]; unmatched: string[]; skipped: number } }).json;
      process.stderr.write(`${r.matched.length} of ${r.cpts.length} CPTs got a position${r.missing.length ? `; not in the file: ${r.missing.join(", ")}` : ""}${r.unmatched.length ? `; no CPT for: ${r.unmatched.join(", ")}` : ""}${r.skipped ? `; ${r.skipped} line(s) not read` : ""}\n`);
      if (str(f, "out")) writeFiles(f, r.cpts.map((c) => ({ filename: `${c.id.replace(/[^\w.-]+/g, "_")}.ifcgeo`, text: JSON.stringify(c, null, 2) })));
      else outputJson(f, r);
      return r.matched.length ? 0 : 2;
    }
    case "dissipation": return runOp(f, "cpt_dissipation", { cpt: readCpts(rest[0])[0], tests: rest.slice(1).map(source), changes: str(f, "changes") ? readJson(str(f, "changes")!) : undefined });
    case "magnetometer": return runOp(f, "cpt_magnetometer", { cpt: readCpts(rest[0])[0], settings: str(f, "settings") ? readJson(str(f, "settings")!) : undefined });
    case "soil-model": return runOp(f, "soil_model", { cpts: rest.flatMap(readCpts), bearingQcMpa: str(f, "bearing-qc") ? Number(f["bearing-qc"]) : undefined, bearingMinThicknessM: str(f, "bearing-thickness") ? Number(f["bearing-thickness"]) : undefined });
    case "bro": {
      if (rest[0] === "search") {
        const n = (rest[1] ?? "").split(",").map(Number);
        if (n.length !== 4 || !n.every(Number.isFinite)) throw new Error("bro search needs minLat,minLon,maxLat,maxLon (or with --rd: xMin,yMin,xMax,yMax)");
        const bbox = f.rd ? { x_min: n[0], y_min: n[1], x_max: n[2], y_max: n[3] } : { min_lat: n[0], min_lon: n[1], max_lat: n[2], max_lon: n[3] };
        return runOp(f, "bro_search", { bbox, kind: str(f, "kind") ?? "cpt" });
      }
      if (rest[0] === "get") return runOp(f, "bro_fetch", { broId: rest[1], kind: str(f, "kind"), raw: f.raw === true });
      throw new Error("Use ogs bro search ... or ogs bro get <id>");
    }
    case "capacity-table": return runOp(f, "capacity_table", { input: loadInput("pile-bearing-capacity", rest[0]), cpts, config: str(f, "config") ? readJson(str(f, "config")!) : undefined, lang });
    case "pile-plan": return runOp(f, "pile_plan", { input: loadInput("pile-bearing-capacity", rest[0]), cpts, config: str(f, "config") ? readJson(str(f, "config")!) : undefined });
    case "project": return project(a);
    case "ops": {
      if (f.json) outputJson(f, OPERATIONS.map((o) => ({ name: o.name, path: o.path, cli: o.cli, output: o.output, network: !!o.network, summary: o.summary })));
      else output(f, OPERATIONS.map((o) => `${o.name.padEnd(20)} POST ${o.path.padEnd(28)} ${o.output.padEnd(5)}${o.network ? " network" : ""}`).join("\n"));
      return 0;
    }
    case "call": {
      const [name, file] = rest;
      if (!name) throw new Error("call needs an operation name (ogs ops)");
      return runOp(f, name, file ? readJson(file) : {});
    }
    case "serve": await import("./server.mjs" as string); return -1;
    case "mcp": await import("./mcp.mjs" as string); return -1;
    default: throw new Error(`Unknown command "${cmd}". Run ogs help.`);
  }
}

main(process.argv.slice(2)).then(
  (code) => { if (code >= 0) process.exitCode = code; },
  (e) => { process.stderr.write(`ogs: ${e instanceof Error ? e.message : String(e)}\n`); process.exitCode = 1; },
);
