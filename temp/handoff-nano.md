# The Nano: where it stands (2026-12-26)

Branch `car-nano`, with `main` up to c00ef62 in it (the repaired Wrangler, the real indicators). Nothing pushed, nothing live, not in `main` yet.

**In one line:** the car is finished; two reviews and a second look by both are done and what was true in them is repaired; the last commit needs one more cloud run (1462668 passed everything but one outdated test, repaired since).

## Repaired after the reviews

| Where | What was wrong | Now |
| --- | --- | --- |
| Seat | the driver sat 43 cm under the roof and looked at the dash | hips and front seats 7.5 cm higher; the lean for looking back still fits |
| Middle mirror | out of the picture when looking ahead, ragged housing | by hand on every level, glued to the windscreen, turned to the driver, whole in the picture |
| Door mirrors | fell apart on Low, a splinter on Medium | closed housing by hand on both (`housing`), a little smaller than that of the body, which one sees from outside |
| Wheels | looked like whitewall tyres, one saw through the holes | rim 0.70 of the tyre, dark ring over the bright lip, dark disc behind the holes (`trim`) |
| Police | orange shreds on the sill, a white strip under the rear bumper, the handle in the L, aerials on the rear window | all gone; the word is 0.27 m high and stays below the handles |
| Wheel arch | dark block under the rear bumper | `ARCH` -0.12, the wall behind the wheel ends there, too |
| Rear window from inside | a gap in its lower edge, a loose arrowhead | an edge by hand (`ledge`), without the wiper and its mount |
| Displays | friends and red digits behind the right arm | friends at the free end, the way is seen; 270 km/h and 1000.0 km stand clear of each other |
| Dials | small numbers, gear at the edge | larger, gear further in; the hazard arrows beside the unit, no longer on the numbers |
| Lamps | lens a white disc by day, tail lamps looked lit | clear lens with a small bright middle; darker red; brake glow at 1.15 m |
| Fog lamp behind, exhaust | splinters, corners | ribs and a round pipe by hand on every level |
| Low | creases on nose and doors, door lines broken, torn fog lamps | paint thinned by how it bends, lines laid on the paint as it is (`doorLines`), each lamp with a share of its own, no rear wiper, large checks on the seats from outside |

## Repaired after the second look

| Where | What was wrong | Now |
| --- | --- | --- |
| Door mirrors | two shells in each other: from the seat the body's behind ours, from outside ours in the body's | each is drawn once (`SHORT` and `isMirror` in `playerModels.ts`: the body's are left out of `hood`, the inside's out of what shows through the windows); the foot reaches into the shell |
| Indicator behind | a flat orange rectangle with an edge in the middle of the lens | a thin dark bar right across the lens between its two chambers, six ribs that burn one after the other (`leds: 6`), begins inside the lens |
| Seat, Medium | a broken black line over the parked wiper | the model's wiper is made of MAT.black, all the car has of it, and `hood` leaves it out |
| Low | headlamp bowl mirrored the blue sky; door lines fell to dashes; grass seen behind the black slat; orange dots on the window sill; floor seen through the grille | a calmer look for the bowl (`calm`); lines with a raised middle that follow the paint to a millimetre; dark sheets behind slat and grille; the rubber lies higher |
| Front arch | a small open wedge behind the tyre | `ARCH` has a value for the front (0) and one for the rear (-0.12) |
| Police | orange hollows and edges in the doors | white and dark |
| Nets | bright without a plate | darker, less shine |

Indicators: the amber top of the headlamp, the upper chamber of the clear part behind, the drop on the wing (`src/render/indicators.ts`): tried on all three levels as the tests do it, and looked at by day and night.

Left as it is: the speed in the red line is still behind the driver's right arm (the line is shorter than the arm is wide there; the same number is large in the dials); the fog lamps ahead have no dark bezel (the model has none); two wipers from the seat and the roof number behind the light bar are the same in all cars.

## Not done

- Cloud run on the last commit, and the bots.
- Nobody has listened to the sound. Its numbers pass the tests.

## Known faults, all small

| Where | What |
| --- | --- |
| Low, from the seat | the rings of the three knobs have corners; the mirrors show plain sky, as in every car on Low |
| Low, looking down to the left | a gap of a few points between dash and door, in front of black |
| Low, from outside, at a very flat angle | single points are missing in the door lines, and a faint dotted seam runs beside the black slat before the rear wheel: nothing is smoothed on Low |

## Shared code that changed

| File | Change | Effect on the older cars |
| --- | --- | --- |
| `render/interior.ts`, `render/cockpit.ts`, `render/cars/inside.ts`, `game/game.ts` | `uCoat`, `setPaint`, `painted`: the car's own colour inside | none: white for every car that does not ask |
| `render/policePaint.ts` | `placesOf` takes the car's id now (from `main`, for the Wrangler). `Places.small`, true only where the paint runs on past both arches: where the doors end, the word below the handles, a white sill, nothing white under the bumpers; for a steep bonnet: the word on the picture from ahead | none: places and the whole paint picture are the same to the last point for all eight older cars |
| `render/policeKit.ts` | on such a small car the aerials go forward until they stand on paint, at the rear edge of the roof | none: every point of the kit is the same for all eight older cars |
| `render/playerModels.ts` | the wall behind a wheel ends with the lining where `ARCH` is 0 or less, `ARCH` for front and rear apart; `SHORT` | none: only the Nano has that |
| `tests/render/police.test.ts` | the word on the bonnet is at least a tenth of the car's width high, never asked to be over 0.15 m; new: a word read from ahead stands whole on both pictures | the limit stays 0.15 m from 1.5 m width on |
| `tools/models/rounder.mjs` | arcs where a model has corners | none |
| `temp/tools/cars/sweep.mjs`, `seat.mjs` | the lean is also tried against the drawn head and the neighbour; `SEED` | tools only |

## Numbers worth keeping

- Place: scale 1.257, wide 0.88, x 0.006, y -0.045, z -0.2, quarter turn. Body 3.09 x 1.496 x 1.654 m.
- Steering wheel: at 0.327, 1.02, 0.445, tilt 0.395, radius 0.168. Front seats 0.11 m further back (`BACK`) and 0.075 m higher (`UP`) than in the model.
- Seats: `seats(0.315, 0.11, -0.17, 0.305, 0.12, -0.915)`. Room over the heads 171 to 197 mm in front, 131 to 172 mm behind.
- Wheels: radius 0.242, rim 0.70 of it; front width 0.133, x 0.655, z 1.057; rear width 0.148, x 0.652, z -1.21.
- Plates: front y 0.487, z 1.541 / 1.541 / 1.541 / 1.540; rear y 0.5, z 1.535 / 1.535 / 1.535 / 1.529; police y 0.45, z 1.608. No lean.
- LEAN 0.21, 0.4, 0.2: 80 mm of room round the eyes (over 70), eyes 90 mm beside the drawn head (under 100), neighbour 121 mm. For this the backs of the front seats get narrower toward the head (`taper`).
- Middle mirror: 0, 1.385, 0.45, 0.236 x 0.06, turn 0.24, lean -0.05; the same numbers stand in the recipe (`GLASS`). Door mirror: 0.7897, 1.1297, 0.506, 0.152 x 0.103.
- Police words: doors 0.27 m high, bonnet 0.15 (at a height of 0.95 m; the test wants over 0.1496, so look at it after every bake), boot 0.14.
- Triangles, High / Medium / Low / far: body 43082 / 14963 / 6490 / 1271; glass 550 / 550 / 420 / 90; wheel 4876 / 1498 / 396 / 58; inside 59262 / 21584 / 6493 / 1431; steering wheel 7564 / 3400 / 844 / 99; roof 3361 / 3000 / 858 / 200. All inside the limits, with only a few left for wheel (Medium and Low), body and inside (Low).
- On the way to a player: Low and far 152 kB, Medium 328 kB, High 759 kB.
- The inside of Low is also what one sees through the windows from outside, on every level: look at both after a change there.

## Next steps

1. Cloud run on the last commit: types, whole suite, build.
2. Merge into `main`.

The album is on the PC this was built on, in `temp/tools/out/later/four-cars/nano/` of the working copy of this branch (not in git). To take it again: start the page server, set `BASE` to it, then `node scripts/lib/capped.mjs node temp/tools/cars/album.mjs nano`.
