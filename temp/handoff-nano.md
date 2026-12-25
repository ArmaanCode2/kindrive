# The Nano: where it stands (2026-12-26)

Branch `car-nano`. It has `car-alto` up to b6d23c7 in it. Nothing pushed, nothing live, not in `main`.

**In one line:** the car is built and its pictures were looked at; type check, tests and build have NOT been run, and the two design reviews have NOT been done.

## Done

| What | State |
| --- | --- |
| Model, four levels | baked and committed; beside its model from eight sides on all levels |
| Signs of the maker | none left on bonnet, boot, wheel caps, steering wheel |
| Inside | checked cloth cut into the mesh, live dials, map with friends, line of red digits, duck, belts, handbrake, pedals |
| Metal inside | takes the colour of the car (new, works for every car: `uCoat`) |
| Police | word on doors, bonnet and boot; light bar and push bar as wide as the car |
| Plates, wreck, four people, sound of two cylinders | done |
| Album | whole, 41 pictures, no errors, taken with the committed models. All sheets looked at but the last menu picture; an earlier one of it was fine |

## Not done

- Type check, test suite, build, bots: never run for this branch (they run in the cloud).
- Nobody has listened to the sound. Only its numbers were worked out, with an own copy of the sums in `tests/sound/engine.test.ts`.
- Dials, map and mirrors were only looked at standing still, not while driving.
- The six old cars: only the places of their police words were compared, and Swift and Fortuner looked at from the side as police. How the other cars look inside with `uCoat` was not looked at.
- `PROGRESS.md` says nothing about the Nano yet.

I was looking through the last album when the work was stopped. No change is half done.

## Known faults, all small

| Where | What |
| --- | --- |
| Low, from the side | the lines round the doors look dotted (`behindDoors` in the recipe) |
| Medium, roof | the aerial is so thin that it breaks into dots (`hung`, radius 0.0036) |
| Low, from the seat | the rims of the three knobs have corners; the mirrors show plain sky, as in every car on Low |
| Far level | one sees through the inner side of the wheels; the Alto has the same |
| Police, sill | thin red-orange marks on the white under the doors |

## Shared code that changed

| File | Change | Effect on the old cars |
| --- | --- | --- |
| `render/interior.ts`, `render/cockpit.ts`, `game/game.ts` | `uCoat`, `setPaint`: own colour (`surface.w`) inside | meant to be none where `surface.w` is 0; not looked at |
| `render/policePaint.ts` | doors end at the wheels for small wheels too; the word on the doors moves a little when a handle would run through it; a steep bonnet gets the word on the picture from ahead | Swift's word 6 cm lower, Fortuner's 2 cm higher; the others stay |
| `tests/render/police.test.ts` | the bonnet word may be smaller on a narrow car, and may be on the picture from ahead | the limit is lower for cars under 1.75 m wide |
| `tools/models/rounder.mjs` | new: arcs where a model has corners | none |

## Numbers worth keeping

- Place: scale 1.257, wide 0.88, x 0.006, y -0.045, z -0.2, quarter turn. Body 3.09 x 1.496 x 1.654 m.
- Steering wheel: at 0.327, 1.02, 0.445, tilt 0.395, radius 0.168. Front seats 0.11 m further back than in the model.
- Seats: `seats(0.315, 0.035, -0.17, 0.305, 0.12, -0.915)`. Room over the heads 239 to 273 mm in front, 129 to 172 mm behind.
- Wheels: radius 0.242; front width 0.133, x 0.655, z 1.057; rear width 0.148, x 0.652, z -1.21.
- Plates: front y 0.487, z 1.541 / 1.541 / 1.541 / 1.540; rear y 0.5, z 1.535 / 1.535 / 1.535 / 1.529; police y 0.45, z 1.608. No lean.
- LEAN 0.25, 0.4, 0.2: the only one of those tried that passed the sweep, 94 mm of room round the eyes.
- Door mirror: 0.7897, 1.1297, 0.506, 0.152 x 0.103.
- Police words: doors 0.29 m high, bonnet 0.15 (at a height of 0.97 m), boot 0.14.
- Triangles, High / Medium / Low / far: body 42472 / 14970 / 5758 / 1225; glass 550 / 550 / 420 / 90; wheel 4587 / 1448 / 360 / 57; inside 58123 / 21884 / 6446 / 923; steering wheel 7564 / 3400 / 844 / 99; roof 3348 / 2999 / 859 / 200. All inside the limits.
- On the way to a player: Low and far 144 kB, Medium 334 kB, High 753 kB.

## Tests

I expect none to fail, but none has been run. Look first at `police` (its own rules changed), `lookRound`, `plates`, `cabins`, `playerModels`, `engine`. Their sums were worked out by hand in the browser for the Nano and were inside the limits, `lookRound` through the sweep.

## Next three steps

1. In the cloud: type check, whole suite and build on the last commit of `car-nano`. Repair what is red.
2. Look at two old cars from the seat (High and Low), then drive the Nano: dials, map, mirrors and sound.
3. The two design reviews with the pictures and the code, repair what is true, one more look; then the owner sees the pictures and the branch can be merged.

The album is on the PC this was built on, in `temp/tools/out/later/four-cars/nano/` of the working copy of this branch (not in git). To take it again: start the page server, set `BASE` to it, then `node scripts/lib/capped.mjs node temp/tools/cars/album.mjs nano`.
