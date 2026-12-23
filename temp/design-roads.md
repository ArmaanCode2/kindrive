# Phase 3, more kinds of road: how it is built

Three lanes stay, traffic and race know nothing of it. Everything is a pure function of the road's seed and z (only + - * / sqrt and whole-number hashes), so every page has the same.

| Piece | How |
|---|---|
| Mountains | a sixth country (`MOUNTAIN` in `regions.ts`): steep grey rock with snow high up, pines low down, a stream bed on one side. Same tables as the others (`LAND`, `groundColor`, `planting.ts`) |
| Tighter bends there | a third wave in `road.ts` that swings only inside a mountain region, faded in and out over the blend. Slope and bend with the product rule. Smallest radius about 190 m (now 312 m); wanted: 1.2 g at 150 km/h |
| Tunnels | whole chunks (100 m each), 2 to 5 in a row, in mountains (and a short one through a canyon wall). The terrain gets a roof strip between point 2 of both sides (a second index list for those chunks), so no extra mesh for the mountain. One lining (arch, lamps, panels) and one portal face, drawn as instances |
| Light in a tunnel | uniform with the two nearest tunnels (z from, z to): sun, sky light and rain fade to nothing within 25 m of the mouth; lamp light instead. For cars too, they use the same shading patch |
| Sound, rain, wet | the same function `coverAt(z)` 0..1: no rain and drops, dry grip, echo on engine and tyres, wind softer |
| High bridges | whole chunks over a valley: the terrain falls away beside the deck (second index list without the strip next to the deck), piers every 50 m, a floor in the valley, wind at the rail. Walls that collide stay as they are |
| Bridges that cross over the road | exist already |

Checks: 40 roads without gaps between chunks (heights of neighbours agree at the seam), smallest radius, highest grade, no plant or lamp inside a tunnel or under a deck, landmarks not in a tunnel, wreck fit again (`wreckfit.ts`), bots over a tunnel and a bridge, Low measured on the weak chip.
Protocol: a new number, because the road of a seed is another one.
