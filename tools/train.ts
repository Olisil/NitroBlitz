/**
 * Trains the computer driver. Each candidate brain drives every circuit in the game's own
 * physics, wet and dry; the quickest clean ones shape the next generation (cross-entropy method).
 *
 *   npx tsx tools/train.ts [generations] [population]
 */
import { writeFileSync } from "node:fs";
import { rng } from "../src/game/math";
import { Race } from "../src/game/race";
import { TRACKS } from "../src/game/tracks";
import type { Brain } from "../src/game/ai";
import start from "../src/game/trained.json";

const GEN = Number(process.argv[2] ?? 12), POP = Number(process.argv[3] ?? 20);
const KEYS = ["pace", "look0", "look1", "gain", "damp", "early", "push"] as const;
const LOW: Brain = { pace: 0.85, look0: 2, look1: 0.12, gain: 0.7, damp: 0, early: 0, push: 0.1 };
const HIGH: Brain = { pace: 1.12, look0: 9, look1: 0.6, gain: 1.8, damp: 0.3, early: 12, push: 1.2 };
const rand = rng(2026);
const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-9)) * Math.cos(6.283 * rand());

/** Average lap time over all circuits, with seconds added for wall hits, falls and resets. */
export function cost(b: Brain) {
  let sum = 0;
  for (const track of TRACKS) for (const weather of ["dry", "rain"] as const) {
    const r = new Race({ track, weather, level: "hard", laps: 2, humans: [], opponents: 1, seed: 7 }, b, 1);
    const e = r.entries[0];
    let hits = 0;
    while (!e.finish && r.time < 170) {
      r.step([]);
      if (e.car.impact > 0.05) hits += e.car.impact * 4 + 0.4;
      e.car.impact = 0;
    }
    sum += (e.finish || 260) / 2 + hits + e.car.resets * 8;
  }
  return sum / (TRACKS.length * 2);
}

let mean: Brain = { ...start.expert };
const dev = Object.fromEntries(KEYS.map((k) => [k, (HIGH[k] - LOW[k]) * 0.2])) as unknown as Brain;
let best = { b: mean, c: cost(mean) };
console.log("start", best.c.toFixed(2));
for (let g = 0; g < GEN; g++) {
  const pop = Array.from({ length: POP }, (_, i) => {
    const b = { ...(i === 0 ? best.b : mean) };
    if (i) for (const k of KEYS) b[k] = Math.min(HIGH[k], Math.max(LOW[k], mean[k] + gauss() * dev[k]));
    return { b, c: cost(b) };
  }).sort((p, q) => p.c - q.c);
  if (pop[0].c < best.c) best = pop[0];
  const top = pop.slice(0, Math.ceil(POP / 4));
  for (const k of KEYS) {
    const m = top.reduce((s, p) => s + p.b[k], 0) / top.length;
    const v = Math.sqrt(top.reduce((s, p) => s + (p.b[k] - m) ** 2, 0) / top.length);
    mean[k] = m;
    dev[k] = 0.3 * dev[k] + 0.7 * v + (HIGH[k] - LOW[k]) * 0.006;
  }
  console.log(`gen ${g + 1}`, best.c.toFixed(2), JSON.stringify(best.b));
}
const round = Object.fromEntries(KEYS.map((k) => [k, Number(best.b[k].toFixed(4))]));
writeFileSync(new URL("../src/game/trained.json", import.meta.url), JSON.stringify({ expert: round }, null, 2) + "\n");
