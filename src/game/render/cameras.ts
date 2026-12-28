import * as THREE from "three";
import { clamp, lerp, wrapAngle } from "../math";
import { RIDE, type Car } from "../physics";
import type { Track } from "../track";
import type { World } from "./world";

export const CAMERAS = ["chase", "far", "hood", "south", "west", "north", "east", "top", "map", "tv"] as const;
export type CameraId = (typeof CAMERAS)[number];
/** Compass bearing the fixed cameras look from. */
const FIXED: Partial<Record<CameraId, number>> = { south: 0.35, west: -1.22, north: Math.PI + 0.35, east: 1.92 };

/** One player's view. Each mode moves the same camera, so switching is a short glide. */
export class ViewCamera {
  readonly cam = new THREE.PerspectiveCamera(60, 1, 0.12, 1400);
  /** Extra turn from dragging the mouse, which fades away while driving. */
  orbit = 0;
  tiltBy = 0;
  private held = 0;
  private yaw = 0;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private fov = 60;
  private zoom = 30;
  private tv = -1;
  private shake = 0;
  private fresh = true;
  private last: CameraId | "" = "";
  private blend = 1;
  private readonly from = { p: new THREE.Vector3(), q: new THREE.Quaternion(), f: 60 };
  private readonly posts: THREE.Vector3[];

  constructor(readonly track: Track, readonly world: World) {
    // Trackside posts, outside the wall, one for every 80 metres or so.
    const n = Math.max(6, Math.round(track.length / 80));
    this.posts = Array.from({ length: n }, (_, i) => {
      const s = (i / n) * track.length, k = track.s[track.index(s)].k;
      const side = k > 0 ? -1 : 1;
      const p = track.point(s, side * (track.half + 3.2));
      return new THREE.Vector3(p.x, track.s[track.index(s)].y + 4.4 + (i % 3) * 1.8, p.z);
    });
  }
  drag(dx: number, dy: number) {
    this.orbit = wrapAngle(this.orbit - dx * 0.006);
    this.tiltBy = clamp(this.tiltBy + dy * 0.004, -0.25, 0.9);
    this.held = 1.4;
  }
  snap() { this.fresh = true; }

  /** `cars`: one car, or both players when they share the picture. Positions are the drawn ones. */
  update(mode: CameraId, cars: Car[], at: THREE.Vector3[], yaws: number[], dt: number, aspect: number) {
    const c = cars[0], p = at[0], { cam } = this;
    const shared = cars.length > 1;
    if (shared && ["chase", "far", "hood", "tv"].includes(mode)) mode = "south";
    if (mode !== this.last) {
      if (this.last && !this.fresh) { this.blend = 0; this.from.p.copy(cam.position); this.from.q.copy(cam.quaternion); this.from.f = cam.fov; }
      this.last = mode;
      this.tv = -1;
      this.pos.copy(cam.position);
    }
    this.held -= dt;
    if (this.held < 0 && c.speed > 3) { this.orbit *= Math.exp(-dt * 2.4); this.tiltBy *= Math.exp(-dt * 2.4); }
    const ease = (k: number) => (this.fresh ? 1 : 1 - Math.exp(-dt * k));
    const mid = shared ? at[0].clone().add(at[1]).multiplyScalar(0.5) : p;
    let fov = 58;

    if (mode === "chase" || mode === "far") {
      // Like a modern open-world game: the view swings after the direction of travel, not the nose.
      const far = mode === "far", v = c.speed;
      const travel = v > 5 && c.vf > 0 ? yaws[0] + Math.atan2(c.vl, c.vf) * 0.72 : yaws[0];
      this.yaw = this.fresh ? travel : wrapAngle(this.yaw + wrapAngle(travel - this.yaw) * ease(3.4 + v * 0.1));
      const a = this.yaw + this.orbit, D = (far ? 10.5 : 6.3) + v * 0.028, H = (far ? 4.4 : 2.15) + this.tiltBy * 6;
      const goal = new THREE.Vector3(p.x - Math.sin(a) * D, p.y + H, p.z - Math.cos(a) * D);
      this.pos.x = goal.x; this.pos.z = goal.z;
      this.pos.y = lerp(this.fresh ? goal.y : this.pos.y, goal.y, ease(9));
      const lx = p.x + Math.sin(a) * 4.5, lz = p.z + Math.cos(a) * 4.5;
      this.look.set(lx, lerp(this.fresh ? p.y : this.look.y, p.y + (far ? 0.2 : 0.75), ease(12)), lz);
      fov = (far ? 54 : 60) + clamp(v - 12, 0, 32) * 0.55;
    } else if (mode === "hood") {
      const y = yaws[0] + this.orbit * 0.6;
      const f = new THREE.Vector3(Math.sin(yaws[0]), 0, Math.cos(yaws[0]));
      this.pos.copy(p).addScaledVector(f, 1.12); this.pos.y += 1.14 - RIDE + c.pitch * 1.12;
      this.look.set(this.pos.x + Math.sin(y) * 10, this.pos.y + Math.sin(c.pitch) * 7 - 0.35, this.pos.z + Math.cos(y) * 10);
      fov = 70 + c.speed * 0.2;
    } else if (mode === "tv") {
      let best = 0, bd = 1e9;
      this.posts.forEach((q, i) => { const d = q.distanceToSquared(p); if (d < bd) (bd = d), (best = i); });
      if (this.tv < 0 || (best !== this.tv && this.posts[this.tv].distanceToSquared(p) > bd + 500)) { this.tv = best; this.look.copy(p); }
      this.pos.copy(this.posts[this.tv]);
      this.look.lerp(p, ease(9));
      fov = clamp((2 * Math.atan(6.5 / Math.max(6, this.pos.distanceTo(p))) * 180) / Math.PI, 12, 62);
    } else if (mode === "map") {
      this.fitMap(aspect);
      fov = 34;
    } else {
      const top = mode === "top", bearing = top ? 0 : FIXED[mode]!;
      const spread = shared ? at[0].distanceTo(at[1]) : 0;
      const want = top ? 44 : 31, need = Math.max(want, spread * (aspect > 1 ? 0.95 : 1.5) + 16);
      this.zoom = lerp(this.fresh ? need : this.zoom, need, ease(2));
      const lead = shared ? 0 : 0.42, tx = mid.x + c.vx * lead, tz = mid.z + c.vz * lead;
      this.look.set(lerp(this.fresh ? tx : this.look.x, tx, ease(4.5)), lerp(this.fresh ? mid.y : this.look.y, mid.y, ease(3)), lerp(this.fresh ? tz : this.look.z, tz, ease(4.5)));
      const el = top ? 1.5 : 0.82 + this.tiltBy * 0.5, a = bearing + this.orbit;
      this.pos.set(this.look.x + Math.sin(a) * Math.cos(el) * this.zoom, this.look.y + Math.sin(el) * this.zoom, this.look.z + Math.cos(a) * Math.cos(el) * this.zoom);
      fov = 46;
    }

    cam.position.copy(this.pos);
    if (["chase", "far", "hood"].includes(mode)) {
      this.shake = Math.max(this.shake * Math.exp(-dt * 7), c.impact, c.landed * 0.7);
      const k = this.shake * 0.16 + (c.airborne ? 0 : clamp(c.speed - 26, 0, 20) * 0.0004) + (c.wheels.some((w) => w.surface === "kerb" && w.grounded) && c.speed > 8 ? 0.006 : 0);
      cam.position.x += (Math.random() - 0.5) * k; cam.position.y += (Math.random() - 0.5) * k; cam.position.z += (Math.random() - 0.5) * k;
    }
    cam.lookAt(this.look);
    this.fov = lerp(this.fresh ? fov : this.fov, fov, mode === "map" ? 1 : ease(5));
    let f = this.fov;
    if (this.blend < 1 && !this.fresh) {
      this.blend = Math.min(1, this.blend + dt * 2.4);
      const e = this.blend * this.blend * (3 - 2 * this.blend);
      const q = cam.quaternion.clone();
      cam.position.lerpVectors(this.from.p, cam.position.clone(), e);
      cam.quaternion.slerpQuaternions(this.from.q, q, e);
      f = lerp(this.from.f, f, e);
    }
    cam.fov = f;
    // Tall, narrow halves need a wider lens to show as much road.
    if (aspect < 1.15 && mode !== "map") cam.fov = Math.min(88, (2 * Math.atan(Math.tan((f * Math.PI) / 360) * Math.min(1.45, 1.15 / aspect)) * 180) / Math.PI);
    cam.aspect = aspect;
    cam.near = mode === "map" ? 20 : 0.12;
    cam.updateProjectionMatrix();
    this.fresh = false;
  }

  /** The whole circuit in one fixed picture, as on the arcade machines of the seventies. */
  private fitMap(aspect: number) {
    const b = this.world.bounds, el = 1.02, half = Math.tan((34 * Math.PI) / 360);
    const w = (b.x1 - b.x0) / 2 + 12, d = (b.z1 - b.z0) / 2 + 12;
    const D = Math.max(w / (half * aspect) + d * Math.cos(el) * 0.55, (d * Math.sin(el) * 1.08) / half + d * Math.cos(el) * 0.3);
    this.look.set(b.cx, 9, b.cz + d * 0.04);
    this.pos.set(b.cx, 9 + Math.sin(el) * D, b.cz + Math.cos(el) * D);
  }
}
