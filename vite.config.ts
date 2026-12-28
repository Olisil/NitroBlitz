import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

// "0.1.0" shows as "0.1"; a patch number shows only when it is not 0 (as in the other Nassau apps).
const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };
const version = pkg.version.replace(/\.0$/, "");

// No `base` here on purpose: Webflow Cloud sets it at build time from the mount path.
export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: { target: "es2022", chunkSizeWarningLimit: 1200 },
});
