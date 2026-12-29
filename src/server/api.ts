import { boardKey, CARS, cleanName, FLOOR, SEASON, TOP, type Score } from "../lib/boards";

/** The part of Cloudflare's D1 that is used here. */
export interface D1 {
  prepare(sql: string): { bind(...v: unknown[]): { all<T>(): Promise<{ results: T[] }>; first<T>(): Promise<T | null>; run(): Promise<unknown> } };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function boards(db: D1) {
  const { results } = await db.prepare(
    "SELECT board, name, car, ms FROM (SELECT board, name, car, ms, at, ROW_NUMBER() OVER (PARTITION BY board ORDER BY ms, at) AS n FROM scores WHERE season = ?) WHERE n <= ? ORDER BY board, n",
  ).bind(SEASON, TOP).all<{ board: string; name: string; car: number; ms: number }>();
  const out: Record<string, Score[]> = {};
  for (const r of results) (out[r.board] ??= []).push({ name: r.name, car: r.car, time: r.ms / 1000 });
  return out;
}

/** Brake on floods, in memory only: addresses are never written down. */
const recent = new Map<string, number[]>();
function tooMany(who: string, now: number) {
  if (recent.size > 2000) recent.clear();
  const q = (recent.get(who) ?? []).filter((t) => now - t < 60_000);
  q.push(now); recent.set(who, q);
  return q.length > 12;
}

/** GET api/scores: every list. POST api/scores: one lap. Null for any other address. */
export async function handleApi(request: Request, db: D1 | undefined): Promise<Response | null> {
  if (!/\/api\/scores\/?$/.test(new URL(request.url).pathname)) return null;
  if (!db) return json({ error: "storage" }, 503);
  if (request.method === "GET") return json({ boards: await boards(db) });
  if (request.method !== "POST") return json({ error: "method" }, 405);
  if (!request.headers.get("content-type")?.includes("application/json")) return json({ error: "type" }, 415);
  const now = Date.now();
  if (tooMany(request.headers.get("cf-connecting-ip") ?? "local", now)) return json({ error: "slow" }, 429);
  const text = await request.text();
  let b: Record<string, unknown>;
  try { b = text.length < 1000 ? JSON.parse(text) : null; } catch { return json({ error: "body" }, 400); }
  if (!b || typeof b !== "object") return json({ error: "body" }, 400);
  const { track, weather, car, time, player } = b as { track: string; weather: string; car: number; time: number; player: string };
  const known = typeof track === "string" && Object.hasOwn(FLOOR, track) && (weather === "dry" || weather === "rain");
  if (!known || !Number.isInteger(car) || car < 0 || car >= CARS || typeof player !== "string" || !/^[0-9a-f]{32}$/.test(player)) return json({ error: "body" }, 400);
  if (typeof time !== "number" || !(time >= FLOOR[track] && time < 600)) return json({ error: "time" }, 400);
  const name = cleanName(b.name);
  if (!name) return json({ error: "name" }, 400);
  const board = boardKey(track, weather), ms = Math.round(time * 1000);
  await db.prepare(
    "INSERT INTO scores (season, board, player, name, car, ms, at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (season, board, player) DO UPDATE SET name = excluded.name, car = excluded.car, ms = excluded.ms, at = excluded.at WHERE excluded.ms < scores.ms",
  ).bind(SEASON, board, player, name, car, ms, now).run();
  const place = await db.prepare("SELECT COUNT(*) AS n FROM scores s JOIN scores m ON m.season = s.season AND m.board = s.board AND m.player = ? WHERE s.season = ? AND s.board = ? AND (s.ms < m.ms OR (s.ms = m.ms AND s.at < m.at))")
    .bind(player, SEASON, board).first<{ n: number }>();
  return json({ boards: await boards(db), place: (place?.n ?? 0) + 1 });
}
