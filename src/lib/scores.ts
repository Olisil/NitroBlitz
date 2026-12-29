import type { Score } from "./boards";

export type Boards = Record<string, Score[]>;
const url = `${import.meta.env.BASE_URL.replace(/\/?$/, "/")}api/scores`;
const get = (k: string) => { try { return localStorage.getItem(`nitroblitz:${k}`); } catch { return null; } };
const set = (k: string, v: string) => { try { localStorage.setItem(`nitroblitz:${k}`, v); } catch { /* private mode */ } };

export const storedName = () => get("name") ?? "";

/** A random number that lets this browser improve its own time instead of filling the list. */
function player() {
  let id = get("player");
  if (!id) { id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""); set("player", id); }
  return id;
}

/** All lists, or null where the game runs without its server: the leaderboard is then left out. */
export async function fetchBoards(): Promise<Boards | null> {
  try {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok || !r.headers.get("content-type")?.includes("json")) return null;
    return ((await r.json()) as { boards?: Boards }).boards ?? null;
  } catch { return null; }
}

export async function saveScore(s: Score & { track: string; weather: string }): Promise<{ boards: Boards; place: number } | "name" | null> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...s, player: player() }) });
    const a = (await r.json()) as { boards?: Boards; place?: number; error?: string };
    if (a.error === "name") return "name";
    if (!r.ok || !a.boards) return null;
    set("name", s.name);
    return { boards: a.boards, place: a.place ?? 0 };
  } catch { return null; }
}
