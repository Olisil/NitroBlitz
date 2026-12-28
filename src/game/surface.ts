import { clamp, lerp } from "./math";

export type SurfaceId = "asphalt" | "kerb" | "grass" | "gravel" | "water" | "oil" | "ice" | "snow";

interface Surface {
  /** Friction coefficient on dry tyres at walking pace. */
  mu: number;
  /** How much of the grip is left at racing speed (aquaplaning on water). */
  fast: number;
  /** Rolling drag, m/s² per wheel share. */
  drag: number;
  /** Speed-dependent drag, 1/s. */
  splash: number;
  /** How quickly tyres get wet (+) or dry (−), per second. */
  wet: number;
}

export const SURFACES: Record<SurfaceId, Surface> = {
  asphalt: { mu: 1.42, fast: 1.42, drag: 0.12, splash: 0, wet: -0.24 },
  kerb: { mu: 1.3, fast: 1.24, drag: 0.2, splash: 0, wet: -0.2 },
  grass: { mu: 0.72, fast: 0.56, drag: 1.5, splash: 0.06, wet: -0.03 },
  gravel: { mu: 0.78, fast: 0.6, drag: 2.6, splash: 0.12, wet: -0.06 },
  water: { mu: 0.95, fast: 0.4, drag: 0.5, splash: 0.11, wet: 7 },
  oil: { mu: 0.42, fast: 0.24, drag: 0.1, splash: 0, wet: -0.05 },
  ice: { mu: 0.4, fast: 0.3, drag: 0.05, splash: 0, wet: -0.02 },
  snow: { mu: 0.86, fast: 0.72, drag: 0.5, splash: 0.02, wet: 0.02 },
};

export type Weather = "dry" | "rain";

/**
 * Friction for one tyre: what it stands on, how fast it rolls, how wet the rubber still is from
 * the last puddle or stream, and the weather.
 */
export function grip(id: SurfaceId, speed: number, tyreWet: number, weather: Weather): number {
  const s = SURFACES[id];
  let mu = lerp(s.mu, s.fast, clamp((speed - 6) / 26, 0, 1));
  if (id !== "water" && id !== "oil") mu *= 1 - 0.3 * tyreWet;
  if (weather === "rain" && id !== "water" && id !== "ice") mu *= id === "kerb" ? 0.66 : 0.76;
  return mu;
}
