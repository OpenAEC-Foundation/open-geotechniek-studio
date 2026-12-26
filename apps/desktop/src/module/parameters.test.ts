import { beforeEach, expect, it } from "vitest";
import commands from "./commands.json";
import { create, getProject, open, run, write } from "./module";
import { execute } from "../openaec-kit/session";
import { startTestScreen } from "./testScreen";

const date = "2026-02-31";
const metadata = {source_file: "field.gef"};
const cpt = {id: "A", metadata, points: [{depth: 1, qc: 10}]};
const bore = {id: "B", metadata, layers: [{top_depth: 0, base_depth: 1, soil_name: "Zand"}]};

beforeEach(() => create());

it.each([date, "1900-02-29", "2026-04-31", "2026-00-01", "2026-01-00", "31-01-2026"])("refuses an impossible project date %s", value => {
  const before = write("ifcx");
  expect(() => run("project.update", {date: value})).toThrow(/YYYY-MM-DD/);
  expect(write("ifcx")).toBe(before);
});

it("allows a leap day, clearing the date and opening an existing bad date", () => {
  run("project.update", {date: "2000-02-29"});
  expect(getProject().meta.date).toBe("2000-02-29");
  const legacy = write("ifcx").replace("2000-02-29", date);
  open(legacy, "ifcx");
  run("project.update", {client: "Site"});
  expect(getProject().meta.date).toBe(date);
  run("project.update", {date: ""});
  expect(getProject().meta.date).toBe("");
});

it.each(["description_date", "start_date", "end_date"])("checks borehole %s on add and update", field => {
  const changes = {metadata: {...metadata, [field]: date}};
  expect(() => run("bore.add", {bore: {...bore, ...changes}})).toThrow(/YYYY-MM-DD/);
  run("bore.add", {bore});
  expect(() => run("bore.update", {id: bore.id, changes})).toThrow(/YYYY-MM-DD/);
});

it("checks sounding and drawing dates", () => {
  const changes = {metadata: {...metadata, date}};
  expect(() => run("cpt.add", {cpt: {...cpt, ...changes}})).toThrow(/YYYY-MM-DD/);
  run("cpt.add", {cpt});
  expect(() => run("cpt.update", {id: cpt.id, changes})).toThrow(/YYYY-MM-DD/);
  expect(() => run("drawing.update", {titleBlock: {date}})).toThrow(/YYYY-MM-DD/);
});

it("says which RD coordinates to supply and accepts a sounding from the schema alone", async () => {
  await startTestScreen();
  await execute("file.new");
  const bad = {cpt: {...cpt, position: {x: 100000, y: 450000}}};
  await expect(execute("cpt.add", bad, "assistant")).rejects.toThrow(/x_rd/);
  expect(() => run("cpt.add", bad)).toThrow(/x_rd.*y_rd/);
  const position = {x_rd: 100000, y_rd: 450000, z_nap: 1.5};
  await execute("cpt.add", {cpt: {...cpt, position}}, "assistant");
  expect(getProject().cpts.get("A")?.position).toEqual(position);
});

it.each(["first", "last"])("checks the %s measurement date of a monitoring well", field => {
  const changes = {wells: [{stats: {[field]: date}}]};
  expect(() => run("subsurface.update", {changes})).toThrow(/YYYY-MM-DD/);
});

interface Schema {
  type?: string;
  properties?: Record<string, Schema | undefined>;
  examples?: Record<string, unknown>[];
}

it("runs the advertised examples for module-dependent input from an empty project", async () => {
  await startTestScreen();
  await execute("file.new");
  for (const id of ["calculation.add", "calculation.update"]) {
    const params: Schema = commands.find(c => c.id === id)!.params;
    expect(params.properties?.placement?.properties).toHaveProperty("positions");
    const examples = params.properties!.input!.examples!;
    expect(examples.length).toBeGreaterThan(0);
    for (const input of examples) {
      const placement = {kind: "piles", positions: [{id: "P1", x: 120000, y: 450000}]};
      await execute(id, {id: "pile", ...(id === "calculation.add" && {module: "pile-bearing-capacity"}), input, placement}, "assistant");
      expect(getProject().calculations[0].placement).toEqual(placement);
      expect(getProject().calculations[0].input).toMatchObject(input);
    }
  }
});

it.each(["cpt.add", "bore.add"])("describes RD and NAP on %s", id => {
  const params: Schema = commands.find(c => c.id === id)!.params;
  expect(params.properties?.[id.split(".")[0]]?.properties?.position).toMatchObject({
    required: ["x_rd", "y_rd"], description: expect.stringMatching(/28992/),
    properties: {x_rd: {type: "number"}, y_rd: {type: "number"}, z_nap: {description: expect.stringMatching(/NAP/)}},
  });
});
