/** Ten paint schemes. The sponsors are Nassau's own products. */
export interface Livery { name: string; base: string; second: string; accent: string; no: number; word: string; style: 0 | 1 | 2 | 3 | 4 }
export const LIVERIES: Livery[] = [
  { name: "Signal", base: "#101312", second: "#bad70a", accent: "#e6ff4c", no: 98, word: "NASSAU", style: 0 },
  { name: "Kobolt", base: "#1f4fd1", second: "#f4f5f7", accent: "#ff5a1f", no: 7, word: "VOYAGER", style: 1 },
  { name: "Racer", base: "#0c4a35", second: "#e8dfc4", accent: "#f0b429", no: 24, word: "VELLUM", style: 2 },
  { name: "Lava", base: "#d8261c", second: "#ffffff", accent: "#161616", no: 3, word: "PROBE", style: 3 },
  { name: "Arktis", base: "#f1f3f4", second: "#19a7c9", accent: "#0b2f57", no: 41, word: "VIZTUS", style: 4 },
  { name: "Honung", base: "#f5b50f", second: "#15171c", accent: "#ffffff", no: 12, word: "POWERMAP", style: 1 },
  { name: "Plommon", base: "#5b2a86", second: "#ff8fc7", accent: "#ffe14d", no: 55, word: "NASSAU", style: 3 },
  { name: "Mandarin", base: "#ff6a13", second: "#20242b", accent: "#8fe3f5", no: 66, word: "STREAM", style: 0 },
  { name: "Silver", base: "#b7bec6", second: "#c1121f", accent: "#1b1d21", no: 18, word: "VOYAGER", style: 2 },
  { name: "Turkos", base: "#0fb5a6", second: "#0a2540", accent: "#fff3c4", no: 82, word: "PROBE", style: 4 },
];
