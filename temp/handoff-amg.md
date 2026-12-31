# The AMG GT: where it stands

(In `main` since 2026-12-31.) Made on a branch `car-amg`, with `exact-cars` merged in (the new finish: smooth lacquer over the weave, lamps in their own colour). The goal: an exact copy of its model, the same for every player (PROGRESS.md). The M4 beside it is on `car-m4`.

## The two decisions, and how they came out

| Question | Answer |
|---|---|
| Feet through the floor | Nobody is smaller and no seat was raised. Whoever leans back has the legs out ahead (`LEGS` 0.28 in `lookRound.ts`: a metre ahead of the hips lies 28 cm higher). The feet stand on the model's plate before the pedals, the knees stay under the steering wheel |
| Friends who do not see each other | It was the wings of the race seat beside the head, not the nets. The driver's seat and the nets are as in the model. Whoever sits in front comes 13 cm ahead out of the wings first, then goes over to the middle, then back between the seats (`WINGS` in `lookRound.ts`). The passenger's and the two rear seats (added by the game) have a narrow headrest without wings; the rear ones sit 3 cm lower. **Every pair of places passes the test, no exception was needed** |

## What else was repaired

| Point | Now |
|---|---|
| Pale patches on the shoulders and beside the release handles | a coarse copy of the bodywork, made for the driver's view, came through the paint from within: no longer drawn from outside (`COPIED` in `playerModels.ts`; the tool `pokes.mjs` finds such places) |
| Small parts on Medium, Low and far away | each group by itself (`counts` in `amg.mjs`): struts of the wing, fins, latches, fuel caps, badges, bars of the grille, the ribs behind, door mirrors, straps |
| Pillars inside on Medium and Low | roof and floor are made simpler together and cut afterwards (`whole` and `keep` in `amgRoom.mjs`): before, the cut at 0.93 m tore |
| Words on the steering wheel | turn with it (they were part of the car) |
| Maker's name on the brakes | stands still with them, clean letters |
| Wipers | the model's own on the outside; the driver sees the moving ones of the game (`WIPERS`) |
| Wheel at speed | a clean round edge, dark rings instead of the letters |
| Number plates | front under the star, rear on a thin board on the edge of the diffuser: they hide no lettering |
| Indicators | front: the bow round the lenses turns amber; rear: the row of ribs, one after the other |
| Lamps (last pass) | in front the bow round the lenses is a cool white line by day and night (`day` row; its triangles are chosen by where they lie and which way they look: `onBow` in `amg.mjs`), the lenses keep their ribs; behind, the ribs glow red by day (`least`), stronger when braking. A nose that is pushed in all the way has no glow over it (`white` in `playerCarView.ts`, cars with pictures only) |
| Rims (last pass) | light enough to see the spokes on High and Medium; on Low a dark metal of their own (`lowRim`), silver before |
| Seen from the back seats (last pass) | the flanks behind the doors were open to the road: they have a dark lining (`lining` in `amgRoom.mjs`), and cut tubes of the cage have lids (`outside` with `ends`) |
| Police car | the band is in the driver's colour (it showed strips of the livery), sills clean, the number whole on the roof |

## Numbers worth keeping (metres, heights above the road)

| What | Value |
|---|---|
| Place of the model | scale 1, `quarter` and `back`, z -0.053. Length 4.645 |
| Seats | `seats(0.374, -0.265, -0.54, 0.33, -0.22, -1.25)`; people 0.96 and 0.86; necks 0.25 further back in front (`LEANT`) |
| Looking round | driver: ahead 0.13, to the middle 0.355, back 0.18, up to 3.85 rad over the right shoulder; passenger 0.13, 0.234, 0.18. A change of 5 mm costs a test: `lean.ts` draws maps of what is seen from where, `lean2.ts` looks for a way, `hides.ts` says what hides a face and how near the eye comes to things |
| Those in the back | look 1.5 cm lower than elsewhere (`UNDER_BAR` in `avatar.ts`): the bar of the cage is right before their eyes |
| Steering wheel | middle 0.4005, 0.7225, -0.205; tilt 0; radius 0.162 |
| Display, screen on the console, mirrors | `src/render/cars/amg.ts` |
| Plates | front y 0.22, wide 0.42, z 2.2087, 2.2088, 2.2085, 2.175; rear y 0.362, wide 0.42, z 2.2927, 2.2925, 2.2875, 2.2875; police z 2.33. **Measure again after every bake** (`WHAT=plateplace`) |
| `ROOFS` | 1.181, 0.09, -0.21 (High is 13 mm higher than Low) |
| Lamps | `SHINE`, `ROWS`, `THIRD` in `playerModels.ts`, `INDICATORS` in `indicators.ts` |

## Shared code changed

| File | What | Other cars |
|---|---|---|
| `lookRound.ts`, `avatar.ts` | `LEGS`, `WINGS`, `UNDER_BAR`, `headUp` | no entry: as before |
| `playerCarView.ts` | `white` is 0 once the nose is pushed in all the way | the M4, too |
| `playerModels.ts` | `COPIED`, `WIPERS`, `ROWS.amg`; the inner edge of a tyre of its own at speed is a circle | only the AMG; the last one the M4, too |
| `policeGlsl.ts`, `playerColors.ts`, `playerCarView.ts`, `ghostWreck.ts` | a car with pictures wears the driver's band as a police car | the M4, too; the ten others the same lines as before |
| `policePaint.ts` | the AMG's number on the roof | none |
| Test `playerModels` | the count of glows takes in a `day` row | none has one but the AMG and the M4 to come |
| Test `playerCarView` | a new one for `white` | - |
| Tests `lookRound`, `people`, `avatar` | take the drawn pose into account (legs, height of the head) | same numbers for them |

## Sizes and triangles of the last bake (High, Medium, Low, far)

| Part | Triangles |
|---|---|
| Body | 66229, 23237, 9590, 2741 |
| Inside | 57245, 21039, 4600, 796 |
| Shell seen from inside | 14988, 5782, 1960, 1150 |
| Steering wheel | 10888, 4159, 948, 82 |
| Wheel | 12237, 4296, 1159, 180 |
| Glass | 1363, 759, 379, 110 |

Packed: `amg.ts` 292 of 300 kB, `amgMid.ts` 648 of 650, `amgFine.ts` 1491 of 1500. There is next to no room: whoever adds something takes something away.

## Good to know

- After an edit the page server gives a file another address: `indicators.mjs` then waits for ever. Start the server anew before it.
- `hides.config.ts` runs any of the small tools there: `WHAT=feet`, `hides`, `lean`, `lean2`, `wheels`, `plateplace`; `node temp/tools/cars/pokes.mjs amg`, `roof.mjs`, `lamps.mjs`, `weights.mjs`, `size.mjs`.
- `.vite-amg/` is not ignored by git: add files by name.
- The model is under CC BY-NC-SA, as four older cars are; `CLAUDE.md` allows CC0 and CC BY only. The owner should say yes to it before it goes live.
- The far level (beyond 110 m) is made by hand where the simplifier fails: `plainWheel` in `amgRoom.mjs` (a closed disc with ten spokes), and dull materials for all that is large and flat (`farPaint`, `farPart`, `farRim`, `farTyre`, `farIn` in `amg.mjs`): a mirror in big faces flashes. In a group: `away` (this material on the same picture), `flat` (this one without a picture), `own` (a mesh made by hand), `dim` (less light).
- The own car is always drawn in full. To see the far level: `const v = __game.carView, real = v.setDistance.bind(v); v.setDistance = () => real(130)`, then check that `v.level` is 3.
- A picture with holes (`cut`) takes no colour from its look (`kdPictured` in `src/render/skins/index.ts`): the sign on the dash is darker by `dim`, not by its colour.
- The cage behind the hoop sees less sky than it would (`shaded` in `amgRoom.mjs`), or its metal mirrors the rear window right before the eyes of those in the back.
- Open: normals were not touched anywhere; the mirror in the lacquer showed no facets that called for it on High.
- Open: by night the lenses in front are nearly white from close up, in rain the glow covers the whole lamp; the bow stays readable. `head.bright` in `ROWS.amg` is for the glow, `lamp` of `head` in `amg.mjs` (needs a bake) for the lens itself.
- Open: at speed the turning rim is a blurred disc, so its spokes are not seen then (as on every car).
- On Low another car's inside stands in for some seconds until the AMG has come: a picture tool has to wait for it.
- Known and left: a body thrown out in a crash starts from an upright seat, so it jumps by up to 0.25 m; the calipers on the right sit at the other end of the wheel (as on every car).
