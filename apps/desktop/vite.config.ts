/// <reference types="vitest" />
import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import tools from "./src/mcp/mcp-tools.json";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

export default defineConfig(async ({ mode }) => ({
  plugins: [react(), {
    name: "no-analytics-in-the-desktop-app",
    // @ts-expect-error process is a nodejs global
    transformIndexHtml: (html: string) => (process.env.TAURI_ENV_PLATFORM || mode === "platform" ? html.replace(/\s*<script\b[^>]*id="openaec-analytics-loader"[^>]*><\/script>/g, "") : html),
  }, ...(mode === "platform" ? [{
    name: "openaec-platform",
    enforce: "pre" as const,
    // The workplace has no network, so the part that saves comes along in the bundle.
    transform(code: string, id: string) {
      if (!/\/openaec-kit\/file\.ts$/.test(id)) return;
      const load = 'fetch(new URL("./openaec-file.wasm", import.meta.url))';
      if (!code.includes(load)) throw new Error("openaec-kit/file.ts loads openaec-file.wasm in another way now");
      const wasm = readFileSync(new URL("./src/openaec-kit/openaec-file.wasm", import.meta.url)).toString("base64");
      return code.replace(load, `Promise.resolve(new Response(Uint8Array.from(atob("${wasm}"), (c) => c.charCodeAt(0))))`);
    },
    generateBundle() {
      this.emitFile({ type: "asset" as const, fileName: "mcp-tools.json", source: JSON.stringify(tools, null, 2) });
    },
  }] : [])],
  resolve: { alias: [{ find: /^@tauri-apps\/plugin-dialog$/, replacement: fileURLToPath(new URL("./src/utils/dialog.ts", import.meta.url)) }] },
  clearScreen: false,
  server: {
    port: 3020,
    strictPort: true,
    host: host || false,
    hmr: host
      ? { protocol: "ws", host, port: 3011 }
      : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test-setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    exclude: ["node_modules", "src-tauri"],
  },
}));
