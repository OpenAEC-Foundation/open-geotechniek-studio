// De DWG en DXF van de situatietekening buiten de desktop-app: dezelfde Rust-code (packages/dwg) als WebAssembly.
// `ogs-dwg.wasm` naast dit bestand komt uit `node scripts/build-dwg-wasm.mjs`.

type Exports = { memory: WebAssembly.Memory; ogs_dwg_alloc(size: number): number; ogs_dwg_export(at: number, size: number): number };
/** De tekening eerst en zonder naam, daarna de afbeeldingen die ernaast horen; elk als base64. */
export type DwgFiles = [name: string, base64: string][];

let module: Promise<WebAssembly.Module> | undefined;
const loaded = () =>
  (module ??= fetch(new URL("./ogs-dwg.wasm", import.meta.url))
    .then((file) => (file.ok ? file.arrayBuffer() : Promise.reject(new Error(`ogs-dwg.wasm: ${file.status}`))))
    .then((code) => WebAssembly.compile(code))
    .catch((why) => {
      module = undefined;
      throw why;
    }));

/** Elke export krijgt zijn eigen geheugen, dat daarna weer vrijkomt. */
export async function exportWith(code: WebAssembly.Module, payload: unknown, format: "dwg" | "dxf"): Promise<DwgFiles> {
  const { memory, ogs_dwg_alloc, ogs_dwg_export } = (await WebAssembly.instantiate(code, {})).exports as unknown as Exports;
  const asked = new TextEncoder().encode(JSON.stringify({ payload, format }));
  const at = ogs_dwg_alloc(asked.length);
  new Uint8Array(memory.buffer).set(asked, at);
  const answer = ogs_dwg_export(at, asked.length);
  const size = new DataView(memory.buffer).getUint32(answer, true);
  const said = JSON.parse(new TextDecoder().decode(new Uint8Array(memory.buffer, answer + 4, size))) as { files?: DwgFiles; error?: string };
  if (!said.files) throw new Error(said.error ?? "ogs-dwg.wasm");
  return said.files;
}

export const exportDwg = async (payload: unknown, format: "dwg" | "dxf") => exportWith(await loaded(), payload, format);
