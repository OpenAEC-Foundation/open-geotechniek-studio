/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tools from "./src/mcp/mcp-tools.json";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

export default defineConfig(async ({ mode }) => ({
  plugins: [react(), ...(mode === "platform" ? [{
    name: "openaec-platform",
    transformIndexHtml(html: string) {
      return html.replace(/\s*<script\b[^>]*id="openaec-analytics-loader"[^>]*><\/script>/g, "");
    },
    generateBundle() {
      this.emitFile({ type: "asset" as const, fileName: "mcp-tools.json", source: JSON.stringify(tools, null, 2) });
    },
  }] : [])],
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
