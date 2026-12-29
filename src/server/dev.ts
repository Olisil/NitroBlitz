import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { D1 } from "./api";

/** A database in memory with D1's interface and the real migration: for `npm run dev` and the tests. */
export function memoryDb(): D1 {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("migrations/0001_scores.sql", "utf8"));
  type V = (string | number)[];
  return {
    prepare: (sql) => ({
      bind: (...v) => ({
        all: async <T,>() => ({ results: db.prepare(sql).all(...(v as V)) as T[] }),
        first: async <T,>() => (db.prepare(sql).get(...(v as V)) as T | undefined) ?? null,
        run: async () => db.prepare(sql).run(...(v as V)),
      }),
    }),
  };
}
let kept: D1 | null = null;
export const devDb = () => (kept ??= memoryDb());
