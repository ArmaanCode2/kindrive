# The Wrangler: where it stands (2026-12-26)

Branch `car-wrangler`. The car can be driven and looks finished in the pictures. It is **not** reviewed and **no test, type check or build has run on it**. The baked models in git were made from the recipe in git: no new bake is needed to go on.

## What is done

| Part | State |
|---|---|
| Outside | Slots with depth and wire net, round headlamps with ring, bowl and bulb, turn signals, fog lamps, tail lamps, third lamp, hinges, latches, steps, mud flaps, spare wheel with painted cover. No maker's name or lettering |
| Gaps between panels | Dark on High and Medium (`gaps` in the recipe), dark sheets behind them (`outside`), dark frames behind the edges of the panes (`frames`) |
| Inside | All by hand: four living dials, small screen with map (on the side away from the driver), seats, cage, doors, roof, belts, mirror |
| Sound | V6 of its own, cracks, gear whine |
| Police, wreck, people, plates | In place; see below what has not been looked at again |

## What I was doing just now

I had looked at the album parts `game` and `seat` made from the committed models: no fault that I would call serious. I was about to bring the triangles down to the limits. Nothing of that was begun.

## Not done, and known faults

1. **Over the triangle limits** (last bake, High / Medium / Low / far):

| Part | Has | Limit |
|---|---|---|
| body | 43307 / **16070** / **7327** / 1406 | 45000 / 15000 / 6500 / 1600 |
| glass | 223 / 223 / 223 / 60 | 3000 / 1200 / 420 / 90 |
| wheel | 3696 / **1727** / **530** / 56 | 5000 / 1500 / 400 / 60 |
| inside | **60899** / 20888 / **6885** / 402 | 60000 / 22000 / 6500 / 1500 |
| steering wheel | 6142 / 1801 / 848 / 78 | 9000 / 4000 / 900 / 100 |
| roof part | **13038** / **4524** / **1438** / 104 | 8000 / 3500 / 1000 / 250 |
| on the way, kB (Low, Medium, High file) | 119 / 240 / 537 | 170 / 400 / 950 |

   Wheel, inside, steering wheel and roof part are from an earlier bake of the same day; the later changes were to the body. The sums that `playerModels.test.ts` asks for (66000 / 27000 / 11000 / 3400 with the inside) should hold; that is an estimate, not a test. Most of what Low has too much is made by hand (3644 in `outside`, small parts and frames), so fewer corners there help more than the shares.
2. The album parts `police`, `wreck`, `people` and `show` were taken **before** the last bakes. After that the roof on Low, the ribs of the roof and the police aerials changed. The new police picture has not been looked at; only the height of the word over the roof was measured (9 to 14 mm all over, before it was -1 to 16).
3. Low: the aerial on the bonnet's side is so thin that only dots of it are seen (leave it out there, or make it 1 cm wide). Vents and the frame of the middle mirror have corners. From outside the far version of the inside is plain (402 of 1500 triangles used).
4. Police, from ahead: the edges of the fog lamps show as small white corners beside the flashing lamps on the push bar.
5. Two tiny bright spots on Low (top middle of the windscreen, left edge of the rear window) got a sheet and a wider frame in the last bake; in the album pictures I did not see them any more, but I did not look at them close up.
6. The two design reviews the owner wants for each car have not been made.

## Numbers worth keeping

| What | Value |
|---|---|
| Place of the model | scale 100, x -0.653, y 0, z 1.047, not turned |
| Box (`shapes.ts`) | length 4.22, width 1.873, height 1.8, low 0.5, high 1.6 |
| Wheels | radius 0.408, width 0.257, x 0.787, z 1.385 and -1.046 |
| Seats | `seats(0.385, 0.3, -0.36, 0.33, 0.33, -1.04)`; head to roof 147 mm or more for all people on all levels |
| Steering wheel | at 0.385, 1.2, 0.235, tilt 0.42 (measured right: 0.420), radius 0.185, hands at 12 and 196 degrees |
| Middle mirror | at 0.0004, 1.6019, 0.2605, 0.226 x 0.055, turn 0.24, lean -0.05 |
| Door mirror | at 0.883, 1.3325, 0.3, 0.151 x 0.149, turn -0.312, lean 0.044 |
| Plates | front y 0.462, z 1.989 (on a flat holder of its own); rear y 1.015, z 2.113 (on the cover of the spare wheel); police y 0.462, z 2.15 |
| `LEAN` | [0.27, 0.3, 0.14]; good in `sweep.mjs`, 123 mm of room round the eyes. [0.24, 0.24, 0.14] saw only 75 % of the face behind |
| Cracks of the exhaust | size 0.0009, hard 0.42, top 4600, thump 0.62: strongest note 0.18 (the test allows 0.35) |

The box differs from the one tested before (length 4.05, wheels x 0.78 and z -1.047): the driving and crash tests have to be run again for it.

## Shared code I changed

| File | What | Why |
|---|---|---|
| `src/render/tyres.ts` | The wall of the tyre toward the car is darker, for all cars | Under a high car it shone light grey |
| `src/render/policeKit.ts` | When the word lies on the roof, the aerials stand ahead of it | They stood in the letters. By the numbers cars with a boot do not change; not looked at in pictures |
| `tools/models/refine.mjs` | Taken over whole from `car-alto` | Own shares by place |
| `tools/models/cars/fortunerInside.mjs` | Only a line that exports its helpers | The Wrangler's inside uses them |
| `temp/tools/cars/sweep.mjs` | Copied from `car-nano` | Finds `LEAN` and cracks |

`car-alto` has a narrower light bar for police cars (`buildKit` takes a width there): merging `policeKit.ts` needs a look.

## Tests

I know of no test that fails, because none has run. These I would look at first:

- `playerModels.test.ts`: sums of triangles, box against `shapes.ts`, free view from the seat (the housings of the door mirrors are in the cabin now).
- `plates.test.ts`: the rear plate measures 11 to 14 mm at its sides (allowed: `FRAME.deep`), the front one 3 mm.
- `cabins.test.ts`: the hazard lights need flat bodywork beside the lamps; not measured.
- `police.test.ts` and `tyres.test.ts`: for all cars, because of the two shared changes.
- `lookRound.test.ts`: whether something of the cage or the loudspeakers is nearer than 7 cm to a head that leans over.
- `engine.test.ts`: its rules were measured in the browser with the committed sound, all good.

## The next three steps

1. Run type check, tests and build in the cloud on this branch, and repair what they find.
2. Take the whole album again (`police`, `wreck`, `people`, `show` first), look at every picture; bring body, wheel and roof part on Medium and Low under the limits in the same bake as the repairs.
3. Merge with `car-alto`, then the two design reviews.
