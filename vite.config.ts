import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

// "0.1.0" shows as "0.1"; a patch number shows only when it is not 0 (as in the other Nassau apps).
const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };
const version = pkg.version.replace(/\.0$/, "");

/** Local stand-in for src/worker.ts: `npm run dev` answers api/* with the same handler, on a database in memory. */
function devApi(): Plugin {
  return {
    name: "nitroblitz-dev-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !/\/api\//.test(req.url)) return next();
        try {
          const [{ handleApi }, { devDb }] = await Promise.all([server.ssrLoadModule("/src/server/api.ts"), server.ssrLoadModule("/src/server/dev.ts")]);
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const body = req.method === "GET" ? undefined : Buffer.concat(chunks).toString("utf8");
          const r: Response | null = await handleApi(new Request(new URL(req.url, "http://localhost"), { method: req.method, headers: req.headers as Record<string, string>, body }), devDb());
          if (!r) return next();
          res.statusCode = r.status;
          r.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(await r.text());
        } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: String(e) })); }
      });
    },
  };
}

// No `base` here on purpose: Webflow Cloud sets it at build time from the mount path.
export default defineConfig({
  plugins: [react(), devApi()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: { target: "es2022", chunkSizeWarningLimit: 1200 },
});
