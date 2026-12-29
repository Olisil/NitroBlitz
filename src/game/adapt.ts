import { clamp } from "./math";

/**
 * Next race's adjustment of the rivals' pace. A clear win makes them quicker, a clear defeat
 * slower; a close finish changes next to nothing. One race moves them six per cent at most.
 */
export function adapt(tune: number, margin: number | null) {
  if (margin === null) return tune;
  return Math.round(clamp(tune + clamp(margin * 0.7, -0.06, 0.06), -0.2, 0.2) * 1000) / 1000;
}
