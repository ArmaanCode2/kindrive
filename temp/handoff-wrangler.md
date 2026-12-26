# The Wrangler: where it stands (2026-12-26, second round)

Branch `car-wrangler`, `main` with the finished Alto is merged in. The models in git are baked from the recipe in git. In the cloud types, build, driving and crash tests passed on `764d0f5`; the full run on the last commit and the two design reviews are still to come.

## Triangles (High / Medium / Low / far)

| Part | Has | Limit |
|---|---|---|
| body | 43287 / 14803 / 6450 / 1309 | 45000 / 15000 / 6500 / 1600 |
| glass | 223 / 223 / 223 / 60 | 3000 / 1200 / 420 / 90 |
| wheel | 3684 / 1500 / 355 / 56 | 5000 / 1500 / 400 / 60 |
| inside | 59955 / 20440 / 6427 / 402 | 60000 / 22000 / 6500 / 1500 |
| steering wheel | 6142 / 1801 / 848 / 78 | 9000 / 4000 / 900 / 100 |
| roof part | 7736 / 2796 / 992 / 104 | 8000 / 3500 / 1000 / 250 |
| on the way, kB (Low, Medium, High file) | 109 / 234 / 561 | 170 / 400 / 950 |

## Numbers worth keeping

| What | Value |
|---|---|
| Box (`shapes.ts`) | length 4.22, width 1.873, height 1.8, low 0.5, high 1.6; wheels radius 0.408, width 0.257, x 0.787, z 1.385 and -1.046 |
| Seats | `seats(0.385, 0.3, -0.36, 0.33, 0.33, -1.04)`; head to roof 158 mm or more for all people on all levels |
| Mirrors | middle at 0.0004, 1.6019, 0.2605; door at 0.883, 1.3325, 0.3 |
| Plates | front y 0.462, z 1.989; rear y 1.015, z 2.113; police y 0.462, z 2.154 (the push bar follows the bumper of **Low**: measure it again after a bake) |
| POLICE | side 0.23 m, bonnet 0.25 m, on the roof 0.20 m high |
| `LEAN` | [0.27, 0.3, 0.14] |
| Lamps (`SHINE`) | head 0.479, 0.987; tail 0.72, 1.041; indicators 0.512, 0.807 and 0.72, 1.041 |

## Shared code, and what it does to the other cars

| File | What | Others |
|---|---|---|
| `src/render/tyres.ts` | A tyre may ask for a dark wall toward the car (`inner`) | Only the Wrangler asks (`INNER` in `playerModels.ts`) |
| `src/render/policePaint.ts` | With under 1.3 m of paint between the wheels the place of the word is measured above the arches | Places of all seven other cars measured before and after: the same |
| `src/render/policeKit.ts` | The aerials stand ahead of a word on the roof | Only the Swift changes: they stood in its letters |
| `tools/models/cars/fortunerInside.mjs` | A line that exports its helpers | None |

## Traps

- The hazard lights take their place from Low and feel for a free one every 2.5 cm: a thin thing before the grille can be missed. That is why the red hooks stand further in on Low.
- The roof part is hidden when the camera flies out after a crash: what hangs on the hoop of the cage has to be in the cabin with it.
- What the police version is fitted to is Low, too: a roof that sinks there bites into the word.

## Known, left as it is

- Police, from ahead: edges of the fog lamps show beside the flashing lamps of the push bar.
- Low: vents and knobs have corners, and seen from outside the inside is plain.
- The bright streak of the headlamps on a wet road is drawn over the bumper when one stands close before the car. The Fortuner and the Scorpio have it, too.
