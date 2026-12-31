# Plan: light, shadows and reflections (asked for on 2026-12-31)

Found with `temp/tools/effects.mjs` (one frozen moment, one effect at a time off) and `temp/tools/carcatch.mjs`. Start each step from `main`, after the glossy paints (`glossy-cars`) are in it: both change `src/render/worldShading.ts`.

## Agreed by the owner

| Step | What | Where | Done when |
|---|---|---|---|
| 1 | Cars catch shadows. `receiveShadow` was never true on any car, so `kdCarShadow` never ran. The flag alone darkens a car under a bridge only a little: the sun's shine in the paint (`kdSunHere`) must ask the shadow map, too, as the road's gleam does (`kdSunlit`) | `playerCarView.ts`, `trafficRenderer.ts`, `ghostWreck.ts`, the hood in `game.ts`, `worldShading.ts` | a car under a bridge is clearly darker than one in the sun, no stripes on roofs and doors in noon and low sun, High and Medium; row 30 of `PROGRESS.md` and the README are true |
| 2 | Lamps in a wet road are one long streak. Now five fixed samples (`kdLong`) show as separate dots | `worldShading.ts`, `KD_ROAD` with `kdMirrorOn` | no row of dots in rain and in fog at night, High and Medium |
| 3 | A small lens flare for the sun, wide and flat. It belongs to the glow (same switch), goes when something stands before the sun, none in clouds, fog and tunnels, none on Low | `shafts.ts` or beside it, `picture.ts` | seen with a low sun ahead, gone behind a truck, the road stays readable |

Measure the frame rate of each on High and Medium before it goes into `main`.

## Agreed in the evening of 2026-12-31, built together with the glossy paints

| Part | What | Why |
|---|---|---|
| A | Paint mirrors the real surroundings: a small live cube picture around the own car, one side a picture, blurred by steps (what PMREM does) | trees, houses, bridges and other cars run over the paint; High only; the most work and cost |
| B | A real low-beam pattern for the headlights: bright middle, sharp edge, the kink to the right | seen in every night drive, hardly any cost |
| C | Two more shadow maps further out (cascades) | real shadows of trees and cars beyond 30 m; two more passes |
| D | Depth of field in the menu and after a crash only | looks like a photo; while driving it would hide the traffic |
| E | Light through skin of driver and characters | seen close up only |

Not worth it: FogExp2 (the mist is exponential already, and the distance fog hides the end of the road), a fixed HDRI photo (the sky moves with the hour), a LUT (the same colours as the formula), baked lightmaps (the sun moves, the road has no end).
