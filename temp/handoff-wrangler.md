# The Wrangler: where it stands (2026-12-26, after two reviews and the second look)

Branch `car-wrangler`, `main` is merged in. The models in git are baked from the recipe in git. `c00ef62` passed all 3635 tests, types and build in the cloud and is in `main`; after it only the recipe and the models changed (the last block of repairs below).

## Triangles (High / Medium / Low / far)

| Part | Has | Limit |
|---|---|---|
| body | 43868 / 14982 / 6485 / 1316 | 45000 / 15000 / 6500 / 1600 |
| glass | 307 / 307 / 299 / 60 | 3000 / 1200 / 420 / 90 |
| wheel | 3023 / 1299 / 321 / 56 | 5000 / 1500 / 400 / 60 |
| inside | 59811 / 20344 / 6369 / 338 | 60000 / 22000 / 6500 / 1500 |
| steering wheel | 6142 / 1801 / 848 / 78 | 9000 / 4000 / 900 / 100 |
| roof part | 7736 / 2796 / 984 / 104 | 8000 / 3500 / 1000 / 250 |
| on the way, kB (Low, Medium, High file) | 107 / 234 / 559 | 170 / 400 / 950 |

## Numbers worth keeping

| What | Value |
|---|---|
| Box (`shapes.ts`) | length 4.22, width 1.873, height 1.8, low 0.5, high 1.6; wheels radius 0.408, width 0.257, x 0.787, z 1.385 and -1.046 |
| Seats | `seats(0.385, 0.3, -0.36, 0.33, 0.33, -1.04)`; head to roof 158 mm or more for all people on all levels |
| Mirrors | middle at 0.0004, 1.6019, 0.2605; door at 0.883, 1.3325, 0.3 |
| Plates | front y 0.462, z 1.989; rear y 1.015, z 2.113; police y 0.462, z 2.143 (the push bar follows the bumper of **Low**: measure it again after a bake) |
| POLICE | set by hand (`BY_HAND` in `policePaint.ts`): doors 0.205 m, between the hinges and with the gap of the door between two letters; bonnet 0.21 m, drawn out 2.36 times along the car; cover of the spare wheel 0.105 m, over the plate; a board on the push bar 0.085 m |
| Dials | middles and sizes in `RINGS` (`wranglerInside.mjs`) and in `src/render/cars/wrangler.ts`, the same in both; the small ones stand 8 mm before the plate, or the edge of the dash covers them |
| `LEAN` | [0.27, 0.3, 0.14] |
| Lamps (`SHINE`) | head 0.479, 0.987; tail 0.72, 1.041. The indicators are in `src/render/indicators.ts`: the round orange lamps in front and on the arch, the red box behind |

## Shared code, and what it does to the other cars

| File | What | Others |
|---|---|---|
| `src/render/tyres.ts` | A tyre may ask for a dark wall toward the car (`inner`) | Only the Wrangler asks (`INNER` in `playerModels.ts`) |
| `src/render/policePaint.ts` | With under 1.3 m of paint between the wheels the place of the word is measured above the arches; places by hand for one car; letters drawn out along a flat bonnet; `placesOf` is told the car | Places of all seven other cars measured before and after: the same |
| `src/render/policeKit.ts` | The aerials stand ahead of a word on the roof; a plate before fog lamps and a board with the word, for a car that asks for them | Only the Swift changes: the aerials stood in its letters |
| `tools/models/cars/fortunerInside.mjs` | A line that exports its helpers | None |

## Repaired after the reviews

| Where | What |
|---|---|
| Lamps | The reversing lamp and the third brake light stay dark until they are used; round hollows and slots on High |
| Rear window | One smooth black border made by hand, the pane is whole |
| Wheels | Five wide solid spokes, no groove |
| Colours | Bumpers, arches and hard top dark grey instead of black: their shape shows in the game; the net behind the slots is dull |
| Seat | All four dials inside the rim, free place for the way, no gear lit in neutral, miles on the map, white compass, both hands at the same height, dark plates behind the glass of the door mirrors, round housing of the middle one on Low |
| Medium | Ribs of the roof, handles, latches, hooks and aerial whole |
| Low | Front bumper, what hangs under it, axles and wipers by hand; one dark line in each gap; brake discs |
| All levels | The backs of the arches are closed: a red line showed through them; no sky through the gap at the front of the bonnet; on Medium and Low nobody sees through under the front arches |
| Police | POLICE on the spare wheel, along the bonnet, on a board on the push bar and free of hinges on the doors; a plate before the fog lamps |

## Repaired after the second look

| Where | What |
|---|---|
| Black shard at the right rear corner | One of the dark strips behind the edges of the panes (`frames` in `wrangler.mjs`): it took the way a pane looks from one thin triangle, was far off, and stood 5 cm out through the hard top. The way now comes from the normals of the pane, and the rear window has a dark ring of its own |
| White slits and dots round the rear window | Not only gaps: the round edge of the pane stood out past the black border and caught the sky. The edge is gone, the border 3 mm wider, and the dark ring lies 2 cm behind it. The lining of the roof came through the left corner by 1.5 cm, too |
| Front arches on Medium and Low | From behind one saw the sky through them: a dark sheet under each |
| Front bumper on Low | Its ends and the back of them are closed |
| Steps | The plastic of the arches; `clad` and `top` one step lighter |
| Windscreen on Low | The black print at the foot of the mirror is flat again (`foot`): one spot shone white |
| Door mirrors | Made by hand on Medium and Low (`housings`); from the seat on Low the crack is gone. The inside made for Low, which the other levels show through the windows, has only what the driver sees of them: whole it came through the finer ones |
| Medium | The wiper of the rear window is made by hand: a splinter of it hung in the window |
| Behind the door | A slit between door and post let the sky through in a white line |

## Traps

- The indicators lie on the bodywork of each level: whoever moves an orange lamp or the red box corrects the entry `wrangler` in `src/render/indicators.ts`. The board on the push bar of the police car stays between the two orange lamps.
- The roof part is hidden when the camera flies out after a crash: what hangs on the hoop of the cage has to be in the cabin with it.
- What the police version is fitted to is Low, too: after a bake that changes its front bumper measure the police plate again.

## Traps of the recipe

- On Medium handles, latches and ribs have pots of their own: in one pot with the bumpers little is left of them.
- On Low the lines in the gaps (`SEAMS`) are laid on the finished bodywork, so they follow it after every bake.
- Behind the gap at the front of the bonnet lies a dark sheet: its lower edge must stay over the bowls of the headlamps.

## Known, left as it is

- Medium: a faint crease on both ends of the front bumper. Low has no wiper on the rear window.
- Low: vents and knobs have corners, and seen from outside the inside is plain.
- The bright streak of the headlamps on a wet road is drawn over the bumper when one stands close before the car. The Fortuner and the Scorpio have it, too.
