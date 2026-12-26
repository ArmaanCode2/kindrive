# The Ferrari: where it stands

Branch `car-ferrari`, `main` merged in (Alto, Wrangler and Nano finished, real indicators, bots that drive any car); the Ferrari is the last of the ten cars in every list. Two reviews and a second look by both, repaired after each. `fe87d32` passed types, build and 3773 of 3774 tests in the cloud (the plate far away, repaired since). **The state after the second look has not run there yet**, and nobody has listened to the sound.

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

## What was repaired after the second look
| Point | Now |
|---|---|
| Number plate far away | 3.7 mm before the bodywork (was 26) |
| Dark lines on both rear shoulders | the lining and side walls of the cabin came up to 37 mm through the paint, the back wall up to 58 mm beside the engine glass: the lining now stays 6 mm under the skin everywhere, the walls end at its edge |
| Grey strip at the foot of the windscreen | plain dark there |
| Fuel cap | on Medium and Low only on the left, dull black, and it lies in the slope of the paint |
| Fins under the rear on Low | whole plates up into the floor; the red strips beside them whole, too |
| Pillar beside the driver | the splinters are out on every level, a plain strip takes their place; people outside see a whole pillar, too (on High and Medium they see the inside of Low, on Low that of the simplest level) |
| Police car | no red on the blades beside the mouth (`blades` in `Places`) |
| Edge of the rims | a dark ring over the bright lip |
| Belts in front | come over the upper edge of the seats |
| Lights on the steering wheel | seen on Medium, too: a plain strip lies before the hollow, the lights 2 mm nearer to the driver |
| Found while looking | holes as fine as a needle in the doors on Medium and Low (paint lies behind them now), a rest of the old back wall in the shoulders of the small seats |

## Shared code changed
| File | What | Other cars |
|---|---|---|
| `carModel.ts`, `roadLights.ts` | `rows` (a lamp that is a row or a line) and `thirdLight.dots` | nobody else gives them: as before |
| `policePaint.ts`, `policeKit.ts` | places by hand for the Ferrari, `drop`, `number` and `blades` in `Places` | places and every pixel the same as in `main` for all nine (compared) |
| `policeGlsl.ts` | two exceptions for this car alone (`LIPPED`) | same lines as before for them |
| `cars/inside.ts`, `cockpit.ts` | `revLights`: lights on a steering wheel | nothing is drawn for cars without them |
| `tools/models/bakeCar.mjs` | `only`: a recipe may leave out parts before anything is worked out | not used by them |

## Tests changed
| Test | What | Why |
|---|---|---|
| `avatar.test.ts` | people as big as the game draws them (`seatSize`) | it took them at full size, in low cars they are drawn at 0.86 to 0.96; the seat that missed by 0.04 mm was the driver's |
| `playerModels.test.ts` | counts the glows a car asks for; from 60 m on five at every car | rows |
| `police.test.ts` | looks for the band and the white below it where the car wears them; for the Ferrari the band 1.67 m ahead instead of 2.1 | `drop`, `blades` |
| `indicators.test.ts` | the Ferrari alone, from the far side at 3 m: a quarter instead of 35 % | its front line lies under the edge of the nose and runs round the corner: 28 to 35 % are seen from there |

## Numbers worth keeping
| What | Value |
|---|---|
| Place of the model | scale 1, x 0, y -0.007, z 0.121; the inside is mirrored |
| Seats | `seats(0.315, -0.215, -0.24, 0.28, -0.239, -0.8)`, people 0.96 and 0.88; feet have 10 mm in front and 8 mm behind, heads behind 5 mm on Low |
| Steering wheel | middle 0.3258, 0.7421, 0.3572; tilt 0.29; radius 0.178 |
| Plates | front y 0.285 z 2.239 on a holder of its own; rear y 0.4 lean 0.13 z 2.277, 2.275, 2.27, 2.258 (measure the last one again after every bake that changes the simplest level); police y 0.42 z 2.356 |
| `LEAN` | 0.2, 0.22, 0.17 |
| Lamps (`SHINE`) | head 0.822, 0.5615; tail 0.72, 0.811 |
| Triangles, body with inside / a wheel | 63926 / 12391, 26472 / 5100, 9823 / 1015, 3308 / 177 (most: 66000 / 13500, 27000 / 6500, 11000 / 1300, 3400 / 420) |
| On the way | Low 174 kB, Medium 401 kB, High 943 kB (limits 175, 420, 1000) |
| Third brake light (`THIRD`) | y 1.09, z -0.545, half 0.19, 13 dots |

## Not perfect
- Low: the pillar beside the driver is one plain dark strip; the joint of the bonnet is a little ragged; a few light points along the header.
- Medium: the rim of the steering wheel covers a small part at the top of the dial (15 %, High 9 %, Low nothing).
- The wreck shows large pale patches on its bent bonnet: shared code, left as it is.
- The front indicator is a guess: the white line turns amber.

Baking: `STAGE=<file>` with the full bake writes the slow part to a file, `FROM=<file>` reads it again. The small helper scripts and that file were not in git and were deleted on 2026-12-26: a new bake starts from the beginning.
