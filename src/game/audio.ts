import { clamp } from "./math";
import type { Car } from "./physics";

/** Everything is synthesised: engines from a few detuned oscillators, the rest from noise. */
class Voice {
  readonly out: GainNode;
  private readonly osc: OscillatorNode[];
  private readonly filter: BiquadFilterNode;
  private readonly tone: GainNode;
  private readonly pan: StereoPannerNode;
  constructor(ctx: AudioContext, dest: AudioNode, shape: WaveShaperNode["curve"], detune: number) {
    this.out = ctx.createGain(); this.out.gain.value = 0;
    this.filter = ctx.createBiquadFilter(); this.filter.type = "lowpass"; this.filter.Q.value = 1.2;
    this.tone = ctx.createGain(); this.tone.gain.value = 0.42;
    this.pan = ctx.createStereoPanner();
    const drive = ctx.createWaveShaper(); drive.curve = shape;
    this.osc = ([["sawtooth", 1, 0.5], ["sawtooth", 0.5, 0.45], ["square", 0.25, 0.3], ["triangle", 2.01, 0.2]] as const).map(([type, mul, g]) => {
      const o = ctx.createOscillator(), a = ctx.createGain();
      o.type = type; o.detune.value = detune * mul; a.gain.value = g;
      o.connect(a).connect(this.tone); o.start();
      return o;
    });
    this.tone.connect(drive).connect(this.filter).connect(this.out).connect(this.pan).connect(dest);
  }
  set(t: number, rpm: number, load: number, vol: number, pan: number) {
    const f = 62 + rpm * 208;
    [1, 0.5, 0.25, 2.01].forEach((m, i) => this.osc[i].frequency.setTargetAtTime(f * m, t, 0.03));
    this.filter.frequency.setTargetAtTime(380 + rpm * 1500 + load * 1700, t, 0.05);
    this.out.gain.setTargetAtTime(vol * (0.5 + 0.5 * load), t, 0.06);
    this.pan.pan.setTargetAtTime(clamp(pan, -0.8, 0.8), t, 0.08);
  }
  stop() { this.osc.forEach((o) => o.stop()); this.out.disconnect(); this.pan.disconnect(); }
}

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private voices: Voice[] = [];
  private loops: Record<string, { g: GainNode; f: BiquadFilterNode; src: AudioBufferSourceNode }> = {};
  private quiet = false;
  volume = 0.55;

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
    this.voices = Array.from({ length: 5 }, (_, i) => new Voice(c, this.master, curve, (i - 2) * 9));
    for (const [n, type, f, q] of [["squeal", "bandpass", 950, 7], ["splash", "bandpass", 1300, 0.6], ["dirt", "lowpass", 420, 0.5], ["wind", "bandpass", 520, 0.4], ["scrape", "bandpass", 2300, 1.6], ["kerb", "lowpass", 130, 2]] as const) {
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
    const near = cars.filter((q) => !mine.includes(q)).map((q) => ({ q, d: Math.hypot(q.x - ear.x, q.z - ear.z) })).sort((a, b) => a.d - b.d);
    const list = [...mine.map((q, i) => ({ q, d: 0, i })), ...near.map((n) => ({ ...n, i: -1 }))].slice(0, 5);
    this.voices.forEach((v, k) => {
      const e = list[k];
      if (!e) return v.set(t, 0, 0, 0, 0);
      const dx = e.q.x - ear.x, dz = e.q.z - ear.z;
      const pan = e.i >= 0 ? (mine.length > 1 ? (e.i ? 0.45 : -0.45) : 0) : (-(dx * Math.cos(ear.yaw) - dz * Math.sin(ear.yaw)) / Math.max(4, e.d)) * 0.8;
      const vol = e.i >= 0 ? 0.2 / Math.sqrt(mine.length) : 0.15 / (1 + (e.d / 9) ** 1.6);
      v.set(t, e.q.fallen ? 0.15 : e.q.rpm, e.i >= 0 ? throttle[e.i] ?? 0 : 0.7, vol, pan);
    });
    const sum = { squeal: 0, splash: 0, dirt: 0, wind: 0, scrape: 0, kerb: 0 };
    let pitch = 950;
    for (const q of mine) {
      const v = clamp(q.speed / 35, 0, 1.2);
      for (const w of q.wheels) {
        if (!w.grounded || q.fallen) continue;
        const s = w.surface;
        if ((s === "asphalt" || s === "kerb") && w.slip > 1.6) { sum.squeal += clamp((w.slip - 1.6) / 9, 0, 1) * 0.055 * (1 - w.wet * 0.8); pitch = 820 + clamp(w.slip, 0, 12) * 28; }
        if (s === "water") sum.splash += 0.16 * v + 0.02 * Math.min(1, v * 6);
        if (s === "grass" || s === "gravel" || s === "snow") sum.dirt += (s === "gravel" ? 0.2 : 0.09) * v;
        if (s === "kerb") sum.kerb += 0.3 * v;
      }
      sum.wind += 0.05 * v * v;
      sum.scrape += q.scrape * 0.16;
    }
    for (const [k, v] of Object.entries(sum)) this.loops[k].g.gain.setTargetAtTime(Math.min(0.5, v), t, 0.05);
    this.loops.squeal.f.frequency.setTargetAtTime(pitch, t, 0.05);
    for (const q of cars) {
      const own = mine.includes(q), d = own ? 0 : Math.hypot(q.x - ear.x, q.z - ear.z), k = 1 / (1 + (d / 10) ** 2);
      if (q.impact > 0.12 && k > 0.08) this.hit(q.impact * k * 0.8, 190, 0.18);
      if (q.landed > 0.15 && k > 0.08) this.hit(q.landed * k * 0.6, 95, 0.22);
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
    this.voices.forEach((v) => v.set(t, 0, 0, 0, 0));
    Object.values(this.loops).forEach((l) => l.g.gain.setTargetAtTime(0, t, 0.05));
  }
  dispose() {
    this.voices.forEach((v) => v.stop());
    Object.values(this.loops).forEach((l) => l.src.stop());
    void this.ctx?.close();
    this.ctx = null;
  }
}
