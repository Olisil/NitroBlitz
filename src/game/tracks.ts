import type { TrackDef } from "./track";

/*
  Six circuits. x runs right, z towards the viewer, the third number is height above the water in
  metres. The lap follows the order of the points. Places on the lap are fractions of its length.
*/
export const TRACKS: TrackDef[] = [
  {
    id: "klippan", name: "Costa Turbo", theme: "summer", seed: 11, laps: 4, start: 0.085,
    points: [
      [-70, 62, 9], [-25, 60, 9], [25, 58, 9], [66, 56, 9.5], [92, 36, 10.5], [88, 6, 11], [58, -2, 11],
      [30, 14, 10.5], [4, 12, 10], [-4, -12, 10], [20, -30, 10.5], [58, -34, 11], [80, -54, 11.5], [62, -78, 12],
      [18, -80, 12], [-30, -76, 11.5], [-66, -62, 11], [-58, -32, 10.5], [-34, -8, 10], [-44, 18, 9.5], [-84, 18, 9], [-100, 42, 9],
    ],
    jumps: [{ at: 0.655, gap: 11 }],
    patches: [
      { at: 0.155, side: 0.5, len: 6, wide: 2.6, kind: "water" },
      { at: 0.43, side: -0.45, len: 5, wide: 2.4, kind: "water" },
      { at: 0.87, side: 0.2, len: 4.5, wide: 2.2, kind: "water" },
    ],
    runoff: [
      { from: 0.13, to: 0.25, side: -1, width: 5, kind: "grass" },
      { from: 0.49, to: 0.6, side: 1, width: 6, kind: "gravel" },
    ],
  },
  {
    id: "backarna", name: "Schotter Fantasia", theme: "autumn", seed: 23, laps: 4, start: 0.075,
    points: [
      [-90, 40, 9], [-90, 0, 9.5], [-88, -42, 10], [-66, -66, 11], [-36, -56, 11.5], [-26, -26, 11.5], [-4, -10, 11],
      [18, -28, 11], [22, -60, 11], [48, -78, 11], [80, -66, 10.5], [88, -34, 10], [70, -10, 9.5], [44, 8, 9],
      [52, 32, 9], [82, 40, 9], [90, 64, 9], [66, 80, 9], [20, 76, 9], [2, 52, 9], [-14, 26, 9], [-42, 24, 9], [-54, 50, 9], [-70, 66, 9],
    ],
    gravel: [{ from: 0.46, to: 0.93 }],
    streams: [{ at: 0.115, width: 6 }, { at: 0.405, width: 7 }, { at: 0.8, width: 5 }],
    patches: [
      { at: 0.3, side: -0.3, len: 5, wide: 3, kind: "water" },
      { at: 0.56, side: 0.45, len: 5.5, wide: 2.4, kind: "water" },
      { at: 0.69, side: -0.5, len: 6, wide: 2.2, kind: "water" },
    ],
    runoff: [{ from: 0.4, to: 0.49, side: -1, width: 5, kind: "grass" }, { from: 0.62, to: 0.71, side: 1, width: 5, kind: "gravel" }],
  },
  {
    id: "dubbelhoppet", name: "Doppelsprung Disco", theme: "summer", seed: 37, laps: 4, start: 0.79,
    points: [
      [-100, 56, 10], [-50, 60, 10], [0, 60, 10], [50, 60, 10], [92, 52, 10], [106, 22, 10.5], [88, -2, 11], [50, 0, 11],
      [18, 14, 11], [-14, 14, 11], [-32, -8, 11.5], [-16, -32, 12], [20, -38, 12.5], [60, -40, 12.5], [92, -48, 12.5], [90, -80, 12.5],
      [50, -88, 12.5], [0, -88, 12], [-50, -86, 11.5], [-88, -72, 11], [-86, -40, 10.5], [-68, -14, 10], [-78, 14, 10], [-112, 28, 10],
    ],
    gravel: [{ from: 0.33, to: 0.56 }],
    jumps: [{ at: 0.115, gap: 14, lift: 1.9 }, { at: 0.695, gap: 13, lift: 1.8 }],
    patches: [
      { at: 0.335, side: 0.3, len: 5, wide: 2.6, kind: "water" },
      { at: 0.875, side: -0.35, len: 3.6, wide: 1.8, kind: "oil" },
    ],
    runoff: [{ from: 0.18, to: 0.29, side: -1, width: 6, kind: "gravel" }, { from: 0.5, to: 0.58, side: 1, width: 6, kind: "grass" }],
  },
  {
    id: "attan", name: "Notte Otto", theme: "dusk", seed: 53, laps: 5, start: 0.475,
    points: [
      [-6, 8, 15], [28, 30, 14], [62, 52, 12.5], [94, 46, 11], [106, 14, 10], [98, -22, 9], [72, -42, 8.4], [40, -28, 8],
      [18, -10, 8], [-8, 10, 8], [-34, 32, 8], [-62, 52, 8.6], [-94, 46, 10], [-108, 14, 11.5], [-98, -24, 13], [-70, -40, 14], [-38, -16, 15],
    ],
    jumps: [{ at: 0.9844, gap: 18, lift: 3.2 }],
    streams: [{ at: 0.365, width: 5 }],
    patches: [
      { at: 0.19, side: 0.4, len: 5, wide: 2.4, kind: "water" },
      { at: 0.655, side: -0.3, len: 5, wide: 2.6, kind: "water" },
      { at: 0.8, side: 0.4, len: 3.6, wide: 1.9, kind: "oil" },
    ],
    runoff: [{ from: 0.2, to: 0.34, side: 1, width: 5, kind: "gravel" }],
  },
  {
    id: "snopasset", name: "Eiskalt Amore", theme: "winter", seed: 71, laps: 4, start: 0.085, half: 7,
    points: [
      [-84, 58, 9], [-36, 62, 9], [14, 60, 9.5], [60, 62, 10], [92, 46, 11], [94, 14, 12], [66, -4, 13], [34, 6, 13], [6, 22, 12.5],
      [-24, 18, 12], [-32, -10, 12.5], [-6, -30, 13], [34, -34, 14], [70, -46, 14.5], [74, -76, 14.5], [36, -88, 14], [-16, -80, 13], [-62, -78, 12], [-92, -52, 11], [-78, -18, 10], [-88, 16, 9.5], [-108, 38, 9],
    ],
    jumps: [{ at: 0.708, gap: 6.5, lift: 1.6 }],
    patches: [
      { at: 0.165, side: -0.4, len: 9, wide: 2.8, kind: "ice" },
      { at: 0.32, side: 0.3, len: 6, wide: 2.6, kind: "ice" },
      { at: 0.55, side: -0.3, len: 7, wide: 3, kind: "ice" },
      { at: 0.88, side: 0.35, len: 7, wide: 2.8, kind: "ice" },
    ],
  },
  {
    id: "stora-ravinen", name: "Rallye Romantica", theme: "autumn", seed: 97, laps: 3, start: 0.042,
    points: [
      [-130, 60, 10], [-80, 66, 10], [-30, 64, 10], [20, 66, 10], [70, 62, 10.5], [116, 62, 11], [138, 36, 11.5], [120, 8, 12],
      [84, 12, 12.5], [54, 30, 12.5], [24, 20, 12.5], [22, -10, 12.5], [54, -24, 13], [96, -28, 13.5], [130, -50, 14], [116, -84, 14],
      [70, -86, 14], [40, -62, 13.5], [8, -56, 13], [-24, -84, 13], [-70, -88, 12.5], [-114, -82, 12], [-134, -54, 11.5], [-112, -28, 11],
      [-70, -36, 11], [-40, -22, 11], [-38, 10, 10.5], [-66, 24, 10.5], [-108, 12, 10], [-144, 26, 10],
    ],
    gravel: [{ from: 0.17, to: 0.38 }, { from: 0.56, to: 0.88 }],
    jumps: [{ at: 0.1, gap: 15, lift: 1.9 }, { at: 0.425, gap: 12, lift: 1.7 }],
    streams: [{ at: 0.655, width: 6 }, { at: 0.92, width: 5 }],
    patches: [
      { at: 0.2, side: -0.4, len: 6, wide: 2.4, kind: "water" },
      { at: 0.545, side: 0.4, len: 5, wide: 2.4, kind: "water" },
      { at: 0.76, side: -0.3, len: 5, wide: 2.4, kind: "water" },
    ],
    runoff: [
      { from: 0.21, to: 0.3, side: -1, width: 6, kind: "gravel" }, { from: 0.45, to: 0.53, side: -1, width: 6, kind: "grass" },
      { from: 0.69, to: 0.76, side: 1, width: 5, kind: "grass" },
    ],
  },
];
