import { adapt } from "../src/game/adapt";
import { stick } from "../src/game/input";
import { CARS, cleanName, FLOOR } from "../src/lib/boards";
import { handleApi, type D1 } from "../src/server/api";
import { memoryDb } from "../src/server/dev";
import { describe, expect, it } from "vitest";
import { racingLine } from "../src/game/line";
import { Car, SPECS } from "../src/game/physics";
import { DT, Race } from "../src/game/race";
import { grip } from "../src/game/surface";
import { KERB, Track } from "../src/game/track";
import { TRACKS } from "../src/game/tracks";

const go = { steer: 0, throttle: 1, brake: 0, handbrake: false };

describe("surfaces", () => {
  it("water, wet tyres, rain, oil and ice all cost grip", () => {
    const dry = grip("asphalt", 20, 0, "dry");
    for (const g of [grip("water", 20, 0, "dry"), grip("asphalt", 20, 1, "dry"), grip("asphalt", 20, 0, "rain"), grip("oil", 20, 0, "dry"), grip("ice", 20, 0, "dry"), grip("grass", 20, 0, "dry")]) expect(g).toBeLessThan(dry);
  });
  it("water is worse the faster you go", () => expect(grip("water", 32, 0, "dry")).toBeLessThan(grip("water", 6, 0, "dry") * 0.6));
});

describe.each(TRACKS)("track $id", (def) => {
  const t = new Track(def);
  it("has no corner tighter than its own inside wall", () => {
    for (const s of t.s) if (Math.abs(s.k) > 1e-6) expect(1 / Math.abs(s.k)).toBeGreaterThan(t.half + KERB + 2);
  });
  it.each(["dry", "rain"] as const)("every jump can be made in the %s", (w) => {
    const line = racingLine(t, w);
    for (const j of t.jumps) expect(line.speed[t.index(j.a - 1)]).toBeGreaterThan(j.minSpeed + 0.5);
  });
  it("too slow over a ravine means a fall, then a restart on the far side", () => {
    for (const j of t.jumps) {
      const c = new Car(SPECS[0], t, "dry");
      c.place(j.a - 6, 0, 8);
      let fell = false;
      for (let i = 0; i < 120 * 8 && !c.resets; i++) { c.step(DT, { ...go, throttle: 0.05 }); fell ||= c.fallen > 0; }
      expect(fell).toBe(true);
      expect(t.delta(j.b, c.s)).toBeGreaterThan(0);
    }
  });
});

describe("handling and the edges of the road", () => {
  it.each(SPECS)("$name follows a tight corner on full lock and full throttle", (spec) => {
    const c = new Car(spec, new Track({ ...TRACKS[0], jumps: [], half: 60, points: [[-300, 0, 8], [0, 300, 8], [300, 0, 8], [0, -300, 8]] }), "dry");
    c.place(100, 0, 14);
    for (let i = 0; i < 150; i++) c.step(DT, { ...go, steer: 1 });
    expect(c.speed / Math.abs(c.wy)).toBeLessThan(24);
  });
  it("knocks tyre stacks over, and puts a car back after five seconds off the road", () => {
    const t = new Track(TRACKS[0]), k = t.stacks[Math.floor(t.stacks.length / 2)], c = new Car(SPECS[1], t, "dry");
    c.place(k.idx * t.ds - 5, 0, 12);
    const a = Math.atan2(k.x - c.x, k.z - c.z);
    c.yaw = a; c.vx = Math.sin(a) * 12; c.vz = Math.cos(a) * 12;
    let off = 0;
    for (let i = 0; i < 120 * 12 && !c.resets; i++) { c.step(DT, i < 100 ? go : { ...go, throttle: 0, brake: c.vf > 1 ? 1 : 0 }); off = Math.max(off, c.offTime); }
    expect(k.up).toBe(false);
    expect(c.resets).toBe(1);
    expect(off).toBeGreaterThan(4.9);
    expect(Math.abs(c.d)).toBeLessThan(t.half);
  });
});

it("plain fast driving is not a skid; a handbrake slide is", () => {
  const t = new Track(TRACKS[0]), c = new Car(SPECS[0], t, "dry");
  c.place(t.startS, 0, 10);
  let most = 0;
  for (let i = 0; i < 150; i++) { c.step(DT, go); most = Math.max(most, c.skid); }
  expect(most).toBeLessThan(0.06);
  c.place(t.startS, 0, 22);
  for (let i = 0; i < 40; i++) c.step(DT, { ...go, steer: 1, handbrake: true });
  expect(c.skid).toBeGreaterThan(0.5);
});

it("a car nosed into a wall with the foot down is set straight", () => {
  const t = new Track(TRACKS[0]), c = new Car(SPECS[0], t, "dry");
  c.place(t.startS - 10, 5.5, 0);
  c.yaw += Math.PI / 2;
  for (let i = 0; i < 120 * 5 && !c.resets; i++) c.step(DT, go);
  expect(c.resets).toBe(1);
});

it("tyres get wet in a brook and dry again on the road", () => {
  const t = new Track(TRACKS[1]), c = new Car(SPECS[1], t, "dry"), st = t.streams[0];
  c.place(st.a - 8, 0, 14);
  let wet = 0;
  for (let i = 0; i < 240; i++) { c.step(DT, { ...go, throttle: 0.3 }); wet = Math.max(wet, c.wheels[0].wet); }
  expect(wet).toBeGreaterThan(0.8);
  expect(c.wheels[0].wet).toBeLessThan(wet);
});

it("a full field finishes, nobody gets lost and harder levels are quicker", () => {
  const time = (level: "easy" | "medium" | "hard") => {
    const r = new Race({ track: TRACKS[0], weather: "dry", level, laps: 2, humans: [], opponents: 7, seed: 2 });
    while (r.time < 200 && r.entries.some((e) => !e.finish)) r.step([]);
    expect(r.entries.every((e) => e.finish > 0)).toBe(true);
    return Math.min(...r.entries.map((e) => e.finish));
  };
  const [e, m, h] = [time("easy"), time("medium"), time("hard")];
  expect(e).toBeGreaterThan(m); expect(m).toBeGreaterThan(h);
}, 60000);

describe("snowdrifts, touch and rivals that adapt", () => {
  it("a snowdrift slows a car well below what the open road does", () => {
    const t = new Track(TRACKS.find((q) => q.theme === "winter")!);
    expect(t.drifts.length).toBeGreaterThan(20);
    const q = t.drifts[0], run = (d: number) => { const c = new Car(SPECS[1], t, "dry"); c.place(q.s - q.len - 1, d, 22); for (let i = 0; i < 80; i++) c.step(DT, go); return c.speed; };
    expect(run(q.d)).toBeLessThan(run(0) - 4);
  });
  it("one thumb held diagonally gives full throttle and nearly full lock", () => {
    const c = stick(0.707, -0.707);
    expect(c.throttle).toBe(1); expect(c.steer).toBeLessThan(-0.8); expect(c.brake).toBe(0);
    expect(stick(0, 1)).toEqual({ steer: 0, throttle: 0, brake: 1 });
    expect(stick(0.05, 0.05)).toEqual({ steer: 0, throttle: 0, brake: 0 });
  });
  it("rivals get quicker after a clear win, slower after a defeat, within limits", () => {
    expect(adapt(0, 0.05)).toBeGreaterThan(0.02); expect(adapt(0, -0.05)).toBeLessThan(-0.02);
    expect(adapt(0, null)).toBe(0); expect(adapt(0.19, 1)).toBe(0.2);
    const time = (tune: number) => { const r = new Race({ track: TRACKS[0], weather: "dry", level: "medium", laps: 1, humans: [], opponents: 3, seed: 4, tune }); while (r.time < 90 && r.entries.some((e) => !e.finish)) r.step([]); return Math.min(...r.entries.map((e) => e.finish)); };
    expect(time(0.15)).toBeLessThan(time(-0.15) - 1);
  });
});

describe("shared leaderboard", () => {
  const post = (db: D1, b: object) => handleApi(new Request("http://x/nitroblitz/api/scores", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": String(Math.random()) }, body: JSON.stringify(b) }), db);
  const id = (n: number) => n.toString(16).padStart(32, "0"), lap = { name: "Åsa", track: "klippan", weather: "dry", car: 1, time: 25.5, player: id(1) };
  it("knows every track and car", () => { expect(Object.keys(FLOOR).sort()).toEqual(TRACKS.map((t) => t.id).sort()); expect(CARS).toBe(SPECS.length); });
  it("keeps each player's best and the ten quickest", async () => {
    const db = memoryDb();
    for (let i = 1; i <= 12; i++) expect((await post(db, { ...lap, player: id(i), time: 24 + i }))!.status).toBe(200);
    const slower = await (await post(db, { ...lap, player: id(3), time: 40 }))!.json(); expect(slower.place).toBe(3);
    const better = await (await post(db, { ...lap, player: id(12), time: 24.5 }))!.json(); expect(better.place).toBe(1);
    expect(better.boards["klippan:dry"]).toHaveLength(10);
    expect(better.boards["klippan:dry"][0]).toEqual({ name: "Åsa", car: 1, time: 24.5 });
    const all = await (await handleApi(new Request("http://x/api/scores"), db))!.json(); expect(all.boards).toEqual(better.boards);
  });
  it("refuses impossible laps, unknown tracks and bad names", async () => {
    const db = memoryDb();
    for (const b of [{ time: 5 }, { time: "x" }, { track: "constructor" }, { car: 9 }, { player: "1" }, { name: "a" }, { name: "<>" }, { name: "N4zi" }]) expect((await post(db, { ...lap, ...b }))!.status).toBe(400);
    expect(cleanName("  <b>Kalle</b> ")).toBe("bKalleb");
  });
});
