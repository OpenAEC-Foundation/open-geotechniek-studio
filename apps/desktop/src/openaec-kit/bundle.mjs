// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
// Bundle the module of the tool for the program without a window: node src/openaec-kit/bundle.mjs src/module/module.ts out.js
// `?raw`, `?url`, `new URL(…, import.meta.url)` and import.meta.env work as in Vite; import.meta.glob does not.
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const [entry, out] = process.argv.slice(2);
// These belong to a window. Drop the import, or move the logic out of the screen.
const SCREEN = /node_modules[\\/](react-dom|react|react-i18next|zustand[\\/].*react|vue|svelte|@tauri-apps|html2canvas|three[\\/]examples)[\\/]/;
const ASSET = /new URL\(\s*(["'`])(\.[^"'`]+)\1\s*,\s*import\.meta\.url\s*\)/g;

const asVite = {
  name: "as-vite",
  setup(b) {
    // The program gives the files itself (openaec_session::js); the way there in the app is not for it.
    b.onResolve({ filter: /[\\/]openaec-kit[\\/]host(\.ts)?$|^\.\/host$/ }, async ({ path, resolveDir }) => (/openaec-kit[\\/]host$/.test(resolve(resolveDir, path).replace(/\.ts$/, "")) ? { path: "host", namespace: "program" } : undefined));
    b.onLoad({ filter: /.*/, namespace: "program" }, () => ({ contents: "export const host = globalThis.openaecHost; export const callInBrowser = () => {};" }));
    b.onResolve({ filter: /\?(raw|url|inline)$/ }, async ({ path, resolveDir, importer }) => {
      const [file, how] = path.split("?");
      const found = await b.resolve(file, { resolveDir, importer, kind: "import-statement" });
      return found.errors.length ? found : { path: found.path, namespace: how === "raw" ? "raw" : "asset" };
    });
    b.onLoad({ filter: /.*/, namespace: "raw" }, async ({ path }) => ({ contents: await readFile(path), loader: "text" }));
    b.onLoad({ filter: /.*/, namespace: "asset" }, async ({ path }) => ({ contents: await readFile(path), loader: "dataurl" }));
    // `new URL("./kernel_bg.wasm", import.meta.url)`, as wasm-bindgen writes it.
    b.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, async ({ path }) => {
      const code = await readFile(path, "utf8");
      if (!code.includes("import.meta.url")) return;
      const assets = [];
      const contents = code.replace(ASSET, (_, _quote, file) => `new URL(__asset${assets.push(file) - 1})`);
      const loader = path.endsWith("x") ? path.slice(-3) : /ts$/.test(path) ? "ts" : "js";
      return { contents: assets.map((file, i) => `import __asset${i} from ${JSON.stringify(`${file}?url`)};\n`).join("") + contents, loader, resolveDir: dirname(path) };
    });
  },
};

const data = Object.fromEntries([".wasm", ".ttf", ".otf", ".woff", ".woff2", ".png", ".jpg", ".jpeg", ".gif", ".webp"].map((e) => [e, "dataurl"]));
const { metafile } = await build({
  entryPoints: [entry],
  outfile: out,
  bundle: true,
  format: "iife",
  globalName: "openaec",
  platform: "browser",
  target: "es2023",
  metafile: true,
  legalComments: "eof",
  charset: "utf8",
  loader: { ...data, ".svg": "text", ".csv": "text", ".txt": "text", ".html": "text", ".css": "empty", ".ifcx": "json" },
  define: { "import.meta.env.DEV": "false", "import.meta.env.PROD": "true", "import.meta.env.MODE": '"production"', "import.meta.env.BASE_URL": '"/"', "import.meta.env.SSR": "false", "process.env.NODE_ENV": '"production"' },
  plugins: [asVite],
});

// Say how the module got to a part of the screen, not only that it did.
const parent = new Map([[entry.replaceAll("\\", "/"), null]]);
const queue = [...parent.keys()];
for (const file of queue) {
  for (const { path, external } of metafile.inputs[file]?.imports ?? []) {
    if (external || parent.has(path)) continue;
    parent.set(path, file);
    queue.push(path);
  }
}
const used = new Set(Object.values(metafile.outputs).flatMap((o) => Object.entries(o.inputs).filter(([, i]) => i.bytesInOutput > 0).map(([path]) => path)));
const wrong = queue.find((file) => SCREEN.test(`/${file}`) && used.has(file));
if (wrong) {
  const way = [];
  for (let file = wrong; file; file = parent.get(file)) way.unshift(file);
  console.error(`The module works without a window, so it cannot have ${wrong}. It got there through:\n  ${way.join("\n  -> ")}`);
  process.exit(1);
}

