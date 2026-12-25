import { describe, expect, it } from "vitest";
import { IFCX_IMPORTS, SCHEMA_RELEASE, schemaOfText } from "./schema";

describe("schemaversie uit de tekst van een bestand", () => {
  it("leest de versie uit imports", () => {
    expect(schemaOfText(JSON.stringify({ header: {}, imports: IFCX_IMPORTS.map((uri) => ({ uri })), data: [] }))).toBe(SCHEMA_RELEASE);
  });
  it("leest bij een ouder bestand de kop", () => {
    expect(schemaOfText('{ "header": { "openaecSchema": "v2026.50.0" }, "data": [] }')).toBe("2026.50.0");
  });
  it("meldt een IFCX zonder versie, en zegt niets over een ander bestand", () => {
    expect(schemaOfText('{"header":{},"data":[]}')).toBeNull();
    expect(schemaOfText("#GEFID= 1, 1, 0\n")).toBeUndefined();
  });
});
