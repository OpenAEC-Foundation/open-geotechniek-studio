// Export naar het BIM-platform: de ondergrond van het project (grondmodel,
// sonderingen met laagindeling, palen) als één IFCX-bestand, met per sondering
// een sondeerrapport als PDF ernaast. Het platform legt het model onder het
// gebouw en toont het rapport van de sondering waarop geklikt wordt.
//
// Het IFCX-bestand is dat van de gewone export (zie projectIfcx.ts), met twee
// toevoegingen:
//  - elke sondering (IfcBorehole) verwijst met `openaec::document` naar haar
//    rapport: een pad naast het IFCX-bestand;
//  - met een plaatsing staat het hele terrein in het assenstelsel van het
//    gebouwmodel: de RD-coördinaten van de oorsprong van dat model, de draaiing
//    van zijn x-as en de NAP-hoogte van zijn nulpeil. Zonder plaatsing blijft
//    het model rond zijn eigen RD-referentiepunt staan, met z in m NAP.
import type { Cpt } from "../types/cpt";
import { documentIfcx, stringifyIfcx, type IfcxSource } from "./documentIfcx";
import type { IfcxDocument, IfcxEntry } from "./projectIfcx";

/** Waar het gebouwmodel in de wereld staat. */
export interface PlatformPlacement {
  /** RD-coördinaten (m) van de oorsprong van het gebouwmodel. */
  originX: number;
  originY: number;
  /** Hoek van de x-as van het gebouwmodel t.o.v. RD-oost, in graden, tegen de klok in. */
  rotationDeg: number;
  /** NAP-hoogte (m) van z = 0 in het gebouwmodel. */
  levelNap: number;
}

export interface PlatformFile {
  name: string;
  text?: string;
  bytes?: Uint8Array;
}

export interface PlatformExport {
  /** Het IFCX-bestand eerst, daarna de rapporten. */
  files: PlatformFile[];
  ifcx: IfcxDocument;
  cpts: number;
  reports: number;
}

export interface PlatformExportOptions {
  placement?: PlatformPlacement | null;
  /** Maakt het rapport van één sondering; zonder deze functie gaan er geen rapporten mee. */
  report?: (cpt: Cpt) => Promise<Uint8Array>;
  timestamp?: string;
}

export const DOCUMENT_ATTRIBUTE = "openaec::document";
export const PLACEMENT_ATTRIBUTE = "openaec::placement";

const classOf = (e: IfcxEntry) => (e.attributes?.["bsi::ifc::class"] as { code?: string } | undefined)?.code;

/** Bestandsnaam zonder tekens die Windows of macOS weigeren. */
export function platformBaseName(source: IfcxSource): string {
  const title = [source.meta.project_number, source.meta.title].filter(Boolean).join(" ") || "project";
  return `${title.replace(/[\\/:*?"<>|]+/g, "_").trim() || "project"} - ondergrond`;
}

/**
 * De transformatie van het terrein (oost, noord t.o.v. het RD-referentiepunt,
 * z in m NAP) naar het assenstelsel van het gebouwmodel, als `usd::xformop`:
 * rijen, met de verplaatsing in de laatste rij.
 */
export function placementTransform(reference: { x: number; y: number }, placement: PlatformPlacement): number[][] {
  const angle = (placement.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const dx = reference.x - placement.originX, dy = reference.y - placement.originY;
  const r = (v: number) => Math.round(v * 1e9) / 1e9;
  return [
    [r(cos), r(-sin), 0, 0],
    [r(sin), r(cos), 0, 0],
    [0, 0, 1, 0],
    [r(dx * cos + dy * sin), r(-dx * sin + dy * cos), r(-placement.levelNap), 1],
  ];
}

/** Bouwt het IFCX-bestand en de rapporten; schrijft niets weg. */
export async function buildPlatformExport(source: IfcxSource, options: PlatformExportOptions = {}): Promise<PlatformExport> {
  const { doc } = documentIfcx(source, options.timestamp);
  const base = platformBaseName(source);
  const files: PlatformFile[] = [];
  const byId = new Map(source.cpts.map((c) => [c.id, c]));

  doc.schemas[DOCUMENT_ATTRIBUTE] = {
    value: { dataType: "Object", objectRestrictions: { values: { label: { dataType: "String" }, path: { dataType: "String" }, kind: { dataType: "String" } } } },
  };
  doc.schemas["bsi::ifc::prop::Name"] = { value: { dataType: "String" } };

  // Het platform leest de naam van een element uit `Name`.
  for (const entry of doc.data) {
    const name = entry.attributes?.["bsi::ifc::prop::name"];
    if (typeof name === "string" && entry.attributes) entry.attributes["bsi::ifc::prop::Name"] = name;
  }

  let cpts = 0, reports = 0;
  const used = new Set<string>();
  for (const entry of doc.data) {
    if (classOf(entry) !== "IfcBorehole" || !entry.attributes) continue;
    cpts += 1;
    const id = (entry.attributes["ogs::cpt"] as { id?: string } | undefined)?.id;
    const cpt = id ? byId.get(id) : undefined;
    if (!cpt || !options.report) continue;
    const label = String(entry.attributes["bsi::ifc::prop::name"] ?? cpt.id);
    let name = `${base} - sondering ${label.replace(/[\\/:*?"<>|]+/g, "_")}.pdf`;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = name.replace(/( \(\d+\))?\.pdf$/, ` (${i}).pdf`);
    used.add(name.toLowerCase());
    files.push({ name, bytes: await options.report(cpt) });
    entry.attributes[DOCUMENT_ATTRIBUTE] = { label: `Sondeerrapport ${label}`, path: name, kind: "cpt-report" };
    reports += 1;
  }

  if (options.placement) {
    const site = doc.data.find((e) => classOf(e) === "IfcSite");
    const reference = doc.data.find((e) => e.attributes?.epsg28992)?.attributes?.epsg28992 as { eastings: number; northings: number } | undefined;
    if (site && reference) {
      const p = options.placement;
      site.attributes = {
        ...site.attributes,
        "usd::xformop": { transform: placementTransform({ x: reference.eastings, y: reference.northings }, p) },
        [PLACEMENT_ATTRIBUTE]: { originX: p.originX, originY: p.originY, rotationDeg: p.rotationDeg, levelNap: p.levelNap },
      };
      doc.schemas[PLACEMENT_ATTRIBUTE] = {
        value: {
          dataType: "Object",
          objectRestrictions: {
            values: {
              originX: { dataType: "Real", quantityKind: "Length" }, originY: { dataType: "Real", quantityKind: "Length" },
              rotationDeg: { dataType: "Real" }, levelNap: { dataType: "Real", quantityKind: "Length" },
            },
          },
        },
      };
    }
  }

  files.unshift({ name: `${base}.ifcx`, text: stringifyIfcx(doc) });
  return { files, ifcx: doc, cpts, reports };
}

/** Het rapport van één sondering: de sondeergrafiek met de legenda, zonder voorblad, kaart en metadatalijst. */
export async function cptReport(source: IfcxSource, cpt: Cpt): Promise<Uint8Array> {
  const { reports } = await import("../utils/platform");
  return reports.preview([cpt], source.meta, { cover: false, coordTable: false, map: false, perCpt: true, sbtLegend: true, metadata: false });
}

// ─── Rechtstreeks naar een project van het BIM-platform ──────────

export interface PlatformProject {
  /** Bestandsnaam van het projectbestand op het platform (`<id>.project.ifcx`). */
  file: string;
  /** Map van het project: de bestandsnaam zonder `.project.ifcx`. */
  id: string;
  label: string;
}

const PROJECT = "openaec::project";
const PLATFORM = "openaec::platform";
type ProjectNode = { path: string; attributes?: Record<string, unknown> };
type ProjectFile = { data: ProjectNode[] };
type LinkedModel = { path: string; visible?: boolean; discipline?: string; party?: string };
type DescribedModel = { path: string; name?: string; versions?: { version: string; date: string; status: string; path: string; note: string }[] };

const platformBase = (address: string) => address.trim().replace(/\/+$/, "");

/** De projecten van een BIM-platform, uit zijn lijst van projectbestanden. */
export async function listPlatformProjects(address: string): Promise<PlatformProject[]> {
  const base = platformBase(address);
  const index = (await (await fetch(`${base}/projects/index.json`)).json()) as { projects?: string[] };
  const list: PlatformProject[] = [];
  for (const file of index.projects ?? []) {
    const id = file.replace(/\.project\.ifcx$/, "");
    let label = id;
    try {
      const project = (await (await fetch(`${base}/projects/${encodeURIComponent(file)}`)).json()) as ProjectFile;
      const platform = project.data.find((n) => n.attributes?.[PROJECT])?.attributes?.[PLATFORM] as { number?: string; name?: string } | undefined;
      label = [platform?.number, platform?.name].filter(Boolean).join(" · ") || id;
    } catch { /* de naam van het bestand volstaat */ }
    list.push({ file, id, label });
  }
  return list;
}

/** Het projectbestand met het ondergrondmodel als gekoppeld model (één keer; opnieuw sturen ververst de datum). */
export function withSubsurfaceModel(project: ProjectFile, path: string, name: string, megabytes: number, today: string): ProjectFile {
  const data = project.data.map((node) => {
    const linked = node.attributes?.[PROJECT] as { models?: LinkedModel[] } | undefined;
    if (!linked) return node;
    const platform = (node.attributes?.[PLATFORM] ?? {}) as { models?: DescribedModel[] };
    const discipline = `IFCX · ${megabytes.toFixed(1).replace(".", ",")} MB`;
    const models = [...(linked.models ?? []).filter((m) => m.path !== path), { path, visible: true, discipline, party: "Geotechnical engineer" }];
    const described = [
      ...(platform.models ?? (linked.models ?? []).map((m) => ({ path: m.path }))).filter((m) => m.path !== path),
      { path, name, versions: [{ version: "A", date: today, status: "Draft", path, note: "Open Geotechniek Studio" }] },
    ];
    return { ...node, attributes: { ...node.attributes, [PROJECT]: { ...linked, models }, [PLATFORM]: { ...platform, models: described } } };
  });
  return { ...project, data };
}

/**
 * Stuurt de export naar een project van het BIM-platform: de bestanden in de
 * map van het project en het ondergrondmodel als gekoppeld model in het
 * projectbestand. Geeft het aantal gestuurde bestanden terug.
 */
export async function pushPlatformExport(result: PlatformExport, address: string, project: PlatformProject, today = new Date().toISOString().slice(0, 10)): Promise<number> {
  const base = platformBase(address);
  const put = async (url: string, body: BodyInit, type: string) => {
    const answer = await fetch(url, { method: "PUT", headers: { "Content-Type": type }, body });
    if (!answer.ok) throw new Error(`${answer.status} ${await answer.text().catch(() => "")}`.trim());
  };
  for (const file of result.files) {
    await put(`${base}/projects/${project.id}/${encodeURIComponent(file.name)}`, blobOf(file), file.text !== undefined ? "application/json" : "application/pdf");
  }
  const projectUrl = `${base}/projects/${encodeURIComponent(project.file)}`;
  const current = (await (await fetch(projectUrl, { cache: "no-store" })).json()) as ProjectFile;
  const model = result.files[0];
  const next = withSubsurfaceModel(current, `${project.id}/${model.name}`, model.name.replace(/\.ifcx$/, ""), (model.text?.length ?? 0) / 1e6, today);
  await put(projectUrl, JSON.stringify(next, null, 2), "application/json");
  return result.files.length;
}

interface DirectoryHandle {
  name: string;
  getFileHandle(name: string, options: { create: boolean }): Promise<{ createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }> }>;
}

const blobOf = (file: PlatformFile) =>
  file.text !== undefined ? new Blob([file.text], { type: "application/json" }) : new Blob([file.bytes as BlobPart], { type: "application/pdf" });

/**
 * Vraagt een map en schrijft de bestanden erin. Geeft de map terug, of null bij
 * annuleren. In een browser zonder mapkeuze worden de bestanden gedownload.
 */
export async function savePlatformExport(result: PlatformExport): Promise<string | null> {
  const { isTauriRuntime } = await import("../utils/downloadPdf");
  if (isTauriRuntime()) {
    const dialog = await import("@tauri-apps/plugin-dialog");
    const fs = await import("@tauri-apps/plugin-fs");
    const folder = await dialog.open({ directory: true, multiple: false });
    if (!folder || Array.isArray(folder)) return null;
    const separator = folder.includes("\\") ? "\\" : "/";
    for (const file of result.files) {
      const path = `${folder.replace(/[\\/]+$/, "")}${separator}${file.name}`;
      if (file.text !== undefined) await fs.writeTextFile(path, file.text);
      else await fs.writeFile(path, file.bytes as Uint8Array);
    }
    return folder;
  }
  const picker = (window as unknown as { showDirectoryPicker?: (options: { mode: string }) => Promise<DirectoryHandle> }).showDirectoryPicker;
  if (typeof picker === "function") {
    let folder: DirectoryHandle;
    try {
      folder = await picker({ mode: "readwrite" });
    } catch {
      return null;
    }
    for (const file of result.files) {
      const writable = await (await folder.getFileHandle(file.name, { create: true })).createWritable();
      await writable.write(blobOf(file));
      await writable.close();
    }
    return folder.name;
  }
  for (const file of result.files) {
    const url = URL.createObjectURL(blobOf(file));
    const a = Object.assign(document.createElement("a"), { href: url, download: file.name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }
  return "Downloads";
}
