// Shared esbuild set-up of the headless core: used by build-core.mjs (npm package, Node and browser)
// and build-ogs-exe.mjs (the stand-alone ogs program).
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";
import { generateSchemas } from "./gen-module-schemas.mjs";

export const root = new URL("../", import.meta.url);
const appManifestUrl = new URL("apps/desktop/package.json", root);
export const requireFromApp = createRequire(appManifestUrl);
export const manifest = JSON.parse(fs.readFileSync(new URL("packages/core/package.json", root)));
const appManifest = JSON.parse(fs.readFileSync(appManifestUrl));
if (manifest.version !== appManifest.version) throw new Error("Core/app version mismatch");

export const corePath = (p) => fileURLToPath(new URL(`packages/core/${p}`, root));
export const appNodeModules = fileURLToPath(new URL("apps/desktop/node_modules", root));

/** Input schemas from the TypeScript types of the modules (packages/core/src/generated/schemas.json). */
export function writeSchemas() {
  const schemaFile = corePath("src/generated/schemas.json");
  fs.mkdirSync(path.dirname(schemaFile), { recursive: true });
  fs.writeFileSync(schemaFile, JSON.stringify(generateSchemas(), null, 1) + "\n");
  return schemaFile;
}

// The app's translations as the virtual module "ogs:locales".
const localesDir = fileURLToPath(new URL("apps/desktop/src/i18n/locales/", root));
const locales = {
  name: "ogs-locales",
  setup(b) {
    b.onResolve({ filter: /^ogs:locales$/ }, () => ({ path: "locales", namespace: "ogs-locales" }));
    b.onLoad({ filter: /.*/, namespace: "ogs-locales" }, () => {
      const out = {};
      for (const lang of fs.readdirSync(localesDir))
        for (const file of fs.readdirSync(path.join(localesDir, lang)).filter((f) => f.endsWith(".json")))
          (out[lang] ??= {})[file.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lang, file), "utf8"));
      return { contents: `export default ${JSON.stringify(out)};`, loader: "js" };
    });
  },
};
// Assets the headless paths never draw (icons of the app's UI) and the stylesheets of components.
const stub = {
  name: "ogs-stub",
  setup(b) {
    b.onResolve({ filter: /\?(raw|url)$/ }, (a) => ({ path: a.path, namespace: "ogs-stub" }));
    b.onLoad({ filter: /.*/, namespace: "ogs-stub" }, () => ({ contents: "export default ''", loader: "js" }));
  },
};
// "ogs:dom": the XML reader for Node (DOMParser on @xmldom/xmldom); the browser has its own DOMParser.
const dom = (target) => ({
  name: "ogs-dom",
  setup(b) {
    b.onResolve({ filter: /^ogs:dom$/ }, () =>
      target === "node" ? { path: corePath("src/dom-node.ts") } : { path: "dom", namespace: "ogs-dom-empty" });
    b.onLoad({ filter: /.*/, namespace: "ogs-dom-empty" }, () => ({ contents: "", loader: "js" }));
  },
});

/** esbuild options shared by every build of the core; `target` "node" or "browser". */
export function common(target) {
  return {
    bundle: true,
    // packages/core has no node_modules of its own: resolve against the app, so app and core share one i18next/jsPDF.
    nodePaths: [appNodeModules],
    format: "esm",
    plugins: [locales, stub, dom(target)],
    loader: { ".css": "empty" },
    jsx: "automatic",
    legalComments: "eof",
    logLevel: "warning",
    define: {
      "import.meta.env": JSON.stringify({ MODE: "production", DEV: false, PROD: true }),
      __OGS_VERSION__: JSON.stringify(manifest.version),
    },
  };
}
