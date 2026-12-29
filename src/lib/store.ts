import type { Layout } from "../game/engine";
import type { Level } from "../game/ai";
import type { CameraId } from "../game/render/cameras";
import type { Quality } from "../game/render/world";
import type { Weather } from "../game/surface";

export interface Prefs {
  players: 1 | 2; track: string; level: Level; adapt: boolean; opponents: number; laps: number; weather: Weather;
  cars: [{ car: number; livery: number }, { car: number; livery: number }];
  cameras: [CameraId, CameraId]; layout: Layout; quality: Quality; muted: boolean;
}
export const DEFAULTS: Prefs = {
  players: 1, track: "klippan", level: "medium", adapt: true, opponents: 5, laps: 4, weather: "dry",
  cars: [{ car: 0, livery: 0 }, { car: 1, livery: 1 }], cameras: ["chase", "chase"], layout: "side", quality: "high", muted: false,
};
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(`nitroblitz:${k}`); return v ? { ...d, ...JSON.parse(v) } : d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(`nitroblitz:${k}`, JSON.stringify(v)); } catch { /* private mode: kept for this visit only */ } };
export const loadPrefs = (): Prefs => {
  const p = read("prefs", DEFAULTS);
  if (!matchMedia("(pointer: fine)").matches && !localStorageHas("prefs")) p.quality = "low";
  return p;
};
function localStorageHas(k: string) { try { return localStorage.getItem(`nitroblitz:${k}`) !== null; } catch { return false; } }
export const savePrefs = (p: Prefs) => write("prefs", p);
export type Bests = Record<string, number>;
export const loadBests = () => read<Bests>("best3", {});
export const saveBests = (b: Bests) => write("best3", b);
