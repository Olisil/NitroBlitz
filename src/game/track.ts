import { clamp, lerp, noise2, rng, smooth } from "./math";
import type { SurfaceId } from "./surface";
import { terrainOf } from "./terrain";

export type ThemeId = "summer" | "autumn" | "dusk" | "winter";

/** A place on the lap is given as a fraction 0..1 of the control points' own spline. */
export interface TrackDef {
  id: string;
  name: string;
  theme: ThemeId;
  seed: number;
  /** Control points: x, z, height. The centre line is a closed spline through them. */
  points: [number, number, number][];
  half?: number;
  /** Ravines the road does not cross: you jump. Metre position is where the gap starts. */
  jumps?: { at: number; gap: number; lift?: number }[];
  /** Brooks that run straight across the road. */
  streams?: { at: number; width: number }[];
  /** Patches on the road: centre, lateral place (−1 right … 1 left), length and width radius. */
  patches?: { at: number; side: number; len: number; wide: number; kind: "water" | "oil" | "ice" }[];
  /** Run-off areas outside the kerb. */
  runoff?: { from: number; to: number; side: 1 | -1; width: number; kind: "grass" | "gravel" }[];
  /** Stretches of loose gravel, rally style. */
  gravel?: { from: number; to: number }[];
  /** Where the start line is painted. The grid lines up behind it. */
  start: number;
  laps: number;
}

export interface Sample {
  x: number; y: number; z: number;
  /** Tangent (horizontal, unit). The left-hand normal is (tz, −tx). */
  tx: number; tz: number;
  k: number;
  /** Banking: height gained per metre to the left. */
  bank: number;
  gap: number; // index of the jump, or −1
  stream: number; // index of the brook, or −1
  runL: number; runR: number;
  kindL: SurfaceId; kindR: SurfaceId;
  edgeL: Edge; edgeR: Edge;
  dirt: boolean;
}
/** What lines the road: nothing, a concrete wall, or stacks of tyres that fly when hit. */
export type Edge = "open" | "wall" | "tyres";
export interface Stack { x: number; y: number; z: number; idx: number; up: boolean }
export interface Drift { s: number; d: number; len: number; wide: number; high: number; seed: number }
/** Height of a drift at a point given in its own half-lengths: a soft mound with an uneven ridge. */
export function driftHeight(q: Drift, u: number, v: number) {
  const r = u * u + v * v;
  if (r >= 1) return 0;
  const k = 1 - r;
  return q.high * k * k * (3 - 2 * k) * (0.86 + 0.14 * Math.sin(u * 7 + q.seed) * Math.cos(v * 4 + q.seed));
}
/** Trees and boulders, as circles on the ground. */
export interface Solid { x: number; z: number; r: number }

export interface Ground {
  s: number;
  d: number;
  h: number;
  /** Height gradient in world x and z. */
  gx: number; gz: number;
  surface: SurfaceId;
  gap: number;
  /** Free half width towards the side the point is on (inner face of the wall). */
  wall: number;
  idx: number;
}

export const KERB = 1.15;
export const WALL_T = 0.45;
export const STEP = 1;
/** The verge outside an open edge: flat for two metres, then down to the land around it. */
export const SHOULDER = 4.4;
export const shoulder = (e: number) => (e < 2 ? -0.025 * e : -0.05 - ((e - 2) / (SHOULDER - 2)) * 0.75);
/** How a brook winds once it has left the road, by distance from the crossing. */
export const meander = (v: number) => Math.sin(v * 0.07) * 5 * smooth(10, 26, Math.abs(v));

export class Track {
  readonly def: TrackDef;
  readonly s: Sample[] = [];
  readonly n: number;
  readonly length: number;
  readonly ds: number;
  readonly half: number;
  readonly startS: number;
  readonly jumps: { a: number; b: number; gap: number; minSpeed: number }[] = [];
  readonly streams: { a: number; b: number; mid: number; width: number }[] = [];
  readonly patches: { s: number; d: number; len: number; wide: number; kind: "water" | "oil" | "ice"; seed: number }[] = [];

  readonly stacks: Stack[] = [];
  /** Snow banked up along the edges in winter: soft, but they hold a car back. */
  readonly drifts: Drift[] = [];
  private solids = new Map<number, Solid[]>();

  constructor(def: TrackDef) {
    this.def = def;
    this.half = def.half ?? 6.4;
    const raw = relax(spline(def.points), this.half + KERB + 5.5);
    // Even spacing along the curve.
    const L: number[] = [0];
    for (let i = 1; i <= raw.length; i++) {
      const a = raw[i - 1], b = raw[i % raw.length];
      L.push(L[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    this.length = L[raw.length];
    this.n = Math.round(this.length / STEP);
    this.ds = this.length / this.n;
    this.startS = def.start * this.length;
    let j = 0;
    const pts: [number, number, number][] = [];
    for (let i = 0; i < this.n; i++) {
      const t = i * this.ds;
      while (L[j + 1] < t) j++;
      const f = (t - L[j]) / (L[j + 1] - L[j]);
      const a = raw[j], b = raw[(j + 1) % raw.length];
      pts.push([lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)]);
    }
    const n = this.n;
    const at = (i: number) => pts[((i % n) + n) % n];
    for (let i = 0; i < n; i++) {
      const a = at(i - 1), b = at(i + 1);
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      this.s.push({
        x: pts[i][0], z: pts[i][1], y: pts[i][2], tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l,
        k: 0, bank: 0, gap: -1, stream: -1, runL: 0.3, runR: 0.3, kindL: "asphalt", kindR: "asphalt", edgeL: "open", edgeR: "open", dirt: false,
      });
    }
    for (let i = 0; i < n; i++) {
      const a = this.s[(i - 3 + n) % n], b = this.s[(i + 3) % n];
      this.s[i].k = Math.atan2(b.tx * a.tz - b.tz * a.tx, a.tx * b.tx + a.tz * b.tz) / (6 * this.ds);
    }
    // Corners lean gently inwards: a left turn (k > 0) is lower on the left.
    const bank = this.s.map((_, i) => {
      let m = 0;
      for (let q = -10; q <= 10; q++) m += this.s[(i + q + n) % n].k;
      return -clamp((m / 21) * 1.5, -0.07, 0.07);
    });
    bank.forEach((b, i) => (this.s[i].bank = b));

    const each = (from: number, to: number, f: (sm: Sample, m: number) => void) => {
      for (let m = Math.ceil(from / this.ds); m * this.ds <= to; m++) f(this.s[((m % n) + n) % n], m * this.ds);
    };
    for (const r of def.runoff ?? []) {
      const a = r.from * this.length;
      let b = r.to * this.length;
      if (b < a) b += this.length;
      each(a, b, (sm, m) => {
        const w = r.width * smooth(0, 14, m - a) * smooth(0, 14, b - m);
        if (r.side > 0) (sm.runL = Math.max(sm.runL, w)), (sm.kindL = r.kind);
        else (sm.runR = Math.max(sm.runR, w)), (sm.kindR = r.kind);
      });
    }
    (def.streams ?? []).forEach((st, i) => {
      const mid = st.at * this.length;
      each(mid - 16, mid + 16, (sm, m) => {
        const q = Math.abs(m - mid);
        sm.y -= 0.5 * (1 - smooth(st.width / 2, st.width / 2 + 11, q));
        if (q <= st.width / 2) sm.stream = i;
      });
      this.streams.push({ a: mid - st.width / 2, b: mid + st.width / 2, mid, width: st.width });
    });
    (def.jumps ?? []).forEach((jp, i) => {
      const a = jp.at * this.length, b = a + jp.gap;
      const lift = jp.lift ?? 1.7, run = 17, land = 24;
      each(a - run, b + land, (sm, m) => {
        sm.bank *= smooth(a - run - 0, a - run + 1, m) > 0 ? 0 : 1;
        if (m <= a) {
          const t = (m - (a - run)) / run;
          sm.y += lift * t * t * (1.45 - 0.45 * t);
        } else if (m >= b) {
          sm.y += lift * 0.5 * (1 - smooth(b, b + land, m));
        } else {
          sm.gap = i;
          sm.y += lift * lerp(1, 0.5, (m - a) / jp.gap);
        }
      });
      this.jumps.push({ a, b, gap: jp.gap, minSpeed: 0 });
    });
    for (const p of def.patches ?? []) {
      this.patches.push({ s: p.at * this.length, d: p.side * (this.half - 1), len: p.len, wide: p.wide, kind: p.kind, seed: this.patches.length * 7.3 + def.seed });
    }
    for (const jp of this.jumps) jp.minSpeed = this.needed(jp);
    for (const g of def.gravel ?? []) each(g.from * this.length, g.to * this.length, (sm) => (sm.dirt = true));

    // Tyre stacks outside the corners, where cars run wide. Concrete only where it is needed: by
    // the ravines, where the lap crosses itself, and along the start.
    this.s.forEach((sm, i) => {
      if (Math.abs(sm.k) < 1 / 30) return;
      for (let q = -5; q <= 9; q++) {
        const e = this.s[(i + q + n) % n];
        if (sm.k > 0) e.edgeR = "tyres"; else e.edgeL = "tyres";
      }
    });
    const wall = (from: number, to: number) => each(from, to, (sm) => (sm.edgeL = sm.edgeR = "wall"));
    for (const j of this.jumps) wall(j.a - 26, j.b + 30);
    wall(this.startS - 42, this.startS + 14);
    this.s.forEach((a, i) => {
      if (this.s.some((b, j) => Math.abs(this.delta(i * this.ds, j * this.ds)) > 60 && (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < 17 ** 2)) a.edgeL = a.edgeR = "wall";
    });
    // Brooks run free under open edges.
    this.s.forEach((a, i) => { if (this.streams.some((q) => Math.abs(this.delta(q.mid, i * this.ds)) < q.width / 2 + 2)) a.edgeL = a.edgeR = "open"; });
    if (def.theme === "winter") {
      const r = rng(def.seed * 13);
      for (const sg of [1, -1]) for (let m = 8 + r() * 10; m < this.length - 8; ) {
        const len = 3.5 + r() * 5.5, a = this.s[this.index(m)], clear = [-len, 0, len].every((q) => {
          const e = this.s[this.index(m + q)];
          return (sg > 0 ? e.edgeL : e.edgeR) !== "wall" && e.stream < 0 && e.gap < 0;
        });
        if (clear && !(Math.abs(a.k) > 1 / 22 && Math.sign(a.k) === sg)) {
          const wide = 1.5 + r() * 0.8;
          this.drifts.push({ s: m, d: sg * (this.half + 0.75 + r() * 0.6), len, wide, high: 0.38 + r() * 0.3, seed: r() * 90 });
        }
        m += len * 2 + 3 + r() * 16;
      }
    }
    for (const sg of [1, -1]) {
      let last = { x: 1e9, z: 1e9 };
      this.s.forEach((a, i) => {
        if ((sg > 0 ? a.edgeL : a.edgeR) !== "tyres") return;
        const w = this.half + KERB + (sg > 0 ? a.runL : a.runR), p = this.point(i * this.ds, sg * (w + 0.8));
        if (Math.hypot(p.x - last.x, p.z - last.z) < 1.05) return;
        last = p;
        this.stacks.push({ x: p.x, y: a.y + a.bank * sg * w - 0.02, z: p.z, idx: i, up: true });
      });
    }
  }

  addSolids(list: Solid[]) {
    this.solids.clear();
    for (const o of list) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const k = (Math.floor(o.x / 8) + i + 500) * 4096 + Math.floor(o.z / 8) + j + 500;
      (this.solids.get(k) ?? this.solids.set(k, []).get(k)!).push(o);
    }
  }
  solidsNear(x: number, z: number) {
    return this.solids.get((Math.floor(x / 8) + 500) * 4096 + Math.floor(z / 8) + 500);
  }
  /** The part of the lap a point really lies on, if any: used to catch short cuts. */
  roadAt(x: number, z: number, y: number) {
    let best = -1, bd = (this.half + 0.5) ** 2;
    this.s.forEach((p, i) => {
      const e = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (e < bd && p.gap < 0 && Math.abs(p.y - y) < 3) (bd = e), (best = i);
    });
    return best;
  }

  wrap(s: number) {
    return ((s % this.length) + this.length) % this.length;
  }
  /** Shortest signed distance from a to b along the lap. */
  delta(a: number, b: number) {
    let d = (b - a) % this.length;
    if (d > this.length / 2) d -= this.length;
    if (d < -this.length / 2) d += this.length;
    return d;
  }
  index(s: number) {
    return Math.floor(this.wrap(s) / this.ds) % this.n;
  }
  /** Point on the lap: metre s, lateral d (left positive). */
  point(s: number, d = 0) {
    const w = this.wrap(s) / this.ds;
    const i = Math.floor(w) % this.n, f = w - Math.floor(w);
    const a = this.s[i], b = this.s[(i + 1) % this.n];
    const tx = lerp(a.tx, b.tx, f), tz = lerp(a.tz, b.tz, f);
    const l = Math.hypot(tx, tz) || 1;
    return {
      x: lerp(a.x, b.x, f) + (tz / l) * d,
      z: lerp(a.z, b.z, f) - (tx / l) * d,
      y: lerp(a.y, b.y, f) + lerp(a.bank, b.bank, f) * d,
      tx: tx / l, tz: tz / l, yaw: Math.atan2(tx, tz),
    };
  }

  /** Where a world point is on the lap, searched from the last known sample. */
  locate(x: number, z: number, hint: number, span = 6): { idx: number; f: number; s: number; d: number } {
    const n = this.n;
    let best = hint, bd = Infinity;
    for (let q = -span; q <= span; q++) {
      const i = (hint + q + n * 2) % n;
      const p = this.s[i];
      const e = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (e < bd) (bd = e), (best = i);
    }
    const p0 = this.s[best];
    const along = (x - p0.x) * p0.tx + (z - p0.z) * p0.tz;
    const i = along >= 0 ? best : (best - 1 + n) % n;
    const a = this.s[i], b = this.s[(i + 1) % n];
    const ex = b.x - a.x, ez = b.z - a.z;
    const f = clamp(((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez), 0, 1);
    let tx = lerp(a.tx, b.tx, f), tz = lerp(a.tz, b.tz, f);
    const l = Math.hypot(tx, tz);
    tx /= l; tz /= l;
    const d = (x - lerp(a.x, b.x, f)) * tz - (z - lerp(a.z, b.z, f)) * tx;
    return { idx: i, f, s: (i + f) * this.ds, d };
  }

  patchAt(s: number, d: number) {
    for (const p of this.patches) {
      const u = this.delta(p.s, s) / p.len, v = (d - p.d) / p.wide;
      if (u * u + v * v < patchEdge(Math.atan2(v, u), p.seed) ** 2) return p.kind;
    }
    return null;
  }

  ground(x: number, z: number, hint: number, out: Ground, span = 6): Ground {
    const at = this.locate(x, z, hint, span);
    const a = this.s[at.idx], b = this.s[(at.idx + 1) % this.n];
    const { d, f } = at;
    const left = d >= 0;
    const run = left ? lerp(a.runL, b.runL, f) : lerp(a.runR, b.runR, f);
    const ad = Math.abs(d);
    const bank = lerp(a.bank, b.bank, f);
    const slope = (b.y - a.y) / this.ds;
    let h = lerp(a.y, b.y, f) + bank * d;
    const winter = this.def.theme === "winter", wild: SurfaceId = winter ? "powder" : "grass";
    let surface: SurfaceId = winter ? "snow" : a.dirt ? "dirt" : "asphalt";
    let gx = slope * a.tx + bank * a.tz, gz = slope * a.tz - bank * a.tx, gap = a.gap;
    const lim = this.half + KERB + run, e = ad - lim;
    if (e > 0 && gap < 0 || e > 2) {
      // Off the road: the verge, then the open land.
      const land = terrainOf(this), hs = lerp(a.y, b.y, f) + bank * lim * (left ? 1 : -1) + shoulder(e), ht = land.height(x, z);
      gap = -1;
      surface = wild;
      h = e < SHOULDER ? Math.max(hs, ht) : ht;
      if (e >= SHOULDER || ht > hs) {
        gx = (land.height(x + 0.6, z) - land.height(x - 0.6, z)) / 1.2;
        gz = (land.height(x, z + 0.6) - land.height(x, z - 0.6)) / 1.2;
      } else (gx = slope * a.tx), (gz = slope * a.tz);
      for (const st of this.streams) {
        const p = this.point(st.mid), v = (x - p.x) * p.tz - (z - p.z) * p.tx;
        if (Math.abs(v) < 80 && Math.abs((x - p.x) * p.tx + (z - p.z) * p.tz - meander(v)) < st.width / 2 + 0.3) surface = "water";
      }
    } else if (ad > this.half + KERB) surface = left ? a.kindL : a.kindR;
    else if (ad > this.half - 0.05 && !a.dirt) {
      surface = "kerb";
      h += 0.05 * Math.sin(clamp((ad - this.half) / KERB, 0, 1) * Math.PI);
    }
    if (e <= 0) {
      if (a.stream >= 0) surface = "water";
      else if (ad < this.half) surface = this.patchAt(at.s, d) ?? surface;
    }
    if (surface === "dirt" || surface === "grass") h += (noise2(x * 0.8, z * 0.8) - 0.5) * (surface === "dirt" ? 0.045 : 0.09);
    if (this.drifts.length && ad > this.half - 2.6 && ad < this.half + 4.2) for (const q of this.drifts) {
      if ((q.d > 0) !== left) continue;
      const u = this.delta(q.s, at.s) / q.len, v = (d - q.d) / q.wide, up = driftHeight(q, u, v);
      if (up < 0.03) continue;
      const du = (driftHeight(q, u + 0.05, v) - up) / (0.05 * q.len), dv = (driftHeight(q, u, v + 0.05) - up) / (0.05 * q.wide);
      // The wheels sink in, so the car ploughs through instead of being thrown into the air.
      const firm = 0.3;
      h += up * firm; surface = "drift";
      gx += (du * a.tx + dv * a.tz) * firm; gz += (du * a.tz - dv * a.tx) * firm;
      break;
    }
    out.s = at.s; out.d = d; out.h = h; out.idx = at.idx;
    out.surface = surface;
    out.gap = gap;
    out.wall = lim;
    out.gx = gx; out.gz = gz;
    return out;
  }

  /** Lowest take-off speed that clears a jump, from the two edge heights and the ramp angle. */
  private needed(jp: { a: number; b: number; gap: number }) {
    const i = this.index(jp.a - 0.01), k = this.index(jp.b) + 1;
    const lip = this.s[i], back = this.s[(i - 2 + this.n) % this.n];
    const slope = (lip.y - back.y) / (2 * this.ds);
    const drop = lip.y - this.s[k % this.n].y;
    for (let v = 5; v < 60; v += 0.25) {
      const t = (jp.gap + 2.7) / v;
      if (drop + slope * v * t - 0.5 * GRAVITY * t * t > 0.05) return v;
    }
    return 60;
  }
}

export const GRAVITY = 11.5;

/** Outline of a puddle in polar form, 0.8–1.15 of its radius, so none is a plain ellipse. */
export function patchEdge(angle: number, seed: number) {
  return 0.96 + 0.1 * Math.sin(angle * 2 + seed) + 0.07 * Math.sin(angle * 3 - seed * 1.7) + 0.03 * Math.sin(angle * 5 + seed * 2.3);
}

/** Closed centripetal Catmull-Rom through the control points, 24 steps per span. */
function spline(p: [number, number, number][]) {
  const n = p.length, out: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const P = [p[(i - 1 + n) % n], p[i], p[(i + 1) % n], p[(i + 2) % n]];
    const t = [0, 0, 0, 0];
    for (let q = 1; q < 4; q++) t[q] = t[q - 1] + Math.sqrt(Math.hypot(P[q][0] - P[q - 1][0], P[q][1] - P[q - 1][1]));
    for (let q = 0; q < 24; q++) {
      const u = lerp(t[1], t[2], q / 24);
      const mix = (a: number[], b: number[], ta: number, tb: number) => a.map((v, c) => v + ((b[c] - v) * (u - ta)) / (tb - ta));
      const A1 = mix(P[0], P[1], t[0], t[1]), A2 = mix(P[1], P[2], t[1], t[2]), A3 = mix(P[2], P[3], t[2], t[3]);
      const B1 = mix(A1, A2, t[0], t[2]), B2 = mix(A2, A3, t[1], t[3]);
      const C = mix(B1, B2, t[1], t[2]);
      // Height eases between points instead of overshooting.
      const e = q / 24;
      out.push([C[0], C[1], lerp(p[i][2], p[(i + 1) % n][2], e * e * (3 - 2 * e))]);
    }
  }
  return out;
}

/** Opens up corners tighter than `rMin`, so the inside wall never folds over itself. */
function relax(p: [number, number, number][], rMin: number) {
  const n = p.length;
  // Even 1 m steps first: the smoothing then works alike everywhere.
  const cum = [0];
  for (let i = 1; i <= n; i++) cum.push(cum[i - 1] + Math.hypot(p[i % n][0] - p[i - 1][0], p[i % n][1] - p[i - 1][1]));
  const m = Math.round(cum[n]);
  let q: [number, number, number][] = [];
  let j = 0;
  for (let i = 0; i < m; i++) {
    const t = (i / m) * cum[n];
    while (cum[j + 1] < t) j++;
    const f = (t - cum[j]) / (cum[j + 1] - cum[j]);
    const a = p[j], b = p[(j + 1) % n];
    q.push([lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)]);
  }
  for (let it = 0; it < 900; it++) {
    const hot = new Uint8Array(m);
    let any = false;
    for (let i = 0; i < m; i++) {
      const a = q[(i - 3 + m) % m], b = q[i], c = q[(i + 3) % m];
      const ux = b[0] - a[0], uz = b[1] - a[1], vx = c[0] - b[0], vz = c[1] - b[1];
      const k = Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz)) / Math.hypot(ux, uz);
      if (k > 1 / rMin) {
        any = true;
        for (let w = -9; w <= 9; w++) hot[(i + w + m) % m] = 1;
      }
    }
    if (!any) break;
    q = q.map((v, i) => {
      if (!hot[i]) return v;
      const a = q[(i - 1 + m) % m], b = q[(i + 1) % m];
      return [v[0] * 0.4 + (a[0] + b[0]) * 0.3, v[1] * 0.4 + (a[1] + b[1]) * 0.3, v[2] * 0.4 + (a[2] + b[2]) * 0.3];
    });
  }
  return q;
}
