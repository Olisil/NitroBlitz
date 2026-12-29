import { ENGINES, engineLoop, LAYERS, layerMix, REDLINE } from "./enginesound";
import { clamp } from "./math";
import type { Car } from "./physics";

type Bank = { on: AudioBuffer[]; off: AudioBuffer[] };

/** Everything is synthesised. One voice is a car: its engine, its tyres and the ground under them. */
class Voice {
  private readonly pan: StereoPannerNode;
  private readonly far: BiquadFilterNode;
  private readonly motor: GainNode;
  private readonly muffle: BiquadFilterNode;
  private parts: { on: { s: AudioBufferSourceNode; g: GainNode }[]; off: { s: AudioBufferSourceNode; g: GainNode }[] } = { on: [], off: [] };
  private kind = "";
  private readonly squeal: GainNode;
  private readonly tones: BiquadFilterNode[];
  private readonly scrub: GainNode;
  private readonly dirt: GainNode;
  private readonly noises: AudioBufferSourceNode[];
  private load = 0;
  constructor(private readonly ctx: AudioContext, dest: AudioNode, noise: AudioBuffer) {
    this.pan = ctx.createStereoPanner(); this.pan.connect(dest);
    this.far = ctx.createBiquadFilter(); this.far.type = "lowpass"; this.far.frequency.value = 16000; this.far.connect(this.pan);
    this.muffle = ctx.createBiquadFilter(); this.muffle.type = "lowpass"; this.muffle.frequency.value = 6000; this.muffle.Q.value = 0.5;
    this.motor = ctx.createGain(); this.motor.gain.value = 0;
    this.motor.connect(this.muffle).connect(this.far);
    const loop = (type: BiquadFilterType, f: number, q: number) => {
      const src = ctx.createBufferSource(), fl = ctx.createBiquadFilter();
      src.buffer = noise; src.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      src.connect(fl); src.start(0, Math.random() * 1.9);
      return { src, fl };
    };
    // Skid: rubber grabbing and letting go. Noise rung through a few narrow bands, not a pure tone,
    // whose loudness flutters; under it the dull scrub of the contact patch.
    this.squeal = ctx.createGain(); this.squeal.gain.value = 0; this.squeal.connect(this.far);
    const flutter = ctx.createGain(); flutter.gain.value = 0.75; flutter.connect(this.squeal);
    const wob = loop("lowpass", 13, 0.6), deep = ctx.createGain(); deep.gain.value = 5; wob.fl.connect(deep).connect(flutter.gain);
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true; src.start(0, Math.random());
    this.tones = ([[1, 16, 4.2], [1.34, 20, 3], [2.03, 18, 1.5], [2.9, 12, 0.6]] as const).map(([m, q, g]) => {
      const f = ctx.createBiquadFilter(), a = ctx.createGain(); f.type = "bandpass"; f.frequency.value = 700 * m; f.Q.value = q; a.gain.value = g;
      src.connect(f).connect(a).connect(flutter); return f;
    });
    this.scrub = ctx.createGain(); this.scrub.gain.value = 0; this.scrub.connect(this.far);
    const low = loop("bandpass", 420, 0.7); low.fl.connect(this.scrub);
    this.dirt = ctx.createGain(); this.dirt.gain.value = 0; this.dirt.connect(this.far);
    const grit = loop("lowpass", 620, 0.6); grit.fl.connect(this.dirt);
    this.noises = [wob.src, src, low.src, grit.src];
  }
  /** Puts this car's own type of engine in the voice. */
  fit(kind: string, bank: Bank) {
    if (kind === this.kind) return;
    this.kind = kind;
    for (const p of [...this.parts.on, ...this.parts.off]) { p.s.stop(); p.g.disconnect(); }
    const mk = (b: AudioBuffer) => {
      const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
      s.buffer = b; s.loop = true; g.gain.value = 0; s.connect(g).connect(this.motor); s.start(0, Math.random() * b.duration);
      return { s, g };
    };
    this.parts = { on: bank.on.map(mk), off: bank.off.map(mk) };
  }
  engine(t: number, rpm01: number, throttle: number, vol: number, pan: number, bend = 1, dist = 0) {
    const rpm = clamp(rpm01 * REDLINE, 1000, REDLINE * 1.03), mix = layerMix(rpm);
    this.load += (throttle - this.load) * 0.35;
    const on = Math.sin((this.load * Math.PI) / 2), off = Math.cos((this.load * Math.PI) / 2) * 0.62;
    LAYERS.forEach((l, i) => {
      const rate = (rpm / l) * bend;
      for (const [set, k] of [[this.parts.on, on], [this.parts.off, off]] as const) {
        const p = set[i];
        if (!p) continue;
        p.g.gain.setTargetAtTime(mix[i] * k, t, 0.025);
        if (mix[i] > 0) p.s.playbackRate.setTargetAtTime(rate, t, 0.02);
      }
    });
    const rev = rpm / REDLINE;
    this.motor.gain.setTargetAtTime(vol * (0.55 + 0.45 * rev), t, 0.04);
    this.muffle.frequency.setTargetAtTime(1500 + 5200 * rev * (0.35 + 0.65 * this.load), t, 0.05);
    this.far.frequency.setTargetAtTime(16000 / (1 + (dist / 16) ** 1.4), t, 0.1);
    this.pan.pan.setTargetAtTime(clamp(pan, -0.85, 0.85), t, 0.08);
  }
  tyres(t: number, skid: number, loose: number, speed: number, vol: number, bend = 1) {
    const f = (560 + clamp(speed, 0, 40) * 9) * bend * (1 + (Math.random() - 0.5) * 0.05);
    [1, 1.34, 2.03, 2.9].forEach((m, i) => this.tones[i].frequency.setTargetAtTime(f * m, t, 0.06));
    this.squeal.gain.setTargetAtTime(skid ** 1.4 * vol, t, skid > 0.05 ? 0.05 : 0.08);
    this.scrub.gain.setTargetAtTime(skid * vol * 0.9, t, 0.05);
    this.dirt.gain.setTargetAtTime(loose * vol, t, 0.06);
  }
  silence(t: number) {
    this.motor.gain.setTargetAtTime(0, t, 0.05);
    this.tyres(t, 0, 0, 0, 0);
  }
  stop() { [...this.parts.on, ...this.parts.off].forEach((p) => p.s.stop()); this.noises.forEach((o) => o.stop()); this.pan.disconnect(); }
}

/** How hard a car's tyres are complaining, on tarmac and on loose ground. */
export function tyreNoise(q: Car) {
  let hard = 0, loose = 0;
  if (!q.fallen) for (const w of q.wheels) {
    if (!w.grounded) continue;
    const s = w.surface;
    if (s === "asphalt" || s === "kerb") hard = Math.max(hard, (1 - 0.65 * w.wet) * (q.weather === "rain" ? 0.45 : 1));
    else if (s !== "water" && s !== "oil" && s !== "ice") {
      const v = clamp(q.speed / 28, 0, 1), k = s === "gravel" || s === "dirt" ? 1 : 0.55;
      loose = Math.max(loose, k * (0.3 * v + 0.6 * q.skid));
    }
  }
  return { skid: q.skid < 0.06 ? 0 : q.skid * hard, loose };
}

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private voices: Voice[] = [];
  private loops: Record<string, { g: GainNode; f: BiquadFilterNode; src: AudioBufferSourceNode }> = {};
  private quiet = false;
  volume = 0.95;
  private banks = new Map<string, Bank>();
  private held = new WeakMap<Car, boolean>();

  /** Loops for one engine type, made on first use: about a tenth of a second of work. */
  private bank(kind: string): Bank {
    let b = this.banks.get(kind);
    if (!b) {
      const c = this.ctx!, mk = (load: boolean) => LAYERS.map((rpm, i) => {
        const d = engineLoop(ENGINES[kind] ?? ENGINES.vento, rpm, load, c.sampleRate, 11 + i * 7 + (load ? 1 : 0));
        const buf = c.createBuffer(1, d.length, c.sampleRate); buf.getChannelData(0).set(d);
        return buf;
      });
      this.banks.set(kind, (b = { on: mk(true), off: mk(false) }));
    }
    return b;
  }
  /** Makes every engine ready before the lights go out. */
  prepare(cars: Car[]) { if (this.ctx) for (const q of cars) this.bank(q.spec.id); }

  private wake = () => { if (this.ctx && this.ctx.state !== "running" && this.ctx.state !== "closed") void this.ctx.resume().catch(() => {}); };
  /** Browsers only allow sound after a click or key press; the menu's start button calls this. */
  start() {
    // iPhones mute web audio with the ring switch unless the page says that it plays media.
    const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (session) try { session.type = "playback"; } catch { /* older Safari */ }
    if (this.ctx) { this.wake(); return; }
    try { this.ctx = new AudioContext({ latencyHint: "interactive" }); } catch { return; }
    const c = this.ctx;
    // Phones create it asleep, and put it back to sleep after a call or a locked screen.
    this.wake();
    for (const e of ["pointerup", "touchend", "keydown"]) addEventListener(e, this.wake, { passive: true });
    this.master = c.createGain(); this.master.gain.value = this.quiet ? 0 : this.volume;
    const comp = c.createDynamicsCompressor();
    if (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) {
      // Phone speakers have no bass: lift the part of the engine they can play.
      const mid = c.createBiquadFilter(); mid.type = "peaking"; mid.frequency.value = 1300; mid.Q.value = 0.6; mid.gain.value = 7;
      this.master.connect(mid).connect(comp).connect(c.destination);
    } else this.master.connect(comp).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.voices = Array.from({ length: 6 }, () => new Voice(c, this.master, this.noise));
    for (const [n, type, f, q] of [["splash", "bandpass", 1300, 0.6], ["wind", "bandpass", 520, 0.4], ["scrape", "bandpass", 2300, 1.6], ["kerb", "lowpass", 130, 2]] as const) {
      const src = c.createBufferSource(), g = c.createGain(), fl = c.createBiquadFilter();
      src.buffer = this.noise; src.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = 0;
      src.connect(fl).connect(g).connect(this.master); src.start(0, Math.random() * 2);
      this.loops[n] = { g, f: fl, src };
    }
  }
  mute(m: boolean) {
    this.quiet = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }
  suspend(on: boolean) { if (this.ctx) void (on ? this.ctx.suspend() : this.ctx.resume()); }

  frame(cars: Car[], mine: Car[], throttle: number[], ear: { x: number; z: number; yaw: number }) {
    const c = this.ctx;
    if (!c || c.state !== "running") return;
    const t = c.currentTime;
    // Opponents are heard from the driver's seat, wherever the camera is.
    const from = (q: Car) => mine.reduce((m, o) => { const d = Math.hypot(q.x - o.x, q.z - o.z); return d < m.d ? { d, o } : m; }, { d: 1e9, o: mine[0] });
    const near = cars.filter((q) => !mine.includes(q)).map((q) => ({ q, ...from(q) })).sort((a, b) => a.d - b.d);
    const list = [...mine.map((q, i) => ({ q, d: 0, o: q, i })), ...near.map((n) => ({ ...n, i: -1 }))].slice(0, this.voices.length);
    this.voices.forEach((v, k) => {
      const e = list[k];
      if (!e || (e.i < 0 && e.d > 110)) { v.silence(t); return; }
      v.fit(e.q.spec.id, this.bank(e.q.spec.id));
      const n = tyreNoise(e.q);
      if (e.i >= 0) {
        const foot = e.q.shift > 0 || e.q.fallen ? 0 : throttle[e.i] ?? 0;
        v.engine(t, e.q.fallen ? 0.15 : e.q.rpm, foot, 0.85 / Math.sqrt(mine.length), mine.length > 1 ? (e.i ? 0.45 : -0.45) : 0);
        v.tyres(t, n.skid, n.loose, e.q.speed, 0.42);
        // Unburnt fuel cracks in the exhaust when the foot comes off at high revs.
        const lifted = (this.held.get(e.q) ?? false) && foot < 0.2;
        if (lifted && e.q.rpm > 0.62) this.crackle(e.q.shift > 0 ? 1 : 2 + Math.floor(Math.random() * 3));
        this.held.set(e.q, foot > 0.6);
        return;
      }
      const dx = e.q.x - e.o.x, dz = e.q.z - e.o.z, d = Math.max(1, e.d);
      const side = (-(dx * Math.cos(ear.yaw) - dz * Math.sin(ear.yaw)) / Math.max(5, d)) * 0.95;
      // A little exaggerated Doppler makes a pass audible.
      const closing = -((e.q.vx - e.o.vx) * dx + (e.q.vz - e.o.vz) * dz) / d, bend = 1 + clamp((closing / 340) * 2.2, -0.16, 0.16);
      const vol = 1 / (1 + (d / 15) ** 1.8);
      v.engine(t, e.q.fallen ? 0.15 : e.q.rpm * 0.97, e.q.shift > 0 || e.q.brakeLight ? 0.1 : 0.9, 0.72 * vol, side, bend, d);
      v.tyres(t, n.skid, n.loose, e.q.speed, 0.34 * vol, bend);
    });
    const sum = { splash: 0, wind: 0, scrape: 0, kerb: 0 };
    for (const q of mine) {
      const v = clamp(q.speed / 35, 0, 1.2);
      for (const w of q.wheels) {
        if (!w.grounded || q.fallen) continue;
        if (w.surface === "water") sum.splash += 0.16 * v + 0.02 * Math.min(1, v * 6);
        if (w.surface === "kerb") sum.kerb += 0.11 * v;
      }
      sum.wind += 0.01 * v * v;
      sum.scrape += q.scrape * 0.16;
    }
    for (const [k, v] of Object.entries(sum)) this.loops[k].g.gain.setTargetAtTime(Math.min(0.5, v), t, 0.05);
    for (const q of cars) {
      const own = mine.includes(q), d = own ? 0 : Math.hypot(q.x - ear.x, q.z - ear.z), k = 1 / (1 + (d / 10) ** 2);
      if (q.impact > 0.12 && k > 0.08) this.hit(q.impact * k * 0.8, 190, 0.18);
      if (q.landed > 0.15 && k > 0.08) this.hit(q.landed * k * 0.6, 95, 0.22);
    }
  }
  /** Rubber thuds when a tyre stack goes over. */
  thump(vol: number) { if (this.ctx?.state === "running") { this.hit(vol, 70, 0.2); this.hit(vol * 0.6, 120, 0.13); } }
  private crackle(n: number) {
    const c = this.ctx!;
    let t = c.currentTime + 0.02;
    for (let i = 0; i < n; i++) {
      const s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter(), v = 0.1 + Math.random() * 0.13;
      s.buffer = this.noise; f.type = "bandpass"; f.frequency.value = 260 + Math.random() * 500; f.Q.value = 1.1;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v * 3, t + 0.002); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05 + Math.random() * 0.04);
      s.connect(f).connect(g).connect(this.master); s.start(t, Math.random() * 1.5); s.stop(t + 0.12);
      t += 0.045 + Math.random() * 0.09;
    }
  }
  private hit(vol: number, freq: number, len: number) {
    const c = this.ctx!, t = c.currentTime, s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
    s.buffer = this.noise; f.type = "lowpass"; f.frequency.setValueAtTime(freq * 9, t); f.frequency.exponentialRampToValueAtTime(freq, t + len);
    g.gain.setValueAtTime(Math.min(0.8, vol), t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + len);
  }
  beep(freq: number, len: number, vol = 0.16) {
    const c = this.ctx;
    if (!c || c.state !== "running") return;
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
    o.type = "square"; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.setValueAtTime(vol, t + len * 0.8); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + len);
  }
  /** Engines and tyres off, for menus and pause. */
  hush() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.voices.forEach((v) => v.silence(t));
    Object.values(this.loops).forEach((l) => l.g.gain.setTargetAtTime(0, t, 0.05));
  }
  dispose() {
    for (const e of ["pointerup", "touchend", "keydown"]) removeEventListener(e, this.wake);
    this.voices.forEach((v) => v.stop());
    Object.values(this.loops).forEach((l) => l.src.stop());
    void this.ctx?.close();
    this.ctx = null;
  }
}
