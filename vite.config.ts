import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

/** In the built app the browser itself blocks every request to another host. (Dev needs inline scripts for hot reload.) */
const csp: Plugin = {
  name: "csp", apply: "build",
  transformIndexHtml: () => [{
    tag: "meta", injectTo: "head-prepend",
    attrs: {
      "http-equiv": "Content-Security-Policy",
      content: "default-src 'none'; script-src 'self'; worker-src 'self' blob:; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'",
    },
  }],
};

export default defineConfig({
  base: "./",
  plugins: [react(), csp],
  build: { target: "es2023", chunkSizeWarningLimit: 900 },
  test: { include: ["tests/**/*.test.{ts,tsx}"] },
});
