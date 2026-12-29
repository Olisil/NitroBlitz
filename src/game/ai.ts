import { clamp, lerp, wrapAngle } from "./math";
import type { RacingLine } from "./line";
import { CAR, steerReach, type Car, type Controls } from "./physics";
import type { Track } from "./track";
import trained from "./trained.json";

export type Level = "easy" | "medium" | "hard" | "expert";

/** What a driver has learned. The values come from tools/train.ts, which races them for real. */
export interface Brain {
  /** Share of the ideal cornering speed the driver dares to use. */
  pace: number;
  /** Looks this many metres ahead, plus so many seconds. */
  look0: number; look1: number;
  /** Steering strength towards the line, and damping of the yaw. */
  gain: number; damp: number;
  /** Metres of early braking, and how hard speed errors are corrected. */
  early: number; push: number;
}
export const EXPERT: Brain = trained.expert;

/**
 * The level sets how much of the trained pace is used and how often the driver slips up. They
 * drive the same cars with the same tyres as you: there is no hidden power or grip.
 */
export const LEVELS: Record<Level, { pace: [number, number]; error: number; wander: number; follow: number }> = {
  easy: { pace: [0.46, 0.61], error: 0.05, wander: 0.7, follow: 0.07 },
  medium: { pace: [0.53, 0.68], error: 0.03, wander: 0.45, follow: 0.06 },
  hard: { pace: [0.64, 0.79], error: 0.012, wander: 0.2, follow: 0.03 },
  expert: { pace: [0.77, 0.95], error: 0.005, wander: 0.1, follow: 0.01 },
};

export const RAYS = [-1.25, -0.8, -0.45, -0.2, 0, 0.2, 0.45, 0.8, 1.25];
const RANGE = 30;

export class Driver {
  /** Free distance along each ray, 0..1 of its range; drawn in the AI view. */
  readonly rays = new Float32Array(RAYS.length).fill(1);
  readonly out: Controls = { steer: 0, throttle: 0, brake: 0, handbrake: false };
  /** Point the driver is steering for, and the speed it wants. */
  aimX = 0; aimZ = 0; want = 0;
  private side = 0;
  private sideGoal = 0;
  private lapse = 0;
  private lapseKind = 0;
  private stuck = 0;
  private back = 0;
  private tick: number;
  private phase: number;

  constructor(
    readonly car: Car, readonly track: Track, readonly line: RacingLine, readonly brain: Brain,
    private pace: number, private level: { error: number; wander: number; follow: number }, private rand: () => number,
  ) {
    this.tick = Math.floor(rand() * 8);
    this.phase = rand() * 100;
  }

  /** `lead`: metres this car is ahead of the best human (negative when behind). */
  think(dt: number, time: number, cars: Car[], lead: number): Controls {
    const { car, track: t, brain: b, out } = this;
    if (car.fallen) {
      out.throttle = out.brake = out.steer = 0;
      return out;
    }
    if (this.tick++ % 8 === 0) this.look(cars);

    const v = Math.max(0, car.vf);
    // Small, human lapses: braking late or missing the apex, now and then.
    if (this.lapse > 0) this.lapse -= dt;
    else if (this.rand() < this.level.error * dt) {
      this.lapse = 0.5 + this.rand() * 0.9;
      this.lapseKind = this.rand() < 0.5 ? 1 : 2;
    }

    const nearJump = t.jumps.some((j) => { const q = t.delta(car.s, j.a); return q > -j.gap - 14 && q < 45; });
    this.side += clamp((nearJump ? 0 : this.sideGoal) - this.side, -dt * 3.2, dt * 3.2);

    const ld = b.look0 + b.look1 * v;
    const s = car.s + ld;
    const i = t.index(s);
    let off = this.line.off[i] + this.side;
    off += Math.sin(time * 0.35 + this.phase) * this.level.wander * (nearJump ? 0.3 : 1);
    if (this.lapse > 0 && this.lapseKind === 2 && !nearJump) off += Math.sign(car.d || 1) * 0.9;
    // Never turn in on a car that is already alongside.
    for (const o of cars) {
      if (o === car || o.fallen || Math.abs(o.y - car.y) > 2) continue;
      const u = t.delta(car.s, o.s);
      if (u < -5 || u > 5.6) continue;
      if (o.d > car.d) off = Math.min(off, o.d - 2.35);
      else off = Math.max(off, o.d + 2.35);
    }
    off = clamp(off, -t.half + 1.2, t.half - 1.2);
    const p = t.point(s, off);
    this.aimX = p.x; this.aimZ = p.z;
    const eta = wrapAngle(Math.atan2(p.x - car.x, p.z - car.z) - car.yaw);
    const dist = Math.hypot(p.x - car.x, p.z - car.z);
    const kap = (2 * Math.sin(eta)) / Math.max(4, dist);
    const reach = steerReach(v);
    const slide = v > 4 ? Math.atan2(car.vl, car.vf) : 0;
    const need = Math.atan(kap * (CAR.front + CAR.rear)) + kap * v * v * 0.0045;
    out.steer = clamp((need * b.gain - (car.wy - kap * v) * b.damp) / reach, -1, 1);

    // Speed: the slowest thing the line asks for within reach of the brakes.
    let pace = this.pace * b.pace;
    pace *= 1 + clamp(-lead / 110, -1, 0.8) * this.level.follow;
    let want = 99, tail = false;
    const ahead = b.early + v * 0.12;
    for (let q = 0; q <= 3; q++) want = Math.min(want, this.line.speed[t.index(car.s + (ahead * q) / 3)]);
    want *= pace;
    if (this.lapse > 0 && this.lapseKind === 1) want *= 1.07;
    // Never too slow for a jump.
    for (const j of t.jumps) {
      const q = t.delta(car.s, j.a);
      if (q > 0 && q < 60) want = Math.max(want, j.minSpeed + 2.5);
    }
    // Someone right in front and no way past: ease off instead of ramming.
    for (const o of cars) {
      if (o === car || o.fallen) continue;
      const gap = t.delta(car.s, o.s) - CAR.len - 0.7;
      if (gap > -2 && gap < 3 + v * 0.45 && Math.abs(o.d - car.d) < 2.15 && Math.abs(o.y - car.y) < 2 && !nearJump) {
        const v1 = Math.max(4, o.vf + gap * 0.75);
        if (v1 < want) (want = v1), (tail = true);
      }
    }
    this.want = want;
    const e = want - v;
    out.throttle = clamp(0.25 + e * b.push, 0, 1);
    if (Math.abs(slide) > 0.3) out.throttle *= 0.55;
    out.brake = e < -0.6 ? clamp(-e * (tail ? 0.45 : b.push * 0.7), 0, 1) : 0;
    if (out.brake) out.throttle = 0;
    if (car.airborne) { out.throttle = 0.6; out.brake = 0; }
    out.handbrake = false;

    // Wedged against something: reverse out; if that fails, ask for a reset.
    if (car.speed < 1.4 && time > 1.5) this.stuck += dt;
    else if (car.speed > 4) this.stuck = 0;
    if (this.stuck > 1.1 && this.back <= 0) { this.back = 1.1; this.stuck += 0.01; }
    if (this.back > 0) {
      this.back -= dt;
      out.throttle = 0; out.brake = 1; out.steer = -Math.sign(eta || 1) * 0.8;
    }
    if (this.stuck > 3 || (Math.abs(wrapAngle(car.yaw - t.point(car.s).yaw)) > 2 && car.speed < 3 && this.stuck > 2)) {
      car.recover();
      this.stuck = this.back = 0;
    }
    return out;
  }

  /** Nine feelers for walls and cars; a car straight ahead picks the side with more room. */
  private look(cars: Car[]) {
    const { car, track: t } = this;
    const near = cars.filter((o) => o !== car && !o.fallen && Math.abs(o.y - car.y) < 3 && Math.hypot(o.x - car.x, o.z - car.z) < RANGE + 3);
    let blocked: Car | null = null, bd = Infinity;
    RAYS.forEach((a, r) => {
      const dx = Math.sin(car.yaw + a), dz = Math.cos(car.yaw + a);
      let free = RANGE, idx = car.idx;
      for (let q = 3; q <= RANGE; q += 1.8) {
        const at = t.locate(car.x + dx * q, car.z + dz * q, idx, 4);
        idx = at.idx;
        const sm = t.s[idx];
        if (Math.abs(at.d) > t.half + 1.15 + (at.d > 0 ? sm.runL : sm.runR)) { free = q; break; }
      }
      for (const o of near) {
        const ox = o.x - car.x, oz = o.z - car.z, u = ox * dx + oz * dz, w = Math.abs(ox * dz - oz * dx);
        if (u > 0 && w < 1.5 && u - 1.5 < free) {
          free = Math.max(1, u - 1.5);
          if (Math.abs(a) < 0.5 && free < bd) (bd = free), (blocked = o);
        }
      }
      this.rays[r] = free / RANGE;
    });
    const line = this.line.off[t.index(car.s + 8)];
    const o = blocked as Car | null;
    if (o && (o.vf < car.vf + 1.5 || bd < 6) && bd < 7 + car.vf * 0.6) {
      const left = t.half - o.d, right = t.half + o.d;
      const roomL = left + (this.sideGoal > 0 ? 2 : 0), roomR = right + (this.sideGoal < 0 ? 2 : 0);
      const goal = roomL > roomR ? o.d + 2.7 : o.d - 2.7;
      this.sideGoal = clamp(goal, -t.half + 1.3, t.half - 1.3) - line;
    } else {
      // Leave room for a car alongside.
      let g = 0;
      for (const c of near) {
        const u = t.delta(car.s, c.s);
        if (Math.abs(u) < 5.5) {
          const gap = c.d - car.d;
          if (Math.abs(gap) < 3.2) g = car.d - Math.sign(gap || 1) * (3 - Math.abs(gap)) - line;
        }
      }
      this.sideGoal = lerp(this.sideGoal, g, g ? 0.8 : 0.12);
    }
  }
}
