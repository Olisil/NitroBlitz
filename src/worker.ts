/**
 * Webflow Cloud (Cloudflare Workers) entry. Answers <mount path>/api/* (the shared leaderboard,
 * src/server/api.ts) and hands every other request to the built game. Times are stored in the app's
 * SQLite database (binding DB, declared in wrangler.json; migrations/ runs on deploy).
 */
import { handleApi, type D1 } from "./server/api";

interface Env { ASSETS: { fetch(request: Request): Promise<Response> }; DB?: D1 }

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (/\/api\//.test(new URL(request.url).pathname)) {
      try {
        const r = await handleApi(request, env.DB);
        if (r) return r;
      } catch (e) {
        console.error(e);
        return new Response('{"error":"server"}', { status: 500, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
      }
    }
    return env.ASSETS.fetch(request);
  },
};
