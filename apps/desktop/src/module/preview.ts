// Het project in één oogopslag, als HTML: de plaats van de sonderingen en boringen, en wat er in het project zit.
import type { CalculationInstance } from "../calc/framework/types";
import type { Bore } from "../types/bore";
import type { Cpt } from "../types/cpt";
import type { Project } from "./module";

const round = (value: number | undefined, digits = 2) => (value === undefined || !Number.isFinite(value) ? undefined : Number(value.toFixed(digits)));

export function cptFacts(cpt: Cpt) {
  let maxQc = 0;
  for (const { qc } of cpt.points) if (qc != null && qc > maxQc) maxQc = qc;
  return {
    id: cpt.id, position: cpt.position, groundLevelNap: cpt.metadata.ground_level_nap, date: cpt.metadata.date, sourceFile: cpt.metadata.source_file,
    points: cpt.points.length, depthM: round(cpt.points[cpt.points.length - 1]?.depth), maxQcMpa: round(maxQc),
    dissipationTests: (cpt.dissipation_tests ?? []).map(({ id, depth }) => ({ id, depth })),
  };
}
export const boreFacts = (bore: Bore) => ({ id: bore.id, position: bore.position, finalDepthM: bore.final_depth, layers: bore.layers.length, sourceFile: bore.metadata.source_file });

const escape = (value: unknown) => String(value ?? "").replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);
const table = (head: string[], rows: unknown[][]) =>
  `<table><tr>${head.map((one) => `<th>${escape(one)}</th>`).join("")}</tr>${rows.map((row) => `<tr>${row.map((one) => `<td>${escape(one)}</td>`).join("")}</tr>`).join("")}</table>`;

function situation(project: Project): string {
  const places = [...[...project.cpts.values()].map((one) => ({ one, bore: false })), ...[...project.bores.values()].map((one) => ({ one, bore: true }))]
    .flatMap(({ one, bore }) => (one.position ? [{ id: one.id, x: one.position.x_rd, y: one.position.y_rd, bore }] : []));
  if (!places.length) return "";
  const [xs, ys] = [places.map((one) => one.x), places.map((one) => one.y)];
  const [x0, y1] = [Math.min(...xs), Math.max(...ys)], size = Math.max(Math.max(...xs) - x0, y1 - Math.min(...ys), 10);
  const at = (value: number) => (30 + (value / size) * 440).toFixed(1);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 500" width="600">${places.map(({ id, x, y, bore }) =>
    `<circle cx="${at(x - x0)}" cy="${at(y1 - y)}" r="5" fill="${bore ? "#2563eb" : "#d97706"}"/><text x="${Number(at(x - x0)) + 9}" y="${Number(at(y1 - y)) + 4}" font-size="13">${escape(id)}</text>`).join("")}</svg>`;
}

export function previewHtml(project: Project, status: (one: CalculationInstance) => string): string {
  const { meta } = project, cpts = [...project.cpts.values()].map(cptFacts), bores = [...project.bores.values()].map(boreFacts);
  return `<!doctype html><meta charset="utf-8"><title>${escape(meta.title)}</title><style>body{font:14px sans-serif}td,th{text-align:left;padding:2px 12px 2px 0}</style><h1>${escape(meta.title)}</h1>`
    + `<p>${[meta.project_number, meta.client, meta.location, meta.date].filter(Boolean).map(escape).join(" · ")}</p>${situation(project)}`
    + (cpts.length ? `<h2>Sonderingen</h2>${table(["Naam", "Maaiveld [m NAP]", "Diepte [m]", "qc max [MPa]"], cpts.map((one) => [one.id, one.groundLevelNap, one.depthM, one.maxQcMpa]))}` : "")
    + (bores.length ? `<h2>Boringen</h2>${table(["Naam", "Diepte [m]", "Lagen"], bores.map((one) => [one.id, one.finalDepthM, one.layers]))}` : "")
    + (project.calculations.length ? `<h2>Berekeningen</h2>${table(["Naam", "Uitkomst"], project.calculations.map((one) => [one.name, status(one)]))}` : "");
}
