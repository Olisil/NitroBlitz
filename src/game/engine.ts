import * as THREE from "three";
import { Sound } from "./audio";
import { Input, type Command } from "./input";
import { clamp, lerp, wrapAngle } from "./math";
import { RIDE, type Car, type Controls } from "./physics";
import { DT, Race, type RaceSetup } from "./race";
import { CAMERAS, ViewCamera, type CameraId } from "./render/cameras";
import { CarModel } from "./render/carmodel";
import { AiView, CarEffects, Particles, Rain, Skids, Tyres } from "./render/effects";
import { World, type Quality } from "./render/world";
import { SPECS } from "./physics";

export type Layout = "side" | "stack" | "shared";
export interface HudPlayer {
  place: number; of: number; lap: number; laps: number; time: number; best: number; last: number;
  kmh: number; gear: number; rpm: number; wet: number; surface: string; wrong: boolean; fallen: boolean; finish: number; off: number; cut: boolean;
  drift: number; camera: CameraId;
}
export interface Hud {
  go: number;
  players: HudPlayer[];
  dots: { x: number; z: number; livery: number; human: number }[];
  board: { place: number; name: string; human: number; livery: number; lap: number; gap: number | null; best: number; finish: number }[];
}
interface Pose { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; steer: number; hub: number[] }
const pose = (c: Car): Pose => ({ x: c.x, y: c.y, z: c.z, yaw: c.yaw, pitch: c.pitch, roll: c.roll, steer: c.steer, hub: c.wheels.map((w) => w.comp) });

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly sound = new Sound();
  readonly input: Input;
  private readonly scene = new THREE.Scene();
  race: Race | null = null;
  private world: World | null = null;
  private models: CarModel[] = [];
  private prev: Pose[] = [];
  private fx: Particles | null = null;
  private skids: Skids | null = null;
  private ce: CarEffects | null = null;
  private rain: Rain | null = null;
  private tyres: Tyres | null = null;
  private ai: AiView | null = null;
  private views: ViewCamera[] = [];
  cameras: CameraId[] = ["chase", "chase"];
  layout: Layout = "side";
  attract = true;
  paused = false;
  aiView = false;
  quality: Quality;
  private env: THREE.Texture | null = null;
  private acc = 0;
  private clock = 0;
  private now = performance.now();
  private raf = 0;
  private ratio = 1;
  private slow = 0; private frames = 0;
  private hudAt = 0;
  private beeped = -9;
  private done = false;
  private ctl: Controls[] = [];
  onHud: (h: Hud) => void = () => {};
  onOver: (h: Hud) => void = () => {};
  onCommand: (c: Command) => void = () => {};

  constructor(readonly canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    const r = this.renderer;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.92;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.autoClear = false;
    r.info.autoReset = false;
    this.ratio = Math.min(devicePixelRatio || 1, quality === "high" ? 2 : 1);
    this.input = new Input((c) => this.command(c), () => !this.attract && !this.paused);
    canvas.addEventListener("pointermove", this.onDrag);
    document.addEventListener("visibilitychange", this.onHide);
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  load(setup: RaceSetup, attract: boolean) {
    this.unload();
    const race = (this.race = new Race(setup));
    this.attract = attract;
    this.paused = this.done = false;
    this.acc = 0; this.beeped = -9;
    this.world = new World(race.track, this.scene, setup.weather, this.quality);
    this.environment();
    this.fx = new Particles(this.scene);
    this.fx.mat.uniforms.light.value.set(this.world.theme.sun).lerp(new THREE.Color(1, 1, 1), 0.55).multiplyScalar(setup.weather === "rain" ? 0.72 : 1);
    this.skids = new Skids(this.scene);
    this.ce = new CarEffects(this.fx, this.skids, setup.track.theme, setup.weather, this.quality === "high" ? 1 : 0.5);
    if (setup.weather === "rain") this.rain = new Rain(this.scene, setup.track.theme === "winter");
    this.tyres = new Tyres(this.scene, race.track, this.quality === "high");
    this.ai = new AiView(this.scene, race);
    this.models = race.entries.map((e) => {
      const m = new CarModel(SPECS.indexOf(e.car.spec), e.livery);
      this.scene.add(m.root);
      return m;
    });
    // Attract mode joins a race already under way.
    if (attract) { for (let i = 0; i < 120 * 9; i++) race.step([]); for (const c of race.cars) c.impact = c.landed = 0; }
    this.prev = race.cars.map(pose);
    this.views = [0, 1].map(() => new ViewCamera(race.track, this.world!));
    this.renderer.compile(this.scene, this.views[0].cam);
    this.now = performance.now();
    if (attract) this.sound.hush(); else this.sound.prepare(race.cars);
  }

  private unload() {
    this.models.forEach((m) => m.dispose());
    this.models = [];
    for (const o of [this.fx, this.skids, this.rain, this.ai, this.tyres, this.world]) o?.dispose();
    this.fx = this.skids = this.rain = this.ai = this.tyres = this.world = null;
    this.race = null;
  }

  /** Reflections: a small blurred cube of this world's own sky and light. */
  private environment() {
    const pm = new THREE.PMREMGenerator(this.renderer), s = new THREE.Scene(), w = this.world!;
    const sky = w.group.getObjectByName("sky") as THREE.Mesh;
    const m = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), sky.material);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(88, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(w.theme.grass[0]).multiplyScalar(0.45) }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -4;
    s.add(m, floor);
    this.env?.dispose();
    const tm = this.renderer.toneMapping;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.env = pm.fromScene(s, 0.01, 0.5, 200).texture;
    this.renderer.toneMapping = tm;
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.55;
    m.geometry.dispose(); floor.geometry.dispose(); pm.dispose();
  }

  command(c: Command) {
    const p = c.endsWith("1") ? 1 : 0;
    if (c.startsWith("camera")) {
      const shared = this.layout === "shared" && (this.race?.setup.humans.length ?? 0) > 1;
      const list = shared ? (["south", "west", "north", "east", "top", "map"] as CameraId[]) : CAMERAS;
      const at = shared ? 0 : p;
      this.cameras[at] = list[(list.indexOf(this.cameras[at]) + 1) % list.length];
    } else if (c.startsWith("reset")) {
      const e = this.race?.entries.find((q) => q.human === p);
      if (e && !e.car.fallen && this.race!.time > 0 && !e.finish) e.car.recover();
    }
    this.onCommand(c);
  }
  setPaused(p: boolean) {
    this.paused = p;
    this.input.clear();
    if (p) this.sound.hush();
    this.now = performance.now();
  }
  snap() { this.views.forEach((v) => v.snap()); }

  private onDrag = (e: PointerEvent) => {
    if (!(e.buttons & 1) || e.pointerType === "touch" || !this.views.length) return;
    const r = this.canvas.getBoundingClientRect(), two = (this.race?.setup.humans.length ?? 0) > 1 && this.layout !== "shared";
    const second = two && (this.layout === "side" ? e.clientX - r.left > r.width / 2 : e.clientY - r.top > r.height / 2);
    this.views[second ? 1 : 0].drag(e.movementX, e.movementY);
  };
  private onHide = () => { if (document.hidden && this.race && !this.attract && !this.paused && !this.done) this.onCommand("pause"); };

  private loop(t: number) {
    this.raf = requestAnimationFrame(this.loop);
    const raw = (t - this.now) / 1000;
    this.now = t;
    if (!this.race || !this.world) return;
    this.pace(raw);
    this.advance(clamp(raw, 0, 0.1));
    this.draw(clamp(raw, 0.001, 0.1));
  }

  /** Lowers the resolution a notch when frames run late, raises it when there is room. */
  private pace(dt: number) {
    if (dt > 0.25) return;
    this.slow += dt; this.frames++;
    if (this.frames < 50) return;
    const ms = (this.slow / this.frames) * 1000;
    this.slow = this.frames = 0;
    const top = Math.min(devicePixelRatio || 1, this.quality === "high" ? 2 : 1);
    if (ms > 21) this.ratio = Math.max(0.55, this.ratio * 0.86);
    else if (ms < 13 && this.ratio < top) this.ratio = Math.min(top, this.ratio * 1.08);
  }

  /** Runs the simulation in fixed steps, whatever the screen's refresh rate. */
  advance(dt: number) {
    const race = this.race!;
    if (this.paused) return;
    this.clock += dt;
    const humans = race.setup.humans.length;
    this.ctl = race.setup.humans.map((_, i) => this.input.read(i, humans));
    this.acc += dt;
    const mine = race.entries.filter((e) => e.human >= 0).sort((a, b) => a.human - b.human).map((e) => e.car);
    while (this.acc >= DT) {
      this.acc -= DT;
      race.cars.forEach((c, i) => (this.prev[i] = pose(c)));
      race.step(this.ctl);
    }
    race.cars.forEach((c) => this.ce!.update(c, dt));
    for (const c of race.cars) { for (const k of c.smashed) { this.tyres!.knock(k, c); if (!this.attract) this.sound.thump(race.entries.find((e) => e.car === c)!.human >= 0 ? 0.6 : 0.12); } c.smashed.length = 0; }
    this.tyres!.update(dt);
    this.fx!.update(dt);
    if (!this.attract) {
      const n = Math.floor(race.time);
      if (race.time < 1 && n > this.beeped && n >= -3) { this.beeped = n; n < 0 ? this.sound.beep(440, 0.16) : n === 0 && this.sound.beep(880, 0.5); }
      const v = this.views[0].cam, look = new THREE.Vector3();
      v.getWorldDirection(look);
      const ear = mine.length > 1 ? { x: (mine[0].x + mine[1].x) / 2, z: (mine[0].z + mine[1].z) / 2, yaw: 0 } : { x: v.position.x, z: v.position.z, yaw: Math.atan2(look.x, look.z) };
      if (this.cameras[0] === "map" && mine[0]) { ear.x = mine[0].x; ear.z = mine[0].z; }
      this.sound.frame(race.cars, mine, this.ctl.map((c) => (c.throttle)), ear);
      if (race.time < 0) mine.forEach((c, i) => (c.rpm = lerp(c.rpm, 0.2 + this.ctl[i].throttle * 0.7, 0.12)));
    }
    if (race.over && !this.done) { this.done = true; this.onOver(this.hud()); }
    if (this.clock - this.hudAt > 0.08) { this.hudAt = this.clock; if (!this.attract) this.onHud(this.hud()); }
  }

  draw(dt: number) {
    const race = this.race!, world = this.world!, r = this.renderer;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (r.getPixelRatio() !== this.ratio) r.setPixelRatio(this.ratio);
    const size = r.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) r.setSize(w, h, false);
    const a = this.paused ? 1 : this.acc / DT;
    const at: THREE.Vector3[] = [], yaws: number[] = [];
    race.cars.forEach((c, i) => {
      const p = this.prev[i], m = this.models[i];
      const yaw = p.yaw + wrapAngle(c.yaw - p.yaw) * a;
      const pos = new THREE.Vector3(lerp(p.x, c.x, a), lerp(p.y, c.y, a), lerp(p.z, c.z, a));
      if (pos.distanceTo(new THREE.Vector3(c.x, c.y, c.z)) > 3) pos.set(c.x, c.y, c.z);
      at.push(pos); yaws.push(yaw);
      m.root.position.copy(pos);
      m.root.rotation.set(0, yaw, 0);
      m.body.rotation.set(-lerp(p.pitch, c.pitch, a), 0, lerp(p.roll, c.roll, a));
      m.body.position.set(0, -RIDE, 0);
      m.setBrake(c.brakeLight > 0);
      m.wheels.forEach(({ hub, spin }, k) => {
        const q = c.wheels[k], left = k % 2 === 0;
        const drop = 0.62 - (q.grounded ? lerp(p.hub[k], q.comp, a) : 0.02);
        const flex = c.pitch * q.lz + c.roll * q.lx;
        hub.position.set(q.lx, clamp(flex - drop + 0.34, -0.42 + flex, -0.1 + flex), q.lz);
        const steer = k < 2 ? lerp(p.steer, c.steer, a) : 0;
        hub.rotation.y = steer;
        if (!this.paused) spin.rotation.x += ((c.vf + (k > 1 && q.spin ? q.spin : 0)) / 0.34) * dt * (left ? 1 : 1);
      });
    });
    for (const c of race.cars) if (!this.paused) { c.impact = Math.max(0, c.impact * 0.5 - 0.02); c.landed = Math.max(0, c.landed * 0.5 - 0.02); }
    world.update(this.clock, race.time);
    this.ai!.group.visible = this.aiView && !this.attract;
    this.ai!.update();

    r.info.reset();
    const humans = race.entries.map((e, i) => ({ e, i })).filter((q) => q.e.human >= 0).sort((p, q) => p.e.human - q.e.human);
    const shots: { v: number; cars: number[]; mode: CameraId; rect: [number, number, number, number] }[] = [];
    if (this.attract || !humans.length) {
      const lead = race.entries.findIndex((e) => e.place === Math.min(2, race.entries.length));
      shots.push({ v: 0, cars: [lead], mode: Math.floor(this.clock / 9) % 3 === 1 ? "south" : Math.floor(this.clock / 9) % 3 === 2 ? "far" : "tv", rect: [0, 0, 1, 1] });
    } else if (humans.length === 1) shots.push({ v: 0, cars: [humans[0].i], mode: this.cameras[0], rect: [0, 0, 1, 1] });
    else if (this.layout === "shared") shots.push({ v: 0, cars: [humans[0].i, humans[1].i], mode: this.cameras[0], rect: [0, 0, 1, 1] });
    else for (const k of [0, 1]) shots.push({ v: k, cars: [humans[k].i], mode: this.cameras[k], rect: this.layout === "side" ? [k / 2, 0, 0.5, 1] : [0, k ? 0 : 0.5, 1, 0.5] });

    r.setScissorTest(shots.length > 1);
    r.shadowMap.autoUpdate = false;
    r.shadowMap.needsUpdate = true;
    const fog = this.scene.fog as THREE.Fog, near = fog.near, far = fog.far;
    r.setViewport(0, 0, w, h); r.setScissor(0, 0, w, h); r.clear();
    for (const s of shots) {
      const [x, y, ww, hh] = s.rect, v = this.views[s.v];
      const mode = s.mode;
      v.update(mode, s.cars.map((i) => race.cars[i]), s.cars.map((i) => at[i]), s.cars.map((i) => yaws[i]), this.paused ? 0.0001 : dt, (ww * w) / (hh * h));
      const high = mode === "map" || mode === "top" || s.cars.length > 1;
      fog.near = high ? near * 3 : near; fog.far = high ? far * 2.4 : far;
      // The driver's own car is in the way of the bonnet view.
      const own = this.models[s.cars[0]];
      own.root.visible = true;
      this.fx!.mat.uniforms.scale.value = (hh * h * this.ratio) / (2 * Math.tan((v.cam.fov * Math.PI) / 360));
      this.rain?.aim(this.clock, v.cam, high ? 90 : 34);
      r.setViewport(x * w, y * h, ww * w, hh * h); r.setScissor(x * w, y * h, ww * w, hh * h);
      r.render(this.scene, v.cam);
    }
    fog.near = near; fog.far = far;
    this.skids!.clear();
  }

  hud(): Hud {
    const race = this.race!, L = race.track.length;
    const order = [...race.entries].sort((a, b) => a.place - b.place), first = order[0];
    return {
      go: race.time,
      players: race.entries.filter((e) => e.human >= 0).sort((a, b) => a.human - b.human).map((e) => ({
        place: e.place, of: race.entries.length, lap: Math.min(race.setup.laps, Math.max(1, e.lap + 1)), laps: race.setup.laps,
        time: e.finish || Math.max(0, race.time), best: e.best, last: e.last, kmh: Math.abs(e.car.vf) * 3.6, gear: e.car.vf < -0.6 ? -1 : e.car.gear, rpm: e.car.rpm,
        wet: Math.max(...e.car.wheels.map((q) => q.wet)), surface: e.car.wheels.reduce((s, q) => (q.surface !== "asphalt" ? q.surface : s), "asphalt" as string),
        wrong: e.wrong > 0.8, fallen: e.car.fallen > 0, finish: e.finish, off: e.car.offTime, cut: e.car.cut > 0, drift: e.car.drift, camera: this.cameras[this.layout === "shared" ? 0 : e.human],
      })),
      dots: race.entries.map((e) => ({ x: e.car.x, z: e.car.z, livery: e.livery, human: e.human })),
      board: order.map((e) => ({
        place: e.place, name: e.name, human: e.human, livery: e.livery, lap: e.lap, best: e.best, finish: e.finish,
        gap: e === first ? 0 : e.finish && first.finish ? e.finish - first.finish : (first.car.progress - e.car.progress) / Math.max(12, L / (first.best || 45)),
      })),
    };
  }
  /** Drawn size of the last frame, for tests and the debug line. */
  stats() { const i = this.renderer.info.render; return { calls: i.calls, tris: i.triangles, ratio: this.ratio }; }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.unload(); this.input.dispose(); this.sound.dispose(); this.env?.dispose();
    this.canvas.removeEventListener("pointermove", this.onDrag);
    document.removeEventListener("visibilitychange", this.onHide);
    this.renderer.dispose();
  }
}
