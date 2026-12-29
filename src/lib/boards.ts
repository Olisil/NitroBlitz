/** Shared by the game and the server: which leaderboards there are, and what a believable lap is. */

/** Fastest lap to believe, seconds: about 72 % of what the computer manages with everything turned up. */
export const FLOOR: Record<string, number> = { klippan: 17.8, backarna: 20.2, dubbelhoppet: 20, attan: 12.8, snopasset: 22, "stora-ravinen": 29.4 };
/** Raise when the physics change so much that old times no longer compare: the lists then start afresh. */
export const SEASON = 1;
export const TOP = 10;
export const CARS = 4;
export const boardKey = (track: string, weather: string) => `${track}:${weather}`;

export interface Score { name: string; car: number; time: number }

/** A tidy name of 2–14 characters, or null. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const n = raw.normalize("NFC").replace(/[^\p{L}\p{N} ._\-!]/gu, "").replace(/\s+/g, " ").trim();
  if ([...n].length < 2 || [...n].length > 14 || !/[\p{L}\p{N}]/u.test(n)) return null;
  const flat = n.toLowerCase().replace(/0/g, "o").replace(/[1!]/g, "i").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s").replace(/[^\p{L}]/gu, "");
  return /fuck|nigg|hitler|nazi|cunt|faggot|kuk(?!a)|fitta|hora$|^hora|neger|bitch|whore|rapist|v[åa]ldt[äa]/u.test(flat) ? null : n;
}
