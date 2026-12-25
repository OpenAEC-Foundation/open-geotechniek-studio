import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bindDocsDocument, docsDocument, docsTarget, type SiteHost } from "../utils/siteHost";
import { saveProject } from "./projectSave";
import { openProjectFromContent, useCptStore } from "./useCptStore";

const everything = readFileSync(resolve(__dirname, "__fixtures__/everything.ifcx"), "utf8");
const ref = { id: "file-a", name: "Alles.ifcx", version: 3, readOnly: false };
const bytes = readFileSync(resolve(__dirname, "../openaec-kit/openaec-file.wasm"));
beforeEach(() => { vi.stubGlobal("fetch", async () => ({ ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) })); });
afterEach(() => { delete window.openaecHost; vi.unstubAllGlobals(); });

it("slaat een .ifcx in Docs op als dezelfde versie van hetzelfde bestand, zonder iets te verliezen", async () => {
  const written: string[] = [];
  const save = vi.fn(async (bytes: Uint8Array) => { written.push(new TextDecoder().decode(bytes)); return { ...ref, version: 3 + written.length }; });
  window.openaecHost = { open: vi.fn(), list: vi.fn(), save } as unknown as SiteHost;
  await openProjectFromContent(everything, ref.name);
  const id = useCptStore.getState().activeDocId!;
  bindDocsDocument(id, ref);
  const store = async () => { const target = docsTarget(id, "anders.ifcx")!; await saveProject(id, target.name, target); };

  await store();
  expect(written[0]).toBe(everything);
  useCptStore.setState((s) => ({ documents: s.documents.map((d) => (d.id === id && d.kind === "project" ? { ...d, meta: { ...d.meta, client: "Ander" } } : d)) }));
  await store();
  expect(save).toHaveBeenLastCalledWith(expect.any(Uint8Array), { id: "file-a", expectedVersion: 4 });
  expect(docsDocument(id)?.version).toBe(5);
  const paths = (text: string) => (JSON.parse(text) as { data: { path: string }[] }).data.map((node) => node.path);
  expect(paths(written[1])).toEqual(paths(everything));
  expect(written[1]).toContain('"Ander"');
});
