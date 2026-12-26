// A small tool as esbuild would bundle it: walls with a length.
var openaec = (() => {
  // (a, b) => a + b, as a tool brings the kernel it was compiled to.
  const add = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 1, 7, 1, 96, 2, 127, 127, 1, 127, 3, 2, 1, 0, 7, 7, 1, 3, 97, 100, 100, 0, 0, 10, 9, 1, 7, 0, 32, 0, 32, 1, 106, 11);
  let walls = [];
  let building = "building";
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  return {
    create() { walls = []; },
    open(text, kind) {
      const file = JSON.parse(text);
      if (kind === "old") { walls = []; return; }
      if (kind === "walls") { walls = file.walls; return; }
      if (!Array.isArray(file.data)) throw new Error("This is not an IFCX file.");
      building = file.data.find((n) => n.attributes?.["test::building"])?.path ?? "building";
      walls = file.data.filter((n) => n.attributes?.["test::wall"]).map((n) => ({ id: n.path, ...n.attributes["test::wall"] }));
    },
    async write(kind) {
      await wait(1000);
      if (kind === "walls") return JSON.stringify({ walls });
      if (kind === "old" || walls.some((w) => w.name === "stuk")) throw new Error("This cannot be written.");
      return JSON.stringify({ header: { id: "test", ifcxVersion: "ifcx_alpha" }, imports: [{ uri: "https://github.com/OpenAEC-Foundation/ifcx-schema/releases/download/v2026.52.1/openaec.ifcx" }], schemas: { "test::building": {}, "test::wall": {} }, data: [{ path: building, attributes: { "test::building": { floors: 1 } }, children: Object.fromEntries(walls.map((w) => [w.id, w.id])) }].concat(walls.map(({ id, ...wall }) => ({ path: id, attributes: { "test::wall": wall } }))) });
    },
    async run(id, params) {
      if (id === "wall.add") { const wall = { id: crypto.randomUUID(), length: params.length, name: params.name ?? "" }; walls.push(wall); await wait(5); if (params.length < 0) throw new Error("A wall has a length."); return { id: wall.id }; }
      if (id === "wall.update") { const wall = walls.find((w) => w.id === params.id); if (!wall) throw new Error("There is no such wall."); Object.assign(wall, params); return null; }
      if (id === "wall.export") return { path: openaecHost.writeText(params.path, "csv", walls.map((w) => `${w.name};${w.length}`).join("\n")) };
      if (id === "wall.import" || id === "list.open") { walls = openaecHost.readText(params.path).split("\n").map((name) => ({ id: crypto.randomUUID(), length: 1, name })); return null; }
      if (id === "document.inspect") return { walls, bytes: new TextEncoder().encode("é€").length, round: new TextDecoder().decode(new TextEncoder().encode("é€")), coded: atob(btoa("abcd")), money: new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(1234.5), rust: openaecHost.call("double", 21), day: new Date(0).toLocaleDateString("ar-EG", { timeZone: "UTC", month: "long" }), page: new URL("../a?b=1", "https://x.nl/c/d/").searchParams.get("b"), sum: (await WebAssembly.instantiate(await (await fetch(new URL("data:application/wasm;base64," + btoa(String.fromCharCode(...add))))).arrayBuffer())).instance.exports.add(3, 4), copy: structuredClone({ a: [new Date(0)] }).a[0] instanceof Date };
      throw new Error(`Unknown command ${id}.`);
    },
  };
})();
