# NitroBlitz

A 3D racing game in the browser, as a page on nassau.se. Six circuits with ravines to jump,
brooks and puddles to slide through, touring cars in the DTM manner, trained computer drivers
and two players on one keyboard. Inspired by Sprint 2 (1976) and Performa Cars (2007).

## Run locally

    npm install
    npm run dev        # http://localhost:5173
    npm test

## Deploy as a page under nassau.se (Webflow Cloud)

Same setup as the other Nassau apps: plain Vite + React, `webflow.json` pins `vite`, and no
`base` in `vite.config.ts` since Webflow Cloud sets it from the mount path.

1. nassau.se site settings > Webflow Cloud > create a project from this repository, branch
   `main`, mount path `/nitroblitz`.
2. Publish the site once. After that, every push to `main` redeploys.

The footer's version comes from `package.json`.

## How it is built

| Part | File |
| --- | --- |
| Circuits: control points, jumps, brooks, patches, run-off | `src/game/tracks.ts` |
| Track geometry, height, where a point is on the lap | `src/game/track.ts` |
| Grip per surface, aquaplaning, wet tyres, rain | `src/game/surface.ts` |
| Car physics: four sprung wheels, tyre curve, drift, jumps, collisions (120 steps/s) | `src/game/physics.ts` |
| Racing line and target speeds | `src/game/line.ts` |
| The land round a circuit, drivable outside the kerbs | `src/game/terrain.ts` |
| Computer drivers and the three levels | `src/game/ai.ts`, `src/game/trained.json` |
| Laps, grid, results | `src/game/race.ts` |
| World, cars, effects, cameras | `src/game/render/` |
| Engines: cylinder firings through an exhaust, looped at six revs | `src/game/enginesound.ts` |
| Sound (all synthesised), keys, gamepads | `src/game/audio.ts`, `src/game/input.ts` |

The computer drivers use the same cars and tyres as the players. `npx tsx tools/train.ts`
retrains them: candidates drive every circuit, wet and dry, and the quickest clean ones shape
the next generation. A level sets how much of the trained pace is used and how often a driver
slips up; drivers also ease off slightly when far ahead of the player and push when behind.

Edges are set by the track itself: concrete by ravines, crossings and the start, tyre stacks
outside corners, open verges elsewhere. A car that is off the road for five seconds, or that
rejoins somewhere else, is put back where it left. `gravel` ranges in a circuit are loose ground.

New circuit: add an entry to `src/game/tracks.ts` and run `npm test`, which checks that no
corner is too tight and that every jump can be made in the dry and in the rain.

Add `?debug` to the address to reach the engine as `game` in the console.
The header, theme toggle and support panel are shared with the other Nassau apps.
