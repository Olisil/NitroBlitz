import { clamp, fbm, lerp, noise2, smooth } from "./math";
import { KERB, meander, shoulder, SHOULDER, type Track } from "./track";

const cache = new WeakMap<object, Terrain>();
/** The land round a circuit. Built the first time it is needed and shared by physics and drawing. */
export function terrainOf(t: Track) {
  let q = cache.get(t.def);
  if (!q) cache.set(t.def, (q = new Terrain(t)));
  return q;
}

export class Terrain {
  readonly cell = 1.35;
  readonly x0: number; readonly z0: number;
  readonly nx: number; readonly nz: number;
  /** Height of the mesh, height to plant on (road shoulders included), distance to the road's edge. */
  readonly H: Float32Array; readonly P: Float32Array; readonly D: Float32Array;

  constructor(t: Track) {
    const M = 62, cell = this.cell, seed = t.def.seed;
    const xs = t.s.map((p) => p.x), zs = t.s.map((p) => p.z);
    this.x0 = Math.min(...xs) - M; this.z0 = Math.min(...zs) - M;
    const nx = (this.nx = Math.ceil((Math.max(...xs) + M - this.x0) / cell)), nz = (this.nz = Math.ceil((Math.max(...zs) + M - this.z0) / cell));
    const B = 12, buckets = new Map<number, number[]>();
    const key = (i: number, j: number) => (i + 500) * 4096 + j + 500;
    t.s.forEach((p, i) => { const k = key(Math.floor(p.x / B), Math.floor(p.z / B)); (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(i); });
    const ravines = t.jumps.map((j) => ({ p: t.point((j.a + j.b) / 2), half: j.gap / 2 - 0.4 }));
    const brooks = t.streams.map((s) => ({ p: t.point(s.mid), half: s.width / 2 }));
    // Beds are cut freely beside their own crossing, but never undermine another part of the lap.
    const own = t.s.map((_, i) => t.jumps.some((j) => Math.abs(t.delta((j.a + j.b) / 2, i * t.ds)) < 42) || t.streams.some((q) => Math.abs(t.delta(q.mid, i * t.ds)) < 34));
    this.H = new Float32Array((nx + 1) * (nz + 1)); this.P = new Float32Array(this.H.length); this.D = new Float32Array(this.H.length);

    for (let jj = 0; jj <= nz; jj++) for (let ii = 0; ii <= nx; ii++) {
      const x = this.x0 + ii * cell, z = this.z0 + jj * cell, at = jj * (nx + 1) + ii;
      let other = 1e9, bd = 1e9, ws = 0, hs = 0, low = 1e9, edge = -1e9;
      const bx = Math.floor(x / B), bz = Math.floor(z / B);
      for (let r = 0; r <= 6 && (r < 2 || bd > (r - 1) * B); r++) {
        for (let i = -r; i <= r; i++) for (let k = -r; k <= r; k++) {
          if (Math.max(Math.abs(i), Math.abs(k)) !== r) continue;
          for (const q of buckets.get(key(bx + i, bz + k)) ?? []) {
            const p = t.s[q];
            if (p.gap >= 0) continue;
            const d = Math.hypot(p.x - x, p.z - z), side = (x - p.x) * p.tz - (z - p.z) * p.tx;
            const lim = t.half + KERB + (side > 0 ? p.runL : p.runR), e = d - lim;
            const y = p.y + p.bank * clamp(side, -lim, lim);
            if (e < bd) { bd = e; edge = y; }
            if (!own[q] && e < other) other = e;
            if (e < 2.1) low = Math.min(low, y);
            const w = 1 / Math.max(0.3, e) ** 3;
            ws += w; hs += w * y;
          }
        }
      }
      const isl = 26 + fbm(x / 34 + seed, z / 34) * 30;
      let h = ws ? hs / ws : 6;
      // Knolls away from the road, and the odd outcrop.
      h += smooth(4, 18, bd) * ((fbm(x / 26 + seed, z / 26 + 7) - 0.42) * 8 + Math.max(0, noise2(x / 13, z / 13 + seed) - 0.62) * 13);
      h += (noise2(x / 3.2, z / 3.2) - 0.5) * 0.4 * smooth(2.5, 7, bd);
      h = lerp(h, -9 + noise2(x / 7, z / 7) * 3, smooth(isl - 9, isl + 5, bd));
      const shield = smooth(0.8, 7, other);
      for (const r of ravines) {
        const v = Math.abs((x - r.p.x) * r.p.tz - (z - r.p.z) * r.p.tx);
        const u = Math.abs((x - r.p.x) * r.p.tx + (z - r.p.z) * r.p.tz + (noise2(x / 9, z / 9 + 3) - 0.5) * 5 * smooth(9, 20, v));
        h = lerp(h, -3 + noise2(x / 4, z / 4) * 1.6, smooth(r.half + 1.6, r.half - 0.9, u) * (1 - smooth(52, 74, v)) * shield);
      }
      for (const r of brooks) {
        const v = (x - r.p.x) * r.p.tz - (z - r.p.z) * r.p.tx, u = Math.abs((x - r.p.x) * r.p.tx + (z - r.p.z) * r.p.tz - meander(v));
        h -= smooth(r.half + 1.8, r.half - 0.6, u) * (1 - smooth(60, 80, Math.abs(v))) * 0.95 * shield;
      }
      if (low < 1e8) h = Math.min(h, low - 0.45);
      this.H[at] = h; this.D[at] = bd;
      this.P[at] = bd > 0 && bd < SHOULDER ? Math.max(h, edge + shoulder(bd)) : h;
    }
  }
  private mix(A: Float32Array, x: number, z: number) {
    const fi = clamp((x - this.x0) / this.cell, 0, this.nx - 1.001), fj = clamp((z - this.z0) / this.cell, 0, this.nz - 1.001);
    const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j, q = j * (this.nx + 1) + i, r = q + this.nx + 1;
    return lerp(lerp(A[q], A[q + 1], u), lerp(A[r], A[r + 1], u), v);
  }
  height(x: number, z: number) { return this.mix(this.H, x, z); }
  plant(x: number, z: number) { return this.mix(this.P, x, z); }
  dist(x: number, z: number) { return this.mix(this.D, x, z); }
}
