import { clamp } from "./math";
import type { Car } from "./physics";

/** Everything is synthesised: engines from a few detuned oscillators, the rest from noise. */
class Voice {
  readonly out: GainNode;
  private readonly osc: OscillatorNode[];
  private readonly filter: BiquadFilterNode;
  private readonly pan: StereoPannerNode;
  private readonly cry: OscillatorNode[];
  private readonly squeal: GainNode;
  private readonly body: BiquadFilterNode;
  private readonly dirt: GainNode;
  private readonly noises: AudioBufferSourceNode[];
  constructor(ctx: AudioContext, dest: AudioNode, shape: WaveShaperNode["curve"], noise: AudioBuffer, detune: number) {
    this.out = ctx.createGain(); this.out.gain.value = 0;
    this.filter = ctx.createBiquadFilter(); this.filter.type = "lowpass"; this.filter.Q.value = 1.2;
    const tone = ctx.createGain(); tone.gain.value = 0.42;
    this.pan = ctx.createStereoPanner(); this.pan.connect(dest);
    const drive = ctx.createWaveShaper(); drive.curve = shape;
    this.osc = ([["sawtooth", 1, 0.5], ["sawtooth", 0.5, 0.45], ["square", 0.25, 0.3], ["triangle", 2.01, 0.2]] as const).map(([type, mul, g]) => {
      const o = ctx.createOscillator(), a = ctx.createGain();
      o.type = type; o.detune.value = detune * mul; a.gain.value = g;
      o.connect(a).connect(tone); o.start();
      return o;
    });
    tone.connect(drive).connect(this.filter).connect(this.out).connect(this.pan);

    // Tyre squeal: two rubbery tones that waver at random, with a breath of hiss on top.
    const loop = (type: BiquadFilterType, f: number, q: number) => {
      const src = ctx.createBufferSource(), fl = ctx.createBiquadFilter();
      src.buffer = noise; src.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      src.connect(fl); src.start(0, Math.random() * 1.9);
      return { src, fl };
    };
    this.squeal = ctx.createGain(); this.squeal.gain.value = 0; this.squeal.connect(this.pan);
    this.body = ctx.createBiquadFilter(); this.body.type = "bandpass"; this.body.frequency.value = 1250; this.body.Q.value = 1.1; this.body.connect(this.squeal);
    const waver = loop("lowpass", 26, 0.7), depth = ctx.createGain(); depth.gain.value = 900; waver.fl.connect(depth);
    this.cry = ([[1, 0.5, "sawtooth"], [1.073, 0.42, "sawtooth"], [1.52, 0.16, "triangle"]] as const).map(([mul, g, type]) => {
      const o = ctx.createOscillator(), a = ctx.createGain();
      o.type = type; o.frequency.value = 760 * mul; a.gain.value = g; depth.connect(o.detune); o.connect(a).connect(this.body); o.start();
      return o;
    });
    const hiss = loop("bandpass", 2300, 0.8), hg = ctx.createGain(); hg.gain.value = 0.55; hiss.fl.connect(hg).connect(this.squeal);
    // Loose ground: a coarse, low rush.
    this.dirt = ctx.createGain(); this.dirt.gain.value = 0; this.dirt.connect(this.pan);
    const low = loop("lowpass", 620, 0.6); low.fl.connect(this.dirt);
    this.noises = [waver.src, hiss.src, low.src];
  }
  set(t: number, rpm: number, load: number, vol: number, pan: number, bend = 1) {
    const f = (62 + rpm * 208) * bend;
    [1, 0.5, 0.25, 2.01].forEach((m, i) => this.osc[i].frequency.setTargetAtTime(f * m, t, 0.03));
    this.filter.frequency.setTargetAtTime(380 + rpm * 1500 + load * 1700, t, 0.05);
    this.out.gain.setTargetAtTime(vol * (0.5 + 0.5 * load), t, 0.06);
    this.pan.pan.setTargetAtTime(clamp(pan, -0.85, 0.85), t, 0.08);
  }
  /** `skid` and `loose` 0..1; `slip` in m/s sets the pitch. */
  tyres(t: number, skid: number, loose: number, slip: number, vol: number, bend = 1) {
    const f = (640 + clamp(slip, 0, 14) * 30) * bend;
    [1, 1.073, 1.52].forEach((m, i) => this.cry[i].frequency.setTargetAtTime(f * m, t, 0.05));
    this.body.frequency.setTargetAtTime(f * 1.7, t, 0.05);
    this.squeal.gain.setTargetAtTime(skid ** 1.2 * vol, t, skid > 0.02 ? 0.035 : 0.07);
    this.dirt.gain.setTargetAtTime(loose * vol, t, 0.06);
  }
  stop() { [...this.osc, ...this.cry, ...this.noises].forEach((o) => o.stop()); this.pan.disconnect(); }
}

/** How hard a car's tyres are complaining, on tarmac and on loose ground. */
export function tyreNoise(q: Car) {
  let skid = 0, loose = 0, slip = 0;
  if (!q.fallen) for (const w of q.wheels) {
    if (!w.grounded) continue;
    const s = w.surface;
    if (s === "asphalt" || s === "kerb") {
      skid = Math.max(skid, clamp((w.slip - 0.5) / 5, 0, 1) * (1 - 0.65 * w.wet) * (q.weather === "rain" ? 0.5 : 1));
      slip = Math.max(slip, w.slip);
    } else if (s !== "water" && s !== "oil" && s !== "ice") {
      const v = clamp(q.speed / 28, 0, 1), hard = s === "gravel" || s === "dirt" ? 1 : 0.55;
      loose = Math.max(loose, hard * (0.35 * v + 0.65 * clamp(w.slip / 8, 0, 1)));
    }
  }
  return { skid, loose, slip };
}

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private voices: Voice[] = [];
  private loops: Record<string, { g: GainNode; f: BiquadFilterNode; src: AudioBufferSourceNode }> = {};
  private quiet = false;
  volume = 0.95;

  /** Browsers only allow sound after a click or key press; the menu's start button calls this. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    try { this.ctx = new AudioContext(); } catch { return; }
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = this.quiet ? 0 : this.volume;
    const comp = c.createDynamicsCompressor();
    this.master.connect(comp).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const curve = new Float32Array(257);
    for (let i = 0; i < 257; i++) curve[i] = Math.tanh((i / 128 - 1) * 2.6);
    this.voices = Array.from({ length: 6 }, (_, i) => new Voice(c, this.master, curve, this.noise, (i - 2) * 14));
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
      if (!e || (e.i < 0 && e.d > 90)) { v.set(t, 0, 0, 0, 0); v.tyres(t, 0, 0, 0, 0); return; }
      const n = tyreNoise(e.q);
      if (e.i >= 0) {
        v.set(t, e.q.fallen ? 0.15 : e.q.rpm, throttle[e.i] ?? 0, 0.17 / Math.sqrt(mine.length), mine.length > 1 ? (e.i ? 0.45 : -0.45) : 0);
        v.tyres(t, n.skid, n.loose, n.slip, 0.6);
        return;
      }
      const dx = e.q.x - e.o.x, dz = e.q.z - e.o.z, d = Math.max(1, e.d);
      const side = (-(dx * Math.cos(ear.yaw) - dz * Math.sin(ear.yaw)) / Math.max(5, d)) * 0.95;
      // A little exaggerated Doppler makes a pass audible.
      const closing = -((e.q.vx - e.o.vx) * dx + (e.q.vz - e.o.vz) * dz) / d, bend = 1 + clamp((closing / 340) * 2.2, -0.16, 0.16);
      const vol = 1 / (1 + (d / 15) ** 1.8);
      v.set(t, e.q.fallen ? 0.15 : e.q.rpm * 0.96, 0.75, 0.24 * vol, side, bend);
      v.tyres(t, n.skid, n.loose, n.slip, 0.48 * vol, bend);
    });
    const sum = { splash: 0, wind: 0, scrape: 0, kerb: 0 };
    for (const q of mine) {
      const v = clamp(q.speed / 35, 0, 1.2);
      for (const w of q.wheels) {
        if (!w.grounded || q.fallen) continue;
        if (w.surface === "water") sum.splash += 0.16 * v + 0.02 * Math.min(1, v * 6);
        if (w.surface === "kerb") sum.kerb += 0.3 * v;
      }
      sum.wind += 0.05 * v * v;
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
    this.voices.forEach((v) => { v.set(t, 0, 0, 0, 0); v.tyres(t, 0, 0, 0, 0); });
    Object.values(this.loops).forEach((l) => l.g.gain.setTargetAtTime(0, t, 0.05));
  }
  dispose() {
    this.voices.forEach((v) => v.stop());
    Object.values(this.loops).forEach((l) => l.src.stop());
    void this.ctx?.close();
    this.ctx = null;
  }
}
