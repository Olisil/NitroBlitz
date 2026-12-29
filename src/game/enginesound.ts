import { clamp, rng } from "./math";

/*
  Engine recordings, made rather than recorded. Each loop is a whole number of four-stroke cycles:
  every cylinder fires its own slightly different pressure pulse, and the pulses ring through an
  exhaust whose resonances stay put while the revs change. That is why several loops are made at
  different revs, as racing games do with real recordings, instead of stretching a single one.
*/
export interface EngineType {
  cylinders: number;
  /** Uneven firing within a cycle, as a share of the firing interval: a V8's burble. */
  uneven: number[];
  /** Exhaust resonances: frequency, sharpness, level. */
  pipes: [number, number, number][];
  rasp: number;
}
export const ENGINES: Record<string, EngineType> = {
  // Straight six: smooth and howling.
  vento: { cylinders: 6, uneven: [0, 0.02, -0.02, 0.015, 0, -0.02], pipes: [[105, 2.2, 0.9], [235, 3, 1], [520, 3.2, 0.95], [980, 3.5, 0.6], [1850, 3, 0.35], [3200, 2.5, 0.16]], rasp: 0.8 },
  // Big V8s: deep, with a beat between the banks.
  donner: { cylinders: 8, uneven: [0, 0.16, -0.05, 0.1, 0, -0.14, 0.06, -0.1], pipes: [[78, 2.2, 1.15], [165, 2.8, 1.1], [360, 3, 0.9], [760, 3.2, 0.6], [1500, 3, 0.34], [2700, 2.4, 0.16]], rasp: 1 },
  notturno: { cylinders: 8, uneven: [0, 0.07, -0.03, 0.05, 0, -0.06, 0.03, -0.05], pipes: [[92, 2.2, 1], [205, 2.8, 1.05], [450, 3.2, 1], [900, 3.4, 0.7], [1750, 3, 0.42], [3100, 2.4, 0.2]], rasp: 1.15 },
  // Four cylinders: hard-edged and busy.
  piccolo: { cylinders: 4, uneven: [0, 0.03, -0.02, 0.02], pipes: [[125, 2.4, 0.95], [270, 3, 1], [610, 3.4, 1], [1150, 3.6, 0.65], [2100, 3, 0.36], [3500, 2.4, 0.18]], rasp: 1.1 },
};
export const LAYERS = [1300, 2300, 3600, 5000, 6500, 8200];
export const REDLINE = 8300;

/** One seamless loop at fixed revs. `load`: foot down (true) or lifted. */
export function engineLoop(type: EngineType, rpm: number, load: boolean, sr: number, seed: number) {
  const r = rng(seed), cyc = 120 / rpm, cycles = Math.max(6, Math.round(0.75 / cyc)), n = Math.round(cycles * cyc * sr);
  const x = new Float32Array(n), N = type.cylinders, gap = n / cycles / N;
  const strength = Array.from({ length: N }, () => 0.86 + r() * 0.28);
  for (let c = 0; c < cycles; c++) for (let k = 0; k < N; k++) {
    const at = (c * N + k + type.uneven[k] + (r() - 0.5) * (load ? 0.012 : 0.05)) * gap;
    const amp = strength[k] * (load ? 0.94 + r() * 0.12 : 0.35 + r() * 0.5);
    // Blow-down: a steep rise, a quick fall, then a softer suction wave.
    const rise = sr * 0.00022, fall = Math.min(sr * 0.0021, gap * 0.34), len = Math.floor(Math.min(gap * 1.9, sr * 0.016));
    for (let i = 0; i < len; i++) {
      const q = ((Math.floor(at) + i) % n + n) % n;
      const pulse = (1 - Math.exp(-i / rise)) * Math.exp(-i / fall) - 0.42 * Math.exp(-(((i - fall * 3.1) / (fall * 1.5)) ** 2));
      x[q] += amp * (pulse + (r() - 0.5) * 0.5 * type.rasp * Math.exp(-i / (fall * 1.4)));
    }
  }
  // Ring through the pipes. Two laps of the loop let the filters settle, so its ends meet.
  const y = new Float32Array(n);
  for (const [f, q, g] of type.pipes) {
    const w = (2 * Math.PI * f) / sr, al = Math.sin(w) / (2 * q), a0 = 1 + al, b0 = al / a0, a1 = (-2 * Math.cos(w)) / a0, a2 = (1 - al) / a0;
    const level = g * (load ? 1 : f > 700 ? 0.3 : 0.85);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let lap = 0; lap < 2; lap++) for (let i = 0; i < n; i++) {
      const v = b0 * (x[i] - x2) - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = v;
      if (lap) y[i] += v * level * 2.4;
    }
  }
  for (let i = 0; i < n; i++) y[i] += x[i] * (load ? 0.2 : 0.07);
  // A silencer's echo, then the gentle squash of a loud thing heard close by.
  const D = Math.round(sr * 0.0071);
  const e = new Float32Array(n);
  for (let lap = 0; lap < 2; lap++) for (let i = 0; i < n; i++) e[i] = y[i] + 0.32 * e[(i - D + n) % n];
  let mean = 0, sum = 0;
  for (const v of e) mean += v / n;
  for (let i = 0; i < n; i++) sum += (e[i] - mean) ** 2;
  const k = (load ? 1.15 : 0.8) / Math.sqrt(sum / n);
  let out = 0;
  for (let i = 0; i < n; i++) { e[i] = Math.tanh((e[i] - mean) * k); out += e[i] * e[i]; }
  const level = 0.25 / Math.sqrt(out / n);
  for (let i = 0; i < n; i++) e[i] *= level;
  return e;
}

/** Equal-power shares of each layer at some revs. */
export function layerMix(rpm: number) {
  const g = LAYERS.map(() => 0), v = clamp(rpm, LAYERS[0], LAYERS[LAYERS.length - 1]);
  let i = 0;
  while (i < LAYERS.length - 2 && LAYERS[i + 1] < v) i++;
  const t = (v - LAYERS[i]) / (LAYERS[i + 1] - LAYERS[i]);
  g[i] = Math.cos((t * Math.PI) / 2); g[i + 1] = Math.sin((t * Math.PI) / 2);
  return g;
}
