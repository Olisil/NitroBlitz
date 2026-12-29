import { clamp, lerp } from "./math";
import { CAR } from "./physics";
import { GRAVITY, type Track } from "./track";
import { grip, LATERAL, TRACTION, type Weather } from "./surface";

/** The racing line: lateral place and best speed for every metre of the lap. */
export interface RacingLine {
  off: Float32Array;
  speed: Float32Array;
  /** Curvature of the line itself, left positive. */
  k: Float32Array;
}

export function racingLine(t: Track, weather: Weather): RacingLine {
  const n = t.n;
  const lo = new Float32Array(n), hi = new Float32Array(n);
  const edge = t.half - CAR.wid / 2 - (t.drifts.length ? 1.1 : 0.35);
  lo.fill(-edge); hi.fill(edge);
  const span = (a: number, b: number, f: (i: number) => void) => {
    for (let m = Math.ceil(a / t.ds); m * t.ds <= b; m++) f(((m % n) + n) % n);
  };
  // Straight and central over the jumps.
  for (const j of t.jumps) span(j.a - 26, j.b + 16, (i) => ((lo[i] = Math.max(lo[i], -1.6)), (hi[i] = Math.min(hi[i], 1.6))));
  // Around puddles, oil and ice: on whichever side has more road.
  for (const p of t.patches) {
    const w = p.wide * 1.1 + CAR.wid / 2 + 0.15;
    span(p.s - p.len - 2, p.s + p.len + 2, (i) => {
      if (p.d >= 0) hi[i] = Math.max(Math.min(hi[i], p.d - w), -edge + 0.2);
      else lo[i] = Math.min(Math.max(lo[i], p.d + w), edge - 0.2);
    });
  }
  const off = new Float32Array(n);
  for (let i = 0; i < n; i++) off[i] = clamp(0, lo[i], hi[i]);
  const X = (i: number) => t.s[i].x + t.s[i].tz * off[i], Z = (i: number) => t.s[i].z - t.s[i].tx * off[i];
  for (const st of [16, 12, 8, 5, 3, 2]) {
    for (let it = 0; it < 260; it++) {
      for (let i = 0; i < n; i++) {
        const a = (i - st + n) % n, b = (i + st) % n, c = (i - 2 * st + 2 * n) % n, d = (i + 2 * st) % n;
        const px = (4 * (X(a) + X(b)) - X(c) - X(d)) / 6, pz = (4 * (Z(a) + Z(b)) - Z(c) - Z(d)) / 6;
        const s = t.s[i];
        off[i] = clamp(lerp(off[i], (px - s.x) * s.tz - (pz - s.z) * s.tx, 0.7), lo[i], hi[i]);
      }
    }
  }
  for (let it = 0; it < 12; it++) {
    const p = off.slice();
    for (let i = 0; i < n; i++) off[i] = p[i] * 0.5 + (p[(i - 1 + n) % n] + p[(i + 1) % n]) * 0.25;
  }

  const k = new Float32Array(n), seg = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i - 4 + n) % n, b = (i + 4) % n, j = (i + 1) % n;
    const ux = X(i) - X(a), uz = Z(i) - Z(a), vx = X(b) - X(i), vz = Z(b) - Z(i);
    k[i] = -Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz) / ((Math.hypot(ux, uz) + Math.hypot(vx, vz)) / 2);
    seg[i] = Math.hypot(X(j) - X(i), Z(j) - Z(i));
  }

  const surf = t.s.map((s, i) =>
    s.stream >= 0 ? ("water" as const) : t.patchAt(i * t.ds, off[i]) ?? (t.def.theme === "winter" ? ("snow" as const) : s.dirt ? ("dirt" as const) : ("asphalt" as const)));
  const mu = (i: number, v: number) => {
    // Tyres are still wet for a while after a brook.
    let wet = weather === "rain" ? 0.4 : 0;
    for (const st of t.streams) {
      const past = t.delta(st.b, i * t.ds);
      if (past > 0 && past < 60) wet = Math.max(wet, 1 - past / 75);
    }
    return grip(surf[i], v, wet, weather) * 0.94;
  };
  const speed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = 60;
    for (let it = 0; it < 12; it++) {
      const g = GRAVITY + 1.3e-3 * v * v;
      v = lerp(v, Math.min(60, Math.sqrt((mu(i, v) * LATERAL * g) / Math.max(1e-4, Math.abs(k[i])))), 0.6);
    }
    speed[i] = v;
  }
  const free = (i: number, v: number) => {
    const m = mu(i, v) * (GRAVITY + 1.3e-3 * v * v);
    return Math.sqrt(Math.max(0.04, 1 - ((v * v * Math.abs(k[i])) / (m * LATERAL)) ** 2)) * m * TRACTION;
  };
  const flight = new Uint8Array(n);
  for (const j of t.jumps) span(j.a - 3, j.b + 14, (i) => (flight[i] = 1));
  for (let pass = 0; pass < 3; pass++) {
    for (let q = 2 * n; q > 0; q--) {
      const i = q % n, j = (i + 1) % n;
      const dec = flight[i] ? 0.2 : free(j, speed[j]) * 0.82;
      speed[i] = Math.min(speed[i], Math.sqrt(speed[j] ** 2 + 2 * dec * seg[i]));
    }
    for (let q = 0; q < 2 * n; q++) {
      const i = q % n, j = (i + 1) % n;
      const acc = flight[i] ? 0 : Math.min(free(i, speed[i]) * 0.6, 14, 420 / Math.max(6, speed[i])) - speed[i] * speed[i] * 0.0009;
      speed[j] = Math.min(speed[j], Math.sqrt(Math.max(4, speed[i] ** 2 + 2 * acc * seg[i])));
    }
  }
  return { off, speed, k };
}
