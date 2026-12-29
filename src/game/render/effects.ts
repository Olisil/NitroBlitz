import * as THREE from "three";
import { clamp, lerp, rng } from "../math";
import type { Car } from "../physics";
import type { Race } from "../race";
import type { Ground, ThemeId, Track } from "../track";
import type { Weather } from "../surface";
import { RAYS } from "../ai";
import { puff } from "./textures";

const N = 2600;

/** Smoke, dust, spray, sparks and rain: one pool of soft sprites drawn in a single call. */
export class Particles {
  readonly points: THREE.Points;
  private readonly p = new Float32Array(N * 3);
  private readonly look = new Float32Array(N * 4); // rgb + alpha
  private readonly size = new Float32Array(N);
  private readonly v = new Float32Array(N * 3);
  private readonly life = new Float32Array(N);
  private readonly span = new Float32Array(N);
  private readonly grow = new Float32Array(N);
  private readonly fall = new Float32Array(N);
  private readonly a0 = new Float32Array(N);
  private head = 0;
  readonly mat: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("look", new THREE.BufferAttribute(this.look, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("size", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { map: { value: puff() }, scale: { value: 600 }, light: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: `attribute vec4 look; attribute float size; uniform float scale; varying vec4 c;
        void main(){ c = look; vec4 m = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * m; gl_PointSize = look.a <= 0. ? 0. : clamp(size * scale / -m.z, 1., 420.); }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 light; varying vec4 c;
        void main(){ float a = texture2D(map, gl_PointCoord).a * c.a; if (a < .004) discard; gl_FragColor = vec4(c.rgb * light, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: [number, number, number], a: number, size: number, grow: number, life: number, fall = 0) {
    const i = (this.head = (this.head + 1) % N);
    this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3);
    this.look.set([...c, a], i * 4);
    this.size[i] = size; this.grow[i] = grow; this.life[i] = this.span[i] = life; this.fall[i] = fall; this.a0[i] = a;
  }
  update(dt: number) {
    for (let i = 0; i < N; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const u = clamp(this.life[i] / this.span[i], 0, 1), k = i * 3, drag = this.fall[i] ? 1 - 0.3 * dt : 1 - 1.9 * dt;
      this.v[k] *= drag; this.v[k + 1] = this.v[k + 1] * drag - this.fall[i] * dt; this.v[k + 2] *= drag;
      this.p[k] += this.v[k] * dt; this.p[k + 1] += this.v[k + 1] * dt; this.p[k + 2] += this.v[k + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      this.look[i * 4 + 3] = this.life[i] <= 0 ? 0 : this.a0[i] * Math.min(1, u * 1.5) * Math.min(1, (1 - u) * 9 + 0.25);
    }
    for (const n of ["position", "look", "size"]) this.points.geometry.attributes[n].needsUpdate = true;
  }
  dispose() {
    this.points.removeFromParent(); this.points.geometry.dispose();
    (this.mat.uniforms.map.value as THREE.Texture).dispose(); this.mat.dispose();
  }
}

/** Linear-light colours, matched to the drawn ground. */
const DUST: Record<"dirt" | "gravel" | "grass", [number, number, number]> = { dirt: [0.235, 0.135, 0.062], gravel: [0.36, 0.27, 0.15], grass: [0.2, 0.19, 0.07] };

const MARKS = 9000;
/** Rubber left by sliding tyres, and wet tracks out of puddles and brooks. */
export class Skids {
  readonly mesh: THREE.Mesh;
  private readonly pos = new Float32Array(MARKS * 4 * 3);
  private readonly rgba = new Float32Array(MARKS * 4 * 4);
  private head = 0;
  private last = new Map<object, { l: number[]; r: number[]; a: number }>();
  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry(), id = new Uint32Array(MARKS * 6);
    for (let i = 0; i < MARKS; i++) id.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(this.rgba, 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(id, 1));
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  mark(key: object, x: number, y: number, z: number, dx: number, dz: number, alpha: number, c: [number, number, number]) {
    if (alpha < 0.03) { this.last.delete(key); return; }
    const w = 0.14, l = [x - dz * w, y + 0.026, z + dx * w], r = [x + dz * w, y + 0.026, z - dx * w];
    const p = this.last.get(key);
    if (p) {
      const d = Math.hypot(p.l[0] - l[0], p.l[2] - l[2]);
      if (d < 0.22) return;
      if (d < 3) {
        const i = (this.head = (this.head + 1) % MARKS);
        this.pos.set([...p.l, ...p.r, ...l, ...r], i * 12);
        this.rgba.set([...c, p.a, ...c, p.a, ...c, alpha, ...c, alpha], i * 16);
        const P = this.mesh.geometry.attributes.position as THREE.BufferAttribute, C = this.mesh.geometry.attributes.color as THREE.BufferAttribute;
        P.addUpdateRange(i * 12, 12); C.addUpdateRange(i * 16, 16);
        P.needsUpdate = C.needsUpdate = true;
      }
    }
    this.last.set(key, { l, r, a: alpha });
  }
  clear() {
    for (const a of ["position", "color"]) (this.mesh.geometry.attributes[a] as THREE.BufferAttribute).clearUpdateRanges();
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}

/** What the tyres throw up depends on what they stand on. */
export class CarEffects {
  private readonly r = rng(4);
  constructor(readonly fx: Particles, readonly skids: Skids, readonly theme: ThemeId, readonly weather: Weather, readonly density: number) {}
  update(car: Car, dt: number) {
    const { fx, r } = this, sin = Math.sin(car.yaw), cos = Math.cos(car.yaw), v = car.speed;
    const chance = (rate: number) => r() < rate * dt * this.density;
    const sp = Math.hypot(car.vx, car.vz) || 1, dx = car.vx / sp, dz = car.vz / sp;
    car.wheels.forEach((w, i) => {
      const x = car.x + sin * w.lz + cos * w.lx, z = car.z + cos * w.lz - sin * w.lx, y = w.gy;
      const j = () => r() - 0.5;
      if (!w.grounded || car.fallen) { this.skids.mark(w, 0, 0, 0, 0, 0, 0, [0, 0, 0]); return; }
      const slide = clamp((w.slip - 2) / 7, 0, 1), rear = i > 1 ? 1 : 0.5;
      const s = w.surface;
      if (s === "asphalt" || s === "kerb") {
        // Smoke and rubber only when the tyres really skid.
        const skid = car.skid * (i > 1 ? 1 : 0.45);
        if (skid > 0.12 && w.wet < 0.5 && this.weather === "dry" && chance(75 * skid)) {
          const g = 0.78 + r() * 0.16;
          fx.emit(x + j() * 0.3, y + 0.15, z + j() * 0.3, car.vx * 0.22 + j() * 1.6, 0.7 + r() * 0.9, car.vz * 0.22 + j() * 1.6, [g, g, g * 1.02], 0.16 + 0.26 * skid, 0.7, 2.8, 1.1 + r() * 1.3);
        }
        const wetTrack = w.wet > 0.12 ? w.wet * 0.42 : 0;
        this.skids.mark(w, x, y, z, dx, dz, Math.max((skid > 0.08 ? skid : 0) * 0.68 * (1 - w.wet * 0.7), wetTrack), [0.02, 0.02, 0.025]);
        if (this.weather === "rain" && v > 7 && chance(v * 1.3 * rear)) this.spray(x, y, z, car, 0.35);
      } else if (s === "grass" || s === "gravel" || s === "dirt") {
        const dusty = s !== "grass";
        // Dust has the colour of the ground it comes from.
        const pick = s === "dirt" ? DUST.dirt : s === "gravel" ? DUST.gravel : DUST.grass, shade = 0.88 + r() * 0.24;
        const dust: [number, number, number] = [pick[0] * shade, pick[1] * shade, pick[2] * shade];
        const stir = clamp(v / 22, 0, 1) * 0.6 + car.skid * 0.9 + slide * 0.3;
        if (v > 2.5 && chance((dusty ? 46 : 14) * rear * (0.25 + stir)))
          fx.emit(x + j() * 0.4, y + 0.12, z + j() * 0.4, car.vx * 0.22 + j() * 2.2, 0.6 + r() * 1.1, car.vz * 0.22 + j() * 2.2, dust, dusty ? 0.3 + 0.22 * Math.min(1, stir) : 0.25, 0.65, dusty ? 3.4 : 2, 0.9 + r() * (dusty ? 1.6 : 0.7));
        if (v > 5 && chance(18 * rear)) fx.emit(x, y + 0.1, z, car.vx * 0.5 + j() * 3, 2 + r() * 2.5, car.vz * 0.5 + j() * 3, [dust[0] * 0.6, dust[1] * 0.6, dust[2] * 0.6], 0.95, 0.13, 0, 0.8, 11);
        this.skids.mark(w, x, y, z, dx, dz, 0.34, dusty ? [0.3, 0.24, 0.17] : [0.17, 0.14, 0.07]);
      } else if (s === "drift") {
        if (v > 1.5 && chance(20 + v * 6)) fx.emit(x + j() * 0.6, y + 0.15, z + j() * 0.6, car.vx * 0.45 + j() * 4, 1.2 + r() * 2.6, car.vz * 0.45 + j() * 4, [0.95, 0.98, 1], 0.55, 0.5, 2.2, 0.6 + r() * 0.6, 4);
        this.skids.mark(w, 0, 0, 0, 0, 0, 0, [0, 0, 0]);
      } else if (s === "snow" || s === "powder") {
        if (v > 3 && chance((8 + 50 * slide) * rear)) fx.emit(x, y + 0.1, z, car.vx * 0.3 + j() * 2, 0.8 + r() * 1.2, car.vz * 0.3 + j() * 2, [0.94, 0.97, 1], 0.3, 0.5, 2.1, 0.8 + r() * 0.7);
        this.skids.mark(w, x, y, z, dx, dz, 0.14 + slide * 0.3, [0.34, 0.42, 0.5]);
      } else if (s === "water") {
        if (v > 2 && chance(26 + v * 7)) this.spray(x, y, z, car, 1);
        this.skids.mark(w, 0, 0, 0, 0, 0, 0, [0, 0, 0]);
      } else {
        this.skids.mark(w, x, y, z, dx, dz, s === "oil" ? 0.5 : 0.08, [0.02, 0.02, 0.03]);
      }
    });
    if (car.scrape > 0.25 && chance(90 * car.scrape)) {
      const side = Math.sign(car.d) || 1, p = car.track.s[car.idx], q = (r() - 0.5) * 3.4;
      fx.emit(car.x + p.tz * side * 0.95 + sin * q, car.y - 0.1 + r() * 0.3, car.z - p.tx * side * 0.95 + cos * q, car.vx * 0.75 + (r() - 0.5) * 4, 1 + r() * 3, car.vz * 0.75 + (r() - 0.5) * 4, [3.6, 2, 0.7], 1, 0.09, -0.06, 0.3 + r() * 0.3, 9);
    }
  }
  private spray(x: number, y: number, z: number, car: Car, amt: number) {
    const { fx, r } = this, k = clamp(car.speed / 26, 0.15, 1) * amt, j = () => r() - 0.5;
    fx.emit(x + j() * 0.4, y + 0.1, z + j() * 0.4, car.vx * 0.3 + j() * 7 * k, 1.2 + r() * 3.4 * k, car.vz * 0.3 + j() * 7 * k, [0.84, 0.92, 0.95], 0.34 * (0.5 + k), 0.4 + k * 0.4, 2.6 * k + 0.5, 0.55 + r() * 0.5, 4);
    if (amt > 0.6) fx.emit(x, y + 0.1, z, car.vx * 0.45 + j() * 9 * k, 2 + r() * 5 * k, car.vz * 0.45 + j() * 9 * k, [0.9, 0.96, 1], 0.85, 0.1 + r() * 0.08, 0, 0.6 + r() * 0.3, 11);
  }
}

/** Falling rain (or snow) in a box that follows the view. */
export class Rain {
  readonly mesh: THREE.LineSegments | THREE.Points;
  private readonly mat: THREE.ShaderMaterial;
  constructor(scene: THREE.Scene, snow: boolean) {
    const n = snow ? 2600 : 3600, r = rng(12), pos: number[] = [], end: number[] = [];
    for (let i = 0; i < n; i++) { const p = [r(), r(), r()]; pos.push(...p); end.push(0); if (!snow) { pos.push(...p); end.push(1); } }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("end", new THREE.Float32BufferAttribute(end, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, eye: { value: new THREE.Vector3() }, box: { value: 34 } },
      vertexShader: `attribute float end; uniform float t, box; uniform vec3 eye; varying float a;
        void main(){ vec3 p = position * box; p.y -= t * ${snow ? "2.2" : "24."}; ${snow ? "p.x += sin(t + position.z*40.)*.8;" : ""} vec3 o = mod(p - eye, box) - box*.5; vec3 w = eye + o; w.y += end * .75; w.x += end * .05;
          a = ${snow ? ".85" : ".3"} * (1. - smoothstep(box*.3, box*.5, length(o))); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); gl_PointSize = 90. / gl_Position.w; }`,
      fragmentShader: `varying float a; void main(){ ${snow ? "if (length(gl_PointCoord-.5) > .5) discard;" : ""} gl_FragColor = vec4(vec3(${snow ? "1." : ".82,.9,.95"}), a); }`,
    });
    this.mesh = snow ? new THREE.Points(g, this.mat) : new THREE.LineSegments(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
    scene.add(this.mesh);
  }
  aim(t: number, cam: THREE.Camera, box: number) { this.mat.uniforms.t.value = t; this.mat.uniforms.eye.value.copy(cam.position); this.mat.uniforms.box.value = box; }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

const AHEAD = 26;
/** "How the AI thinks": its feelers, and the line it is about to drive coloured by speed. */
export class AiView {
  readonly group = new THREE.Group();
  private readonly rib: THREE.Mesh;
  private readonly rays: THREE.LineSegments;
  constructor(scene: THREE.Scene, readonly race: Race) {
    const n = race.entries.length, g = new THREE.BufferGeometry(), id: number[] = [];
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * AHEAD * 6), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * AHEAD * 6), 3));
    for (let c = 0; c < n; c++) for (let i = 0; i < AHEAD - 1; i++) { const a = (c * AHEAD + i) * 2; id.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    g.setIndex(id);
    this.rib = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.92, depthWrite: false }));
    const l = new THREE.BufferGeometry();
    l.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * RAYS.length * 6), 3));
    l.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * RAYS.length * 6), 3));
    this.rays = new THREE.LineSegments(l, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8 }));
    this.rib.frustumCulled = this.rays.frustumCulled = false;
    this.rib.renderOrder = 3;
    this.group.add(this.rib, this.rays);
    scene.add(this.group);
  }
  update() {
    if (!this.group.visible) return;
    const { track: t, line } = this.race;
    const P = this.rib.geometry.attributes.position, C = this.rib.geometry.attributes.color;
    const RP = this.rays.geometry.attributes.position, RC = this.rays.geometry.attributes.color;
    this.race.entries.forEach((e, c) => {
      const d = e.human < 0 ? e.driver : null, car = e.car;
      for (let i = 0; i < AHEAD; i++) {
        const k = (c * AHEAD + i) * 2;
        if (!d || car.fallen) { P.setXYZ(k, 0, -50, 0); P.setXYZ(k + 1, 0, -50, 0); continue; }
        const s = car.s + 3 + i * 1.7, q = t.index(s), blend = clamp(i / 12, 0, 1);
        const p = t.point(s, lerp(car.d, line.off[q], blend * blend * (3 - 2 * blend)));
        const w = 0.13;
        P.setXYZ(k, p.x + p.tz * w, p.y + 0.12, p.z - p.tx * w); P.setXYZ(k + 1, p.x - p.tz * w, p.y + 0.12, p.z + p.tx * w);
        // Green: go. Orange: ease off. Red: brake.
        const need = clamp((car.speed - line.speed[q] * 0.93) / 6, 0, 1);
        const r0 = need < 0.5 ? lerp(0.3, 1, need * 2) : 1, g0 = need < 0.5 ? lerp(0.9, 0.55, need * 2) : lerp(0.55, 0.08, need * 2 - 1);
        C.setXYZ(k, r0, g0, 0.05); C.setXYZ(k + 1, r0, g0, 0.05);
      }
      RAYS.forEach((a, i) => {
        const k = (c * RAYS.length + i) * 2;
        if (!d || car.fallen) { RP.setXYZ(k, 0, -50, 0); RP.setXYZ(k + 1, 0, -50, 0); return; }
        const f = d.rays[i] * 30, x = Math.sin(car.yaw + a), z = Math.cos(car.yaw + a);
        RP.setXYZ(k, car.x + x, car.y, car.z + z); RP.setXYZ(k + 1, car.x + x * f, car.y, car.z + z * f);
        const h = d.rays[i];
        RC.setXYZ(k, lerp(1, 0.2, h), lerp(0.15, 1, h), 0.15); RC.setXYZ(k + 1, lerp(1, 0.2, h) * 0.5, lerp(0.15, 1, h) * 0.5, 0.1);
      });
    });
    for (const a of [P, C, RP, RC]) a.needsUpdate = true;
  }
  dispose() { this.group.removeFromParent(); for (const m of [this.rib, this.rays]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }
}

const TYRE = { r: 0.33, w: 0.24, high: 3 };
/** The tyre stacks: still until a car hits one, then every tyre flies, bounces, rolls and settles. */
export class Tyres {
  readonly mesh: THREE.InstancedMesh;
  private readonly fly: { i: number; p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; idx: number; t: number }[] = [];
  private readonly r = rng(31);
  private readonly m = new THREE.Matrix4();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly g: Ground = { s: 0, d: 0, h: 0, gx: 0, gz: 0, surface: "asphalt", gap: -1, wall: 8, idx: 0 };
  constructor(scene: THREE.Scene, readonly track: Track, fine = true) {
    const { r, w } = TYRE;
    const pts = (fine ? [[r * 0.52, -w * 0.4], [r * 0.7, -w * 0.5], [r * 0.93, -w * 0.46], [r, -w * 0.28], [r, w * 0.28], [r * 0.93, w * 0.46], [r * 0.7, w * 0.5], [r * 0.52, w * 0.4], [r * 0.52, -w * 0.4]] : [[r * 0.5, -w * 0.45], [r * 0.92, -w * 0.48], [r, 0], [r * 0.92, w * 0.48], [r * 0.5, w * 0.45]]).map(([a, b]) => new THREE.Vector2(a, b));
    this.mesh = new THREE.InstancedMesh(new THREE.LatheGeometry(pts, fine ? 11 : 9), new THREE.MeshStandardMaterial({ roughness: 0.9 }), Math.max(1, track.stacks.length * TYRE.high));
    this.mesh.count = track.stacks.length * TYRE.high;
    const q = new THREE.Quaternion(), c = new THREE.Color();
    track.stacks.forEach((s, k) => {
      for (let j = 0; j < TYRE.high; j++) {
        const i = k * TYRE.high + j;
        this.m.compose(new THREE.Vector3(s.x + (this.r() - 0.5) * 0.07, s.y + w * (j + 0.5), s.z + (this.r() - 0.5) * 0.07), q, this.one);
        this.mesh.setMatrixAt(i, this.m);
        this.mesh.setColorAt(i, c.set(j === 2 ? (Math.floor(k / 2) % 2 ? "#c9242b" : "#e4e1d8") : "#26262a"));
      }
    });
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  knock(k: number, car: Car) {
    const s = this.track.stacks[k], r = this.r, sp = Math.hypot(car.vx, car.vz);
    for (let j = 0; j < TYRE.high; j++) {
      const push = 0.55 + r() * 0.6, out = 1.2 + sp * 0.13, a = Math.atan2(s.x - car.x, s.z - car.z) + (r() - 0.5) * 1.2;
      this.fly.push({
        i: k * TYRE.high + j, idx: s.idx, t: 0, p: new THREE.Vector3(s.x, s.y + TYRE.w * (j + 0.5), s.z), q: new THREE.Quaternion(),
        v: new THREE.Vector3(car.vx * push + Math.sin(a) * out, 1.5 + r() * 2 + sp * (0.05 + 0.09 * r()) + j * 0.7, car.vz * push + Math.cos(a) * out),
        w: new THREE.Vector3((r() - 0.5) * 14, (r() - 0.5) * 8, (r() - 0.5) * 14),
      });
    }
  }
  update(dt: number) {
    if (!this.fly.length) return;
    const up = new THREE.Vector3(0, 1, 0), axis = new THREE.Vector3(), dq = new THREE.Quaternion();
    for (const f of this.fly) {
      f.t += dt;
      f.v.y -= 11.5 * dt;
      f.p.addScaledVector(f.v, dt);
      const g = this.track.ground(f.p.x, f.p.z, f.idx, this.g, 14);
      f.idx = g.idx;
      const ang = f.w.length() * dt;
      if (ang > 1e-5) f.q.premultiply(dq.setFromAxisAngle(axis.copy(f.w).normalize(), ang));
      axis.copy(up).applyQuaternion(f.q);
      // How high its centre sits depends on whether it lies flat or stands on its tread.
      const tilt = Math.sqrt(Math.max(0, 1 - axis.y * axis.y)), rest = TYRE.w * 0.5 * Math.abs(axis.y) + TYRE.r * tilt, floor = (g.gap >= 0 ? -40 : g.h) + rest;
      if (f.p.y < floor) {
        f.p.y = floor;
        if (f.v.y < 0) f.v.y *= f.v.y < -1.2 ? -0.48 : 0;
        const k = Math.exp(-dt * (g.surface === "asphalt" ? 1.3 : 2.6));
        f.v.x = f.v.x * k - g.gx * 6 * dt; f.v.z = f.v.z * k - g.gz * 6 * dt;
        f.w.multiplyScalar(Math.exp(-dt * 3));
        // Topples onto its side as it runs out of speed.
        const flat = Math.sign(axis.y) || 1;
        axis.multiplyScalar(flat).cross(up);
        const speed = Math.hypot(f.v.x, f.v.z);
        f.w.addScaledVector(axis, dt * (speed > 3 ? 4 : 26));
      }
      this.m.compose(f.p, f.q, this.one);
      this.mesh.setMatrixAt(f.i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    for (let i = this.fly.length - 1; i >= 0; i--) {
      const f = this.fly[i];
      if (f.t > 9 || f.p.y < -6 || (f.t > 2 && f.v.length() < 0.1 && f.w.length() < 0.15)) this.fly.splice(i, 1);
    }
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
}
