# The M4: where it stands

(In `main` since 2026-12-31.) Made on a branch `car-m4`, `exact-cars` merged in. The goal: an exact copy of its model, the same for every player (PROGRESS.md). The car is an exact copy of its model for every player: paint, carbon, badges, red leather, lamps, wheels and tyres are the model's. The game's own are only the number plates, the police paint, the people and what the two displays show.

## Numbers worth keeping

All in the game's axes (metres, road = 0, +Z ahead, +X left), with the recipe's place.

| What | Value |
|---|---|
| Place of the model | scale 1, x 0, y -0.0025, z -0.005 |
| Wheel (front left, taken for all four) | middle 0.8656, 0.3353, 1.4915, radius 0.3323, width 0.2743, rim 0.812 of the tyre. Rear: 0.8594, 0.3349, -1.2965, radius 0.339, width 0.288. Measured on the tyres (`wheelmiddle.mjs`): the first numbers were 5 mm off, and the wheel would have wobbled. The model's four tyres are not equally big |
| Length, width | 4.868, 2.0 (over the arches; mirrors 2.04) |
| Seats (hip, from the body's origin) | driver 0.366, -0.11, -0.28; passenger -0.366, -0.11, -0.355; rear 0.31, -0.09, -1.05. People 1 in front, 0.9 behind (`SIZE`) |
| Room over the heads (`fit.mjs`, which takes everybody at full size) | in front 80 to 118 mm; behind -9 to 34 mm, so they need `SIZE`; the tests on people hold with it |
| Steering wheel | middle 0.3671, 0.8436, 0.3351; tilt 0.3805; radius 0.168 (middle of the rim) |
| Display behind the wheel | 0.3662, 0.8655, 0.5963; 0.2844 x 0.1066; lean 0.302 |
| Display in the dash | 0.0042, 0.8674, 0.5248; 0.2576 x 0.1005; lean 0.367, turn -0.143 |
| Middle mirror, door mirror | 0, 1.1492, 0.3417, 0.237 x 0.0566, lean -0.021; 0.9232, 0.9664, 0.459, 0.166 x 0.1115, turn -0.331, lean 0.037 |
| Plates | front y 0.245, lean -0.12 (low down, the model has none and its grille is to be seen); rear y 0.748, lean 0.19, on the model's black holder; police y 0.42, z 2.461. **Measure them again after every bake that changes a level** (server started afresh): `places.mjs m4 0.245,0.42,-0.12 0.748,0.42,0.19 0.42` |
| Lamps (`ROWS`) | no white ones since 2026-12-31 (the owner's wish): `head` is left out, from far off it is one red light; `day`: red along both bent lines; behind along the red bend; `color` and `least` keep them red and softly glowing by day |
| Triangles, High / Medium / Low / far | body 69719 / 26407 / 13217 / 4304; with the inside, as the test counts, 80773 / 37461 / 14820 / 5763 (limits 82000 / 38000 / 15000 / 6500: Medium and Low are nearly full); wheel 14782 / 5648 / 2008 / 146 |
| On the way | `m4.ts` 272 kB (limit 300), `m4Mid.ts` 645 kB (limit 650: hardly any room), `m4Fine.ts` 1277 kB; pictures 152 and 92 kB, relief 111 and 60 kB |
| `ROOFS`, `LEAN` | 1.331, 0.06, 0 (`roofat.mjs`); 0.2, 0.22, 0.12 (first guess, the tests hold) |
| Third brake light | y 1.205, z -1.27, half 0.19: from the place of its housing |

## How it is made

| File | What |
|---|---|
| `tools/models/cars/m4.mjs` | which material is what, its looks, what nobody sees (`hidden`) |
| `tools/models/cars/m4Levels.mjs` | levels of detail: signs, lights, tyres, exhausts, the corner beside the driver each by themselves; from far away each kind of material by itself and wheels made of rings; other materials for Low (`paintLow` and others: without relief smooth carbon shows the blue sky as chrome does) |
| `src/render/cars/m4.ts` | displays, mirrors, hands |

- Bake: `node tools/models/sheets.mjs m4` (only if `pictures` changed), `node tools/models/bakeCar.mjs m4` (30 s). **Wait some seconds before the next picture:** the first one after a bake showed the old files.
- After an edit of `playerModels.ts` (or anything it imports) start the page server again: scripts that import it by its plain name get a second, empty copy. `places.mjs` then says the model is not here, `indicators.mjs` waits for ever and holds the queue for everybody.
- Pictures: `closeups.mjs` with `m4-close.json` and `m4-near.json` (new: `SKY`, `KEYS`, `SPEED`, `EVAL`, `NAME`), `shots.mjs` with `m4-levels.json`, `m4-facets.json`, `m4-lamp.json`, `album.mjs m4 game,police,wreck,people,seat,show`, `seat.mjs`.
- New tools in `temp/tools/cars/`: `inbox.mjs` (what a baked car has in a box), `inmodel.mjs` (the same in the file), `topmost.mjs` (what comes through the skin), `wheelmiddle.mjs`, `roofat.mjs`, `spokes.mjs` (how much of the wheel its spokes cover, for the wheel at speed).

- **Change nothing in `src` while pictures are being taken:** the page loads again and shows the car that stands in. `seat.mjs` now waits for the car itself.
- After every bake: `clearsight.mjs` (how much of the windows and of the red lines a level hides). It found what the eye missed: Low's rear side windows 86 % shut, High 11 %.
- `seatarrival.mjs` (when one's own car takes the place of the stand-in, also on a slow line). More tools: `creases.mjs` (where normals jump on smooth bodywork), `shine.mjs` with `CROP` (single pixels; the coordinator's), `temp/tools/many.mjs` (many commands in one heavy run).

## Colours that differ from the file on purpose

The game's light is not the studio's, so these were moved until the car looks like the model in the game: paint 0.037, 0.0003, 0.0013 (file 0.028, 0, 0); rims 0.05, 0.053, 0.06 (file 0.165); leather 0.036, 0.0035, 0.0042 and darker on the roof (file 0.042, 0, 0 with its picture); lenses black with a trace of light; tyre picture at full strength, so that its letters can be read. The inside never gets quite dark (`SKY.cabin`), as the model has no dark corners at all.

Measured on `m4-compare-high.jpg` (model and car in the same light, mean of a small spot, red green blue of 255):

| Spot | Model | Game |
|---|---|---|
| Door, from the side | 24 14 15 | 32 15 15 |
| Bonnet, from above | 66 46 45 | 96 46 50 |
| Boot, from behind | 39 28 27 | 47 31 32 |
| Carbon roof, from above | 35 36 37 | 49 49 49 |
| Whole front wheel, from the side | 66 66 67 | 66 67 69 |
| Red leather, from above | 144 48 51 | 136 47 55 |

(Measured before the paint was made a third deeper, on 2026-12-31: since then it is the model's red beside it, and on the road a deep wine red.) The roof is a little lighter.

## Not perfect

- Medium and Low: the wheel arches are polygons when one stands right beside them; on Low the exhausts are, too.
- The seam on top of the wide rear arches is still a faint line at a few pixels: it is in the model, too.
- The front lip ends in four small fins on each side: these are the model's.
- In heavy rain at night, seen from straight ahead at bumper height, a bright cloud hangs before the grille: the beams of the headlamps in the rain. That is shared code; no other car was looked at.
- Whoever sits down before the M4 has come sees the inside of the car that stands in for it. It changes by itself (`seatarrival.mjs`; High 12.6 s, Medium 2.9 s, Low 16.2 s, measured once each with the processor held back and other runs beside it; the server for development sends `m4.ts` as 2241 kB, players get 272 kB). On a line of 6 Mbit/s it came after 15 s and in full detail after 42 s, on one of 1.5 Mbit/s after 45 s and not in full detail within 150 s: meanwhile the files of the other cars are fetched, too, and share the line.
- As a police car: the word on the bonnet lies on a sheet behind the scoops (found by the game's own rule, 0.25 high). From above it is whole; from the height of a car its lower part is hidden by the crown of the bonnet. Ahead of the scoops was tried: they cut through its letters. Its place can change with a bake (it was painted on, 0.23, before).
- The narrow edges of the panels are a dull dark red (`seams()` in the recipe, 3813 triangles). That was made before the shader stopped the white dots; perhaps it is no longer needed. Not tried without it.
- The rear brake disc is the front one (the model has another picture for it), and all four wheels are the front left one.
- Nobody has listened to the engine (`src/sound/`).

## What was wrong, and why

| Seen | Cause | Now |
|---|---|---|
| Door mirror torn when one looks ahead | the world is drawn from 0.5 m on, the housing begins nearer | the mirrors are drawn with the inside (`MIRRORS`) |
| Red lines gone, badges six-sided on Medium and Low | all simplified in one pot | groups of their own |
| Splinters from far away | materials joined with each other | each kind by itself |
| Holes where two groups meet | each moved its own edge | those points are held (`lock` in `mesh.mjs`) |
| Black bits through the bonnet | clips a millimetre under its skin | taken out, or 16 mm deeper |
| Wheel at speed a white dish | colour of the game's own rim, cover guessed from triangles that lie behind each other | its own metal, cover measured (`spokes`) |
| Tail lamp plain | `Material_72`, glass ribs before the grey field, was left out | there |
| Lines of light bent, dotted lines at the gaps, once the lacquer was a sharp mirror | two normals a few degrees apart at one point; edges of panels moved by the simplifier; rounded edges of the panels 1 to 4 mm wide that mirror the sky | `smooth` before the levels; skin and carbon with triangles of their own; `seams` in a group: open edges stay on High and Medium; `seams()` in the recipe gives those edges a dull dark red, so a gap is a dark hairline |
| White dots along gaps, arches and rims | normals taken from outside a triangle, edges narrower than a pixel | solved in the shader for all cars (`exact-cars`): no more geometry for it |
| On Low a dark triangle over the driver, then shut rear windows | a corner of a window's frame went when the frames shared their triangles with the rest | group `frames`, Low has those of Medium |
| Triangles that join two materials (0.47 % on Medium, the test allows 0.2) | the simplifier joins near-black plastics of the window frames | `unmixed`: each is of the material of most of its corners, the shape stays the same |
| Splinters in the inside from far away | bent metal of few triangles mirrors the sky | `last`: made dull after the triangles are made; before, one triangle grew across all of them |
| Carbon inside blue | full lacquer, the whole sky in it | `trim`, half the lacquer |
| Arches over the wheels as a group of their own on Low | too few triangles for all the held points: paint lay over the tyre | tried and taken out again |

## Shared files changed

| File | What | Other cars |
|---|---|---|
| `playerModels.ts` | `MIRRORS` in place of the one check for the Nano; `MIRROR_FROM` is gone, `inside()` heeds `MIRRORS` and the AMG GT's `COPIED`; `turned`, `fastTyre`, `fastRim` for a car that gives `out` and `spokes` | the Nano by the same rule as before; nobody else gives them |
| `models/pack.ts`, `bakeCar.mjs` | `tyre` with a third number, `spokes` | not used by them |
| `mesh.mjs` | `m.lock` | none has it |
| `plates.ts`, `shapes.ts`, `avatar.ts`, `bombScene.ts` | the M4's entries. In `shapes.ts` this is physics, too: length 4.868, wheels 0.332 in front and 0.339 behind | |
| `tests/render/playerModels.test.ts` | counts the lamps of the `day` row, too | those with one |
