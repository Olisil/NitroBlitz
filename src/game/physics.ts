import { clamp, lerp, wrapAngle } from "./math";
import { GRAVITY, type Ground, type Track } from "./track";
import { grip, SURFACES, type SurfaceId, type Weather } from "./surface";

export interface Controls {
  /** −1 right … 1 left */
  steer: number;
  throttle: number;
  brake: number;
  handbrake: boolean;
}

export type Drive = "RWD" | "AWD" | "FWD";

export interface CarSpec {
  id: string;
  name: string;
  drive: Drive;
  /** Relative engine power, tyre grip and mass; all sit close to 1 so races stay even. */
  power: number;
  grip: number;
  mass: number;
}

export const SPECS: CarSpec[] = [
  { id: "falk", name: "Falk", drive: "RWD", power: 1.03, grip: 1.0, mass: 1.0 },
  { id: "orkan", name: "Orkan", drive: "AWD", power: 0.99, grip: 1.0, mass: 1.04 },
  { id: "varg", name: "Varg", drive: "RWD", power: 1.06, grip: 0.98, mass: 1.02 },
  { id: "sork", name: "Sork", drive: "FWD", power: 0.99, grip: 1.03, mass: 0.96 },
];

export interface Wheel {
  lx: number; lz: number;
  comp: number;
  load: number;
  wet: number;
  surface: SurfaceId;
  /** Sliding speed of the rubber over the ground, m/s. */
  slip: number;
  spin: number;
  gy: number;
  grounded: boolean;
}

export const CAR = { len: 4.75, wid: 1.98, wheelR: 0.34, front: 1.38, rear: 1.36, track: 0.84, hcg: 0.4 };
const M = 1150, REST = 0.62, K = 62000, C = 5200, P0 = 372000, FMAX = 11800, BRAKE = 17500, DRAG = 0.85;
export const RIDE = REST - (M * GRAVITY) / 4 / K; // height of the body origin over the road at rest

const g0 = (): Ground => ({ s: 0, d: 0, h: 0, gx: 0, gz: 0, surface: "asphalt", gap: -1, wall: 8, idx: 0 });

export class Car {
  x = 0; y = 0; z = 0;
  vx = 0; vy = 0; vz = 0;
  yaw = 0; pitch = 0; roll = 0;
  wy = 0; wp = 0; wr = 0;
  steer = 0;
  steerInput = 0;
  rpm = 0; gear = 1;
  speed = 0; vf = 0; vl = 0;
  idx = 0; s = 0; d = 0;
  /** Metres driven past the start line, laps included. */
  progress = 0;
  airborne = false;
  airTime = 0;
  /** Seconds since the car dropped into a ravine; 0 while it is on the road. */
  fallen = 0;
  scrape = 0;
  /** Set by hits, read and cleared by sound and effects. */
  impact = 0;
  landed = 0;
  splash = 0;
  drift = 0;
  brakeLight = 0;
  resets = 0;
  readonly wheels: Wheel[];
  private readonly g = g0();
  private lastS = 0;

  constructor(readonly spec: CarSpec, readonly track: Track, public weather: Weather) {
    this.wheels = [
      [CAR.track, CAR.front], [-CAR.track, CAR.front], [CAR.track, -CAR.rear], [-CAR.track, -CAR.rear],
    ].map(([lx, lz]) => ({ lx, lz, comp: 0, load: 0, wet: 0, surface: "asphalt" as SurfaceId, slip: 0, spin: 0, gy: 0, grounded: true }));
  }

  place(s: number, d: number, speed = 0) {
    const p = this.track.point(s, d);
    this.x = p.x; this.z = p.z; this.y = p.y + RIDE;
    this.yaw = p.yaw;
    this.vx = p.tx * speed; this.vz = p.tz * speed; this.vy = 0;
    this.pitch = this.roll = this.wy = this.wp = this.wr = 0;
    this.steer = this.steerInput = 0;
    this.idx = this.track.index(s);
    this.s = this.lastS = this.track.wrap(s); this.d = d;
    this.fallen = 0; this.airborne = false; this.airTime = 0;
  }

  /** Back on the road; after a ravine that is on its far side, so nobody gets stuck before it. */
  recover() {
    const t = this.track;
    let s = this.s;
    for (const j of t.jumps) {
      const into = t.delta(j.a, s);
      if (into > -4 && into < j.gap + 5) s = j.b + 5;
    }
    const gain = t.delta(this.lastS, s);
    this.progress += gain;
    this.place(s, clamp(this.d, -t.half * 0.5, t.half * 0.5), 6);
    this.resets++;
  }

  step(dt: number, c: Controls) {
    const t = this.track, sp = this.spec;
    if (this.fallen > 0) {
      this.fallen += dt;
      this.vy -= GRAVITY * dt;
      this.vx *= 1 - 2.5 * dt; this.vz *= 1 - 2.5 * dt;
      this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
      this.pitch -= 0.5 * dt; this.yaw += this.wy * dt;
      this.speed = 0;
      if (this.fallen > 1.7) this.recover();
      return;
    }
    const m = M * sp.mass, Iz = m * 1.75, Ip = m * 1.7, Ir = m * 0.55;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const vf = this.vx * sin + this.vz * cos; // forward
    const vl = this.vx * cos - this.vz * sin; // left
    const speed = Math.hypot(vf, vl);
    this.vf = vf; this.vl = vl; this.speed = speed;

    // Steering: keys are eased in, and at speed the wheels turn only as far as the tyres can use.
    this.steerInput += clamp(c.steer - this.steerInput, -dt * (c.steer === 0 ? 9 : 6.5), dt * (c.steer === 0 ? 9 : 6.5));
    const slide = speed > 4 && vf > 0 ? Math.atan2(vl, vf) : 0;
    const reach = Math.min(0.56, (CAR.front + CAR.rear) * 15 / Math.max(1, vf * vf) + 0.15);
    // The car helps by steering into a slide, about as much as a relaxed driver would.
    const target = clamp(this.steerInput * reach + slide * 0.62 - this.wy * 0.035, -0.62, 0.62);
    this.steer += clamp(target - this.steer, -dt * 7, dt * 7);

    let throttle = c.throttle, brake = c.brake, reverse = 0;
    if (c.brake > 0 && vf < 1.2 && c.throttle < 0.1) {
      reverse = c.brake;
      brake = vf > 0.4 ? c.brake : 0;
    }
    if (vf < -0.8 && c.throttle > 0) brake = Math.max(brake, c.throttle);
    this.brakeLight = brake > 0.05 || c.handbrake ? 1 : 0;

    const drive = Math.min(FMAX, (P0 * sp.power) / Math.max(6, Math.abs(vf))) * throttle - (vf > -9 ? 7000 * reverse : 0);
    const share = sp.drive === "RWD" ? [0, 0.5] : sp.drive === "FWD" ? [0.5, 0] : [0.2, 0.3];

    let Fx = 0, Fz = 0, Fy = 0, Tz = 0, Tp = 0, Tr = 0, contacts = 0, gaps = 0, drag = 0, splashDrag = 0, maxSlip = 0;
    const gnd = this.g;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const wx = this.x + sin * w.lz + cos * w.lx, wz = this.z + cos * w.lz - sin * w.lx;
      t.ground(wx, wz, this.idx, gnd);
      const wyAt = this.y + this.pitch * w.lz + this.roll * w.lx;
      let comp = gnd.gap >= 0 ? 0 : REST - (wyAt - gnd.h);
      if (gnd.gap >= 0) gaps++;
      if (comp > 0.42) {
        // Bump stop: the road always wins.
        comp = 0.42;
      }
      w.surface = gnd.surface;
      w.gy = gnd.h;
      if (comp <= 0) {
        w.comp = 0; w.load = 0; w.slip = 0; w.grounded = false;
        w.spin = throttle * 14;
        w.wet = Math.max(0, w.wet - 0.1 * dt);
        continue;
      }
      contacts++;
      w.grounded = true;
      const hdot = this.vx * gnd.gx + this.vz * gnd.gz;
      const cdot = hdot - (this.vy + this.wp * w.lz + this.wr * w.lx);
      const N = clamp(K * comp + C * cdot, 0, 52000);
      w.comp = comp; w.load = N;
      Fy += N; Tp += N * w.lz; Tr += N * w.lx;
      Fx -= N * gnd.gx; Fz -= N * gnd.gz;

      const front = i < 2;
      const cl = vl + this.wy * w.lz, cf = vf - this.wy * w.lx;
      const sd = front ? Math.sin(this.steer) : 0, cd = front ? Math.cos(this.steer) : 1;
      const rf = cf * cd + cl * sd, rl = cl * cd - cf * sd;
      const surf = SURFACES[gnd.surface];
      w.wet = clamp(w.wet + surf.wet * dt * (this.weather === "rain" && surf.wet < 0 ? 0.4 : 1), 0, 1);
      let mu = grip(gnd.surface, speed, w.wet, this.weather) * sp.grip * (front ? 1 : 1.06);
      const cap = mu * N;
      const hold = (m / 4) / dt;
      let fl = drive * share[front ? 0 : 1];
      const want = brake * BRAKE * (front ? 0.31 : 0.19);
      const pull = Math.abs(fl) / Math.max(1, cap);
      w.spin = 0;
      if (want > 0) fl -= Math.sign(rf) * Math.min(want, Math.abs(rf) * hold * 0.6);
      let side = 1;
      if (c.handbrake && !front) {
        fl = -Math.sign(rf) * Math.min(cap * 0.62, Math.abs(rf) * hold * 0.6);
        side = 0.4;
      }
      if (Math.abs(fl) > cap * 0.96) {
        // Wheelspin or lock-up: less drive and much less side grip.
        const over = clamp(Math.abs(fl) / Math.max(1, cap) - 0.96, 0, 1);
        if (want === 0 && pull > 0.96) w.spin = over * 12 + 2;
        fl = Math.sign(fl) * cap * (0.96 - 0.12 * over);
        side *= 0.8 - 0.2 * over;
      } else side *= Math.sqrt(Math.max(0.12, 1 - (fl / Math.max(1, cap)) ** 2 * 0.9));
      const alpha = Math.atan2(rl, Math.abs(rf) + 0.6);
      const a = Math.abs(alpha) / 0.145;
      // Tyre curve: climbs to its best at about 8 degrees of slip, then gives way softly.
      const shape = a < 1 ? a * (1.5 - 0.5 * a * a) : 1 - 0.2 * clamp((a - 1) / 3.2, 0, 1);
      let ft = -Math.sign(rl) * Math.min(cap * shape * side, Math.abs(rl) * hold * 0.55);
      w.slip = Math.max(Math.abs(rl) * (a > 1.05 ? 1 : 0), c.handbrake && !front ? Math.abs(rf) : 0, w.spin);
      maxSlip = Math.max(maxSlip, w.slip);
      const bf = fl * cd - ft * sd, bl = fl * sd + ft * cd;
      Fx += bf * sin + bl * cos;
      Fz += bf * cos - bl * sin;
      Tz += bl * w.lz - bf * w.lx;
      Tp += bf * CAR.hcg * 0.55;
      Tr += bl * CAR.hcg * 0.5;
      drag += surf.drag / 4;
      splashDrag += surf.splash / 4;
      if (gnd.surface === "water") this.splash = Math.max(this.splash, speed);
    }
    this.drift = contacts > 1 && speed > 7 ? Math.abs(slide) : 0;

    const wasAir = this.airborne;
    this.airborne = contacts === 0;
    if (this.airborne) {
      this.airTime += dt;
      // Nose follows the arc a little; spin fades so landings are survivable.
      const arc = Math.atan2(this.vy, Math.max(4, speed)) * 0.55;
      this.wp += ((arc - this.pitch) * 9 - this.wp * 3) * dt;
      this.wr += (-this.roll * 7 - this.wr * 2.5) * dt;
      this.wy *= 1 - 0.8 * dt;
    } else {
      if (wasAir && this.airTime > 0.25) this.landed = Math.max(this.landed, Math.min(1, -this.vy / 7));
      if (contacts > 2) this.airTime = 0;
    }

    // A deep slide straightens itself up a little, so a drift can be held with only four keys.
    const deep = Math.abs(slide) - (c.handbrake ? 0.75 : 0.3);
    if (deep > 0 && contacts > 2) Tz += Iz * Math.sign(slide) * Math.min(1, deep / 0.35) * Math.min(1, speed / 10) * 9.5;

    const down = 1.5 * speed * speed * (contacts > 0 ? 1 : 0);
    const air = DRAG * speed + (drag * m) / Math.max(1, speed) * (speed > 0.2 ? 1 : 0) * Math.min(1, speed) + splashDrag * m * 1.6;
    Fx -= this.vx * air; Fz -= this.vz * air;
    this.vx += (Fx / m) * dt; this.vz += (Fz / m) * dt;
    this.vy += ((Fy - down) / m - GRAVITY) * dt;
    this.wy += (Tz / Iz) * dt;
    if (contacts > 0) this.wy *= 1 - 1.1 * dt;
    this.wp += (Tp / Ip) * dt; this.wr += (Tr / Ir) * dt;
    this.wp *= 1 - 2.2 * dt; this.wr *= 1 - 3 * dt;
    this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
    this.yaw = wrapAngle(this.yaw + this.wy * dt);
    this.pitch = clamp(this.pitch + this.wp * dt, -0.6, 0.6);
    this.roll = clamp(this.roll + this.wr * dt, -0.45, 0.45);

    // Where we are on the lap, and the hard floor.
    t.ground(this.x, this.z, this.idx, gnd);
    this.idx = gnd.idx; this.s = gnd.s; this.d = gnd.d;
    this.progress += t.delta(this.lastS, gnd.s);
    this.lastS = gnd.s;
    if (gnd.gap < 0) {
      const floor = gnd.h + 0.2;
      if (this.y < floor - 0.75 && gaps > 0) return this.drop();
      if (this.y < floor - 0.75 && this.airTime > 0.1) return this.drop();
      if (this.y < floor) {
        this.y = floor;
        if (this.vy < 0) this.vy *= -0.12;
      }
    } else if (this.y < gnd.h - 1.6) return this.drop();
    this.walls(gnd);

    this.engine(throttle, maxSlip, dt);
    this.scrape = Math.max(0, this.scrape - dt * 5);
  }

  private drop() {
    this.fallen = 0.001;
    this.impact = Math.max(this.impact, 0.8);
    this.vx *= 0.15; this.vz *= 0.15;
    this.vy = Math.min(this.vy, -1);
  }

  /** Keeps all four corners inside the walls, with a glancing, forgiving bounce. */
  private walls(gnd: Ground) {
    const t = this.track, p = t.s[gnd.idx];
    const lx = p.tz, lz = -p.tx; // left normal of the road
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let deep = 0, rx = 0, rz = 0, sgn = 0;
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const ox = (sin * a * CAR.len + cos * b * CAR.wid) / 2, oz = (cos * a * CAR.len - sin * b * CAR.wid) / 2;
      // Corner in lap terms: near enough with the centre's own cross-section and curvature.
      const u = ox * p.tx + oz * p.tz;
      const d = gnd.d + ox * lx + oz * lz + 0.5 * p.k * u * u * -1;
      const run = d > 0 ? p.runL : p.runR;
      const over = Math.abs(d) - (t.half + 1.15 + run);
      if (over > deep) (deep = over), (rx = ox), (rz = oz), (sgn = Math.sign(d));
    }
    if (!deep) return;
    const nx = -lx * sgn, nz = -lz * sgn;
    this.x += nx * deep; this.z += nz * deep;
    const vx = this.vx + this.wy * rz, vz = this.vz - this.wy * rx;
    const vn = vx * nx + vz * nz;
    if (vn >= 0) return;
    const m = M * this.spec.mass, Iz = m * 1.75;
    const rn = rz * nx - rx * nz;
    const j = (-(1 + 0.22) * vn) / (1 / m + (rn * rn) / Iz);
    const tx = -nz, tz = nx, vt = vx * tx + vz * tz, rt = rz * tx - rx * tz;
    const jt = clamp(-vt / (1 / m + (rt * rt) / Iz), -j * 0.16, j * 0.16);
    this.vx += (j * nx + jt * tx) / m; this.vz += (j * nz + jt * tz) / m;
    this.wy += ((j * rn + jt * rt) / Iz) * 0.75;
    this.impact = Math.max(this.impact, clamp((-vn - 1) / 11, 0, 1));
    this.scrape = Math.min(1, Math.max(this.scrape, Math.abs(vt) / 22));
  }

  private engine(throttle: number, slip: number, dt: number) {
    const v = Math.abs(this.vf) + Math.min(9, slip) * throttle * 0.6;
    const tops = [0, 11, 18, 26, 35, 45, 58];
    if (v > tops[this.gear] * 0.97 && this.gear < 6) this.gear++;
    else if (this.gear > 1 && v < tops[this.gear - 1] * 0.72) this.gear--;
    const want = clamp(0.2 + 0.8 * (v / tops[this.gear]), 0.2, 1.04) + (this.airborne ? throttle * 0.2 : 0);
    this.rpm = lerp(this.rpm, want, 1 - Math.exp(-dt * 14));
  }
}

/** Two cars touching: boxes on the ground plane, pushed apart along the shallowest side. */
export function collide(a: Car, b: Car) {
  if (a.fallen || b.fallen || Math.abs(a.y - b.y) > 1.2) return;
  const dx = b.x - a.x, dz = b.z - a.z;
  if (dx * dx + dz * dz > 27) return;
  const axes = [a, b].flatMap((c) => {
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
    return [[s, k], [k, -s]];
  });
  const hl = CAR.len / 2, hw = CAR.wid / 2;
  const ext = (c: Car, ax: number, az: number) => {
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
    return hl * Math.abs(s * ax + k * az) + hw * Math.abs(k * ax - s * az);
  };
  let best = Infinity, nx = 0, nz = 0;
  for (const [ax, az] of axes) {
    const dist = dx * ax + dz * az;
    const o = ext(a, ax, az) + ext(b, ax, az) - Math.abs(dist);
    if (o <= 0) return;
    if (o < best) (best = o), (nx = ax * Math.sign(dist || 1)), (nz = az * Math.sign(dist || 1));
  }
  // Contact point: midway, pulled to within both bodies.
  const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2;
  const rel = (c: Car) => {
    let ox = cx - c.x, oz = cz - c.z;
    const l = Math.hypot(ox, oz) || 1, q = Math.min(1, 2 / l);
    return [ox * q, oz * q];
  };
  const [ax, az] = rel(a), [bx, bz] = rel(b);
  const ma = M * a.spec.mass, mb = M * b.spec.mass, ia = ma * 1.75, ib = mb * 1.75;
  a.x -= nx * best * 0.5; a.z -= nz * best * 0.5;
  b.x += nx * best * 0.5; b.z += nz * best * 0.5;
  const vx = b.vx + b.wy * bz - a.vx - a.wy * az, vz = b.vz - b.wy * bx - a.vz + a.wy * ax;
  const vn = vx * nx + vz * nz;
  if (vn >= 0) return;
  const ra = az * nx - ax * nz, rb = bz * nx - bx * nz;
  const j = (-(1 + 0.25) * vn) / (1 / ma + 1 / mb + (ra * ra) / ia + (rb * rb) / ib);
  a.vx -= (j * nx) / ma; a.vz -= (j * nz) / ma; b.vx += (j * nx) / mb; b.vz += (j * nz) / mb;
  a.wy -= ((j * ra) / ia) * 0.6; b.wy += ((j * rb) / ib) * 0.6;
  const hit = clamp((-vn - 0.8) / 9, 0, 1);
  a.impact = Math.max(a.impact, hit); b.impact = Math.max(b.impact, hit);
}
