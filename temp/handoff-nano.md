# The Nano: where it stands (2026-12-26)

Branch `car-nano`, with `main` up to c6f3e73 in it. Nothing pushed, nothing live, not in `main` yet.

**In one line:** the car is finished and its whole album was looked at. A cloud run on b46170d passed but for two tests; both are answered since (the one of the lean here, the one on two wheels in `main`), and the last commit needs one more cloud run. The two design reviews have NOT been done.

## Done

| What | State |
| --- | --- |
| Model, four levels | baked and committed; beside its model from eight sides on all levels |
| Signs of the maker | none left on bonnet, boot, wheel caps, steering wheel |
| Inside | checked cloth cut into the mesh, live dials, map with friends, line of red digits, duck, belts, handbrake, pedals |
| Metal inside | takes the colour of the car, in cars that ask for it (`painted: true`): only the Nano |
| Police | word on doors, bonnet and boot; light bar and push bar as wide as the car |
| Plates, wreck, four people, sound of two cylinders | done |
| Seen from the seat | no slits by doors, floor and feet, pillars and seats whole on Low, dials looked at while driving (three digits fit) |
| Lamps | a small amber drop on either wing and a line between the two chambers of the clear tail lamp (`small` in the recipe), which the model does not have; `SHINE.tailSide` is in the upper chamber |
| Album | whole, 41 pictures, no errors, taken with the committed models and looked at |

## Not done

- Cloud run on the last commit, and the bots.
- Nobody has listened to the sound. Its numbers pass the tests.
- The two design reviews.
- `PROGRESS.md` says nothing about the Nano yet.

## Known faults, all small

| Where | What |
| --- | --- |
| Low, from the seat | the rings of the three knobs have corners; the mirrors show plain sky, as in every car on Low |
| Low, from the side | the lines round the doors are drawn on the paint and look a little stepped, as nothing is smoothed on Low |
| Low, looking back | a small corner of cloth sticks out at the top of the passenger's seat |
| Police, sill | thin red-orange marks on the white under the doors, as on other cars |

## Shared code that changed

| File | Change | Effect on the older cars |
| --- | --- | --- |
| `render/interior.ts`, `render/cockpit.ts`, `render/cars/inside.ts`, `game/game.ts` | `uCoat`, `setPaint`, `painted`: the car's own colour inside | none: white for every car that does not ask. Porsche and Fortuner from the seat, before and after, look the same |
| `render/policePaint.ts` | for cars with small wheels: where the doors end, and the word beside the door handle; for a steep bonnet: the word on the picture from ahead | none: places and the whole paint picture are the same to the last point for all seven older cars |
| `tests/render/police.test.ts` | the word on the bonnet is at least a tenth of the car's width high, never asked to be over 0.15 m; new: a word read from ahead stands whole on both pictures | the limit stays 0.15 m from 1.5 m width on |
| `tools/models/rounder.mjs` | new: arcs where a model has corners | none |
| `temp/tools/cars/sweep.mjs`, `seat.mjs` | the lean is also tried against the drawn head and the neighbour; `SEED` | tools only |

## Numbers worth keeping

- Place: scale 1.257, wide 0.88, x 0.006, y -0.045, z -0.2, quarter turn. Body 3.09 x 1.496 x 1.654 m.
- Steering wheel: at 0.327, 1.02, 0.445, tilt 0.395, radius 0.168. Front seats 0.11 m further back than in the model.
- Seats: `seats(0.315, 0.035, -0.17, 0.305, 0.12, -0.915)`. Room over the heads 239 to 273 mm in front, 129 to 172 mm behind.
- Wheels: radius 0.242; front width 0.133, x 0.655, z 1.057; rear width 0.148, x 0.652, z -1.21.
- Plates: front y 0.487, z 1.541 / 1.541 / 1.541 / 1.540; rear y 0.5, z 1.535 / 1.535 / 1.535 / 1.529; police y 0.45, z 1.608. No lean.
- LEAN 0.21, 0.4, 0.2: 80 mm of room round the eyes (over 70), eyes 90 mm beside the drawn head (under 100). For this the backs of the front seats get narrower toward the head (`taper`): that is a small change against the model.
- Door mirror: 0.7897, 1.1297, 0.506, 0.152 x 0.103.
- Police words: doors 0.3 m high, bonnet 0.15 (at a height of 0.97 m; the test wants over 0.1496, so look at it after every bake), boot 0.145.
- Triangles, High / Medium / Low / far: body 42564 / 14967 / 5862 / 1225; glass 550 / 550 / 420 / 90; wheel 4587 / 1448 / 360 / 57; inside 58359 / 21987 / 6484 / 937; steering wheel 7564 / 3400 / 844 / 99; roof 3348 / 2999 / 859 / 200. All inside the limits, but the inside has only a few left on Medium and Low.
- On the way to a player: Low and far 145 kB, Medium 335 kB, High 756 kB.
- The inside of Low is also what one sees through the windows from outside, on every level: look at both after a change there.

## Next steps

1. Cloud run on the last commit: types, whole suite, build. `lookRound` first: the sweep tool walks the same loops now and is content, but it is not the test.
2. The two design reviews with the pictures and the code, repair what is true, one more look.
3. Merge into `main` (in the lists after the Alto, the Wrangler goes between), a line in `PROGRESS.md`.

The album is on the PC this was built on, in `temp/tools/out/later/four-cars/nano/` of the working copy of this branch (not in git). To take it again: start the page server, set `BASE` to it, then `node scripts/lib/capped.mjs node temp/tools/cars/album.mjs nano`.
