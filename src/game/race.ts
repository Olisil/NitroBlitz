import { Driver, EXPERT, LEVELS, type Brain, type Level } from "./ai";
import { racingLine, type RacingLine } from "./line";
import { rng } from "./math";
import { Car, collide, SPECS, type Controls } from "./physics";
import type { Weather } from "./surface";
import { Track, type TrackDef } from "./track";

export interface RaceSetup {
  track: TrackDef;
  weather: Weather;
  level: Level;
  laps: number;
  /** Car model (index into SPECS) and livery for each human, 0–2 of them. */
  humans: { car: number; livery: number }[];
  opponents: number;
  /** Fine adjustment of the drivers' pace from earlier results: 0.05 is five per cent quicker. */
  tune?: number;
  seed: number;
}

export interface Entry {
  car: Car;
  driver: Driver | null;
  human: number; // 0, 1 or −1 for the computer
  livery: number;
  name: string;
  lap: number; // laps completed
  lapStart: number;
  best: number;
  last: number;
  finish: number; // total time, 0 until done
  place: number;
  wrong: number;
}

export const DT = 1 / 120;
const NAMES = ["Gianni", "Heidi", "Marcella", "Dieter", "Sabrina", "Klaus", "Ricky", "Ute", "Fabio", "Linda"];

export class Race {
  readonly track: Track;
  readonly line: RacingLine;
  readonly entries: Entry[] = [];
  readonly cars: Car[];
  /** Counts up from −3.6; the lights go out at 0. */
  time = -3.6;
  over = false;

  constructor(readonly setup: RaceSetup, brain: Brain = EXPERT, paceOverride?: number) {
    this.track = new Track(setup.track);
    this.line = racingLine(this.track, setup.weather);
    const rand = rng(setup.seed);
    const total = setup.humans.length + setup.opponents;
    const used = new Set(setup.humans.map((h) => h.livery));
    const liveries = [...Array(10).keys()].filter((l) => !used.has(l));
    const lv = LEVELS[setup.level];
    // Computer drivers start in front, quickest last, so there is somebody to pass.
    const order: number[] = [];
    for (let i = 0; i < setup.opponents; i++) order.push(-1);
    setup.humans.forEach((_, h) => order.splice(Math.max(0, Math.ceil((setup.opponents * 2) / 3)) + h, 0, h));
    order.forEach((h, slot) => {
      const back = 5 + Math.floor(slot / 2) * 8.2 + (slot % 2) * 3.6;
      const spec = h >= 0 ? SPECS[setup.humans[h].car] : SPECS[Math.floor(rand() * SPECS.length)];
      const car = new Car(spec, this.track, setup.weather);
      car.place(this.track.startS - back, slot % 2 ? -2.6 : 2.6);
      car.progress = -back;
      const q = total > 1 ? slot / (total - 1) : 0.5;
      const pace = paceOverride ?? Math.min(0.98, (1 + (setup.tune ?? 0)) * (lv.pace[0] + (lv.pace[1] - lv.pace[0]) * (0.15 + 0.7 * q + 0.15 * rand())));
      const livery = h >= 0 ? setup.humans[h].livery : liveries.splice(Math.floor(rand() * liveries.length), 1)[0];
      this.entries.push({
        car, human: h, livery, name: h >= 0 ? "" : NAMES[livery % NAMES.length],
        driver: h >= 0 ? null : new Driver(car, this.track, this.line, brain, pace, lv, rng(setup.seed * 31 + slot)),
        lap: 0, lapStart: 0, best: 0, last: 0, finish: 0, place: slot + 1, wrong: 0,
      });
    });
    this.cars = this.entries.map((e) => e.car);
  }

  /** A computer driver for a human's car after the flag, so it does a tidy lap of honour. */
  private relief(e: Entry) {
    e.driver = new Driver(e.car, this.track, this.line, EXPERT, 0.7, { error: 0, wander: 0.2, follow: 0 }, rng(5));
  }

  step(controls: Controls[]) {
    this.time += DT;
    const idle: Controls = { steer: 0, throttle: 0, brake: 0, handbrake: true };
    let lead = -Infinity;
    for (const e of this.entries) if (e.human >= 0 && !e.finish) lead = Math.max(lead, e.car.progress);
    for (const e of this.entries) {
      let c = idle;
      if (this.time > 0) {
        if (e.driver) c = e.driver.think(DT, this.time, this.cars, lead === -Infinity ? 0 : e.car.progress - lead);
        else c = controls[e.human] ?? idle;
      } else if (e.human >= 0 && controls[e.human]) c = { ...idle, throttle: 0 };
      e.car.step(DT, c);
      if (this.time > 0) this.timing(e);
    }
    for (let i = 0; i < this.cars.length; i++) for (let j = i + 1; j < this.cars.length; j++) collide(this.cars[i], this.cars[j]);
    this.rank();
  }

  private timing(e: Entry) {
    const { car } = e, L = this.track.length;
    const done = Math.floor(car.progress / L);
    if (done > e.lap) {
      const t = this.time - e.lapStart;
      e.lap = done;
      // The lap of honour is driven by the computer and does not count.
      if (!e.finish) {
        e.last = t;
        if (!e.best || t < e.best) e.best = t;
      }
      e.lapStart = this.time;
      if (done >= this.setup.laps && !e.finish) {
        e.finish = this.time;
        if (e.human >= 0) this.relief(e);
      }
    }
    const p = this.track.s[car.idx];
    const along = car.vx * p.tx + car.vz * p.tz;
    e.wrong = along < -3 && car.vf > 2 ? e.wrong + DT : 0;
    if (!this.over) this.over = this.entries.every((q) => q.finish || q.human < 0) && this.entries.some((q) => q.human >= 0);
  }

  /**
   * How clearly the best human beat, or was beaten by, the quickest rival: the gap as a share of
   * the race time, positive for a win. Rivals still driving are timed by their average speed.
   */
  margin(): number | null {
    const total = this.setup.laps * this.track.length;
    const time = (e: Entry) => e.finish || (this.time * total) / Math.max(1, e.car.progress);
    const me = Math.min(...this.entries.filter((e) => e.human >= 0).map(time)), rival = Math.min(...this.entries.filter((e) => e.human < 0).map(time));
    return Number.isFinite(me) && Number.isFinite(rival) ? (rival - me) / me : null;
  }

  private rank() {
    [...this.entries]
      .sort((a, b) => (a.finish && b.finish ? a.finish - b.finish : a.finish ? -1 : b.finish ? 1 : b.car.progress - a.car.progress))
      .forEach((e, i) => (e.place = i + 1));
  }
}
