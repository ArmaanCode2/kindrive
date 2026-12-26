# The Ferrari: where it stands

Branch `car-ferrari`, `main` merged in as of 2947678 (Alto, Wrangler and Nano finished, real indicators); the Ferrari is the last of the ten cars in every list. Repaired after both reviews, measured in the page and looked at in every picture of the album; **types, tests and the build have not run on this state**, and nobody has listened to the sound.

## What was repaired after the reviews
| Point | Now |
|---|---|
| Door mirrors | Low and far away: closed housing, border, flat glass and foot by hand; High and Medium: the slot of the clear lens is closed all round |
| From the seat | dark strips behind the pillars, one whole dark sheet under the small windows, the edge of the dash straight |
| Second wiper | the model's own is taken out before the triangles are |
| Glow of the lamps | four small ones in the headlamp, eight along the line at the rear, 13 along the third light; from 12 m to 42 m they turn into one ball, as at the other cars |
| Police car | word on the front half of the doors, 0.21 m; the band 6 cm lower, off the lowest blade at the rear; the number right behind the light bar |
| Wheels | greyer rims, drilled disc, whole cap; bolts and clamps by hand on Low and Medium |
| Lights on the steering wheel | dark, and burn one after the other from 60 to 96 % of the red line, at every level |
| Middle mirror | thin, the right way round, on an arm, the same at all levels |
| Seats | whole headrests, belts on the leather, nothing through the shoulders of the two behind |
| Rear | the blade under the line of light on Low, fins that end flat, dark under the louvres and beside the engine glass |
| Dial | ring white near the red line, the arrows of the hazard lights inside the middle display |

## Shared code changed
| File | What | Other cars |
|---|---|---|
| `carModel.ts`, `roadLights.ts` | `rows` (a lamp that is a row or a line) and `thirdLight.dots` | nobody else gives them: as before |
| `policePaint.ts`, `policeKit.ts` | places by hand for the Ferrari, `drop` and `number` in `Places` | places and every pixel the same as in `main` for all nine (compared) |
| `policeGlsl.ts` | two exceptions for this car alone (`LIPPED`) | same lines as before for them |
| `cars/inside.ts`, `cockpit.ts` | `revLights`: lights on a steering wheel | nothing is drawn for cars without them |
| `tools/models/bakeCar.mjs` | `only`: a recipe may leave out parts before anything is worked out | not used by them |

## Tests changed
| Test | What | Why |
|---|---|---|
| `avatar.test.ts` | people as big as the game draws them (`seatSize`) | it took them at full size, in low cars they are drawn at 0.86 to 0.96; the seat that missed by 0.04 mm was the driver's |
| `playerModels.test.ts` | counts the glows a car asks for; from 60 m on five at every car | rows |
| `police.test.ts` | looks for the band and the white below it where the car wears them | `drop` |
| `indicators.test.ts` | the Ferrari alone, from the far side at 3 m: a quarter instead of 35 % | its front line lies under the edge of the nose and runs round the corner: 28 to 35 % are seen from there |

## Numbers worth keeping
| What | Value |
|---|---|
| Place of the model | scale 1, x 0, y -0.007, z 0.121; the inside is mirrored |
| Seats | `seats(0.315, -0.215, -0.24, 0.28, -0.239, -0.8)`, people 0.96 and 0.88; feet have 10 mm in front and 8 mm behind, heads behind 5 mm on Low |
| Steering wheel | middle 0.3258, 0.7421, 0.3572; tilt 0.29; radius 0.178 |
| Plates | front y 0.285 z 2.239 on a holder of its own; rear y 0.4 lean 0.13 z 2.277, 2.275, 2.27, 2.303; police y 0.42 z 2.356 |
| `LEAN` | 0.2, 0.22, 0.17 |
| Lamps (`SHINE`) | head 0.822, 0.5615; tail 0.72, 0.811 |
| Triangles, body with inside / a wheel | 63888 / 12391, 26393 / 5100, 9755 / 1015, 3322 / 177 (most: 66000 / 13500, 27000 / 6500, 11000 / 1300, 3400 / 420) |
| On the way | Low 173 kB, Medium 400 kB, High 942 kB (limits 175, 420, 1000) |
| Third brake light (`THIRD`) | y 1.09, z -0.545, half 0.19, 13 dots |

## Not perfect
- Low: the pillar beside the driver is made of few, flat pieces; the bonnet joint is a little ragged.
- Medium: the rim of the steering wheel covers a small part at the top of the dial (15 %, High 9 %, Low nothing).
- The wreck shows large pale patches on its bent bonnet: shared code, left as it is.
- The front indicator is a guess: the white line turns amber.

Baking: `STAGE=<file>` with the full bake writes the slow part to a file, `FROM=<file>` reads it again. The small helper scripts and that file are in `temp/tools/out/ferrari/` of the working copy, not in git.
