# The Ferrari: where it stands

Branch `car-ferrari`, `main` (with the finished Alto) merged in. Built, measured in the page and looked at in every picture of the album; **types, tests and the build have not run on this state**, and nobody has reviewed the design or listened to the sound.

## What was repaired after the first cloud run (15bd93e)
| Test | Was | Now, measured in the page |
|---|---|---|
| Size of Medium | 421 kB of 420 | 400 kB |
| plates: rear on Medium, from far away | 1.45 mm; -16 mm | 2.6 mm; 3.0 mm |
| width of the body | 1.189 of 1.18 | 1.176, the mirrors stand 11 mm nearer |
| who sits behind sees the one in front | 6 % | 44 %, wanted over 40 |
| the dark round the cabin | 2 rays | none |
| feet of the two behind | 0.04 mm too low | 2 mm higher |
| word on the doors | 0.19 m, test made softer | over 0.2 m, the test is as it was in `main` |

The hazard light (`cabins.test.ts`) was left alone: it is replaced on another branch.

## Shared code changed
| File | What | Older cars |
|---|---|---|
| `policePaint.ts` | the word on low doors may reach a little round the shoulder; a word so far ahead that the push bar hides it gives way to a smaller one behind it | places and every pixel of the picture are the same as in `main` for all seven (compared) |
| `policeGlsl.ts` | two exceptions for this car alone (`LIPPED`): what faces up under the nose, and the inner sides of the wings | same lines as before for them |
| `tools/models/bakeCar.mjs` | `only`: a recipe may leave out parts before anything is worked out | not used by them |

## Numbers worth keeping
| What | Value |
|---|---|
| Place of the model | scale 1, x 0, y -0.007, z 0.121; the inside is mirrored |
| Seats | `seats(0.315, -0.215, -0.24, 0.28, -0.238, -0.82)`, people 0.96 and 0.88 |
| Steering wheel | middle 0.3258, 0.7421, 0.3572 (12 mm higher than in the model, so that the whole dial shows); tilt 0.29; radius 0.178 |
| Plates | front y 0.285 z 2.239 on a holder of its own; rear y 0.4 lean 0.13 z 2.277, 2.275, 2.27, 2.303; police y 0.42 z 2.356 |
| `LEAN` | 0.2, 0.22, 0.17 |
| Lamps (`SHINE`) | head 0.845, 0.5615; tail 0.72, 0.811 |
| Triangles, body with inside / a wheel | 60366 / 11144, 25158 / 4608, 9431 / 835, 3315 / 177 |
| On the way | Low 166 kB, Medium 400 kB, High 927 kB (limits 175, 420, 1000) |

## Not perfect
- Low: the front pillar has a small bright sliver and ragged edges from the seat; a dark notch in the dash right of the display.
- The belts of the seats in front go under the leather in places, seen from beside.
- High: small dark leftovers of the roof hinges in the upper corner of the front pillar.
- The word on the doors bends over the shoulder of the car, seen from behind.
- The wreck shows large pale reflections on its bent bonnet.

Baking: `STAGE=<file>` with the full bake writes the slow part to a file, `FROM=<file>` reads it again (three minutes against one). The small helper scripts and that file are in `temp/tools/out/ferrari/` of the working copy, not in git.
