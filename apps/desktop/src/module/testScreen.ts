// Voor de tests: het scherm met een lege sessie, zoals main.tsx haar start.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { vi } from "vitest";
import { useCalculationsStore } from "../calc/framework/store";
import { useSubsurfaceStore } from "../components/soil3d/subsurface/store";
import { useCptStore } from "../store/useCptStore";
import { getProject } from "./module";
import { flush, startScreen } from "./screen";

/** Wat de app aan de persoon zegt, en wat die antwoordt op "niet bewaren?". */
export const said: string[] = [];
export const person = { drops: false };

/** De samenvoeger van openaec-file leest zijn wasm met `fetch`; hier komt die van de schijf. */
export function stubWasm() {
  const bytes = readFileSync(resolve(__dirname, "../openaec-kit/openaec-file.wasm"));
  vi.stubGlobal("fetch", async (url: URL | string) => {
    if (!String(url).includes("openaec-file.wasm")) throw new Error(`onverwacht: ${url}`);
    return { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
  });
}

export async function startTestScreen() {
  said.length = 0;
  person.drops = false;
  useCptStore.setState({ documents: [], activeDocId: null, cpts: new Map(), activeCptId: null });
  useCalculationsStore.setState({ byDoc: new Map(), activeCalcId: null });
  useSubsurfaceStore.setState({ byDoc: new Map() });
  await startScreen({ mayDrop: async () => person.drops, say: (message) => void said.push(message) });
}

/** Alles van het project vooraan, zoals het in de module staat. */
export async function content() {
  await flush();
  const { meta, otherMeta, cpts, bores, calculations, unread, rest } = getProject();
  return JSON.parse(JSON.stringify({ project: { ...otherMeta, ...meta }, cpts: [...cpts.values()], bores: [...bores.values()], calculations, unread, ...rest }));
}
