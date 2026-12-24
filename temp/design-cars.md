# Design: four real cars, five characters

Asked for on 2026-12-24. The owner's decisions: no logos or brand names on the cars (smooth body colour there), everybody sees
the characters, two sports cars picked from a dropdown, all cars of one category drive exactly the same, at most three helpers
at once for this job. No push; going live needs a new yes.

## 1. Who is who

| Car id | Category | In the menu | Length x width x height | Wheelbase | Track | Wheel radius |
|---|---|---|---|---|---|---|
| `swift` | `hatchback` | Hatchback | 3.86 x 1.735 x 1.495 | 2.45 | 1.51 | 0.305 |
| `fortuner` | `heavy` | Heavy car | 4.795 x 1.855 x 1.835 | 2.745 | 1.55 | 0.39 |
| `brz` | `sports` | Sports car: BRZ | 4.265 x 1.775 x 1.31 | 2.575 | 1.54 | 0.32 |
| `porsche` | `sports` | Sports car: Porsche | 4.62 x 2.05 x 1.28 | 2.507 | 1.70 | 0.345 front, 0.355 rear |

Stored choices of before: `hatchback` -> `swift`, `sedan` -> `fortuner`, `sports` -> `brz`. The car of a new player: `brz`.

## 2. Driving belongs to the category, size to the car

- `src/vehicle/cars.ts`: `CATEGORIES[category]` is the `CarSpec` (engine, brakes, grip, weight, springs, and now also wheelbase and
  track as physics has them). `CARS[id] = { id, category, name }`. `specOf(id, tune)` gives the spec object of the category: the same
  object for `brz` and `porsche`. A test holds that.
- In the police chase everybody drives one spec of its own (`CHASE`, the old sedan), police 5 % more, as before.
- `src/vehicle/shapes.ts` (no three.js, no physics: the server and the tests may read it): `SHAPES[id]`: length, width, height, the
  collision box, where the wheels are drawn and how big, the hip points of the four seats, the driver's eye.
- The body's origin stays 0.57 m above the road for every car, so nothing in the protocol changes with the size. Physics keeps its
  wheel radius of 0.34 m (gears and springs are tuned for it); a drawn wheel turns by its own radius.

## 3. How a car is drawn

The way of heroCars.ts stays: no textures on the car, every point carries a material number, the paint shader does the rest.
- Traffic keeps today's three models (`heroData.ts`, levels 1 to 3). Level 0 of them goes.
- A player's car has files of its own: `src/render/models/<id>.ts` (levels 2 and 3 and a simple inside: in the first download),
  `<id>Mid.ts` (level 1), `<id>Fine.ts` (level 0). The last two load when somebody has that car, after the menu.
- Levels: 0 High, 1 Medium, 2 Low, 3 far away.

| Level | Body | Glass | Wheel | Inside (cockpit view) |
|---|---|---|---|---|
| 0 | 45,000 triangles | 3,000 | 5,000 | 60,000 |
| 1 | 15,000 | 1,200 | 1,500 | 22,000 |
| 2 | 6,500 | 420 | 400 | 6,500 |
| 3 | 1,600 | 90 | 60 | none |

- `tools/models/bakeCar.mjs <id> <folder of the unpacked model>` does what is the same for all: read, place, sort into materials,
  simplify, shade, pack. What is special about one car stands in `tools/models/cars/<id>.mjs`.
- What the cockpit needs to know of a car (steering wheel, display, mirrors, lines of light) stands in `src/render/cars/<id>.ts`.

## 4. Who may change what

Each car helper works in a copy of the project (a git worktree) on a branch `car-<id>` and changes only these files:
`tools/models/cars/<id>.mjs`, `src/render/models/<id>*.ts`, `src/render/cars/<id>.ts`, `src/vehicle/shapes.ts` (own entry only),
`assets-src/cars/SOURCE.md` (own line). Anything in shared code that has to change: tell, do not do.

## 5. Order

1. Physics, sizes, categories, dropdown, loading, the baking tool, the picture tool, with a stand-in for each car. (me)
2. The four cars. (three helpers, the fourth car after the first is done)
3. Police versions, dents, glass, sounds, credits, traffic.
4. Characters: base and Jett (me), then four helpers, three at most at once.
5. Cloud checks, review, pictures, frame rate on the PC.

## 6. The characters

- Who there is: `src/game/characters.ts` (`LOOK_IDS`: the driver of before, Jett, Neon, Iso, Sage, Gekko). `CHARACTERS_ON = false`
  brings today's drivers back everywhere. The look travels like the car: `look` in the player list and a message `look`; protocol 14
  for both. An unknown name is the driver.
- Made from nothing, from pictures only: `tools/models/people/<id>.mjs` describes a character as layers, each a distance field
  (`sculpt.mjs`: balls, rods, boxes melted together, cut, wrinkled) or a band laid on one; `human.mjs` has head, body, hands and shoes,
  `node tools/models/bakePerson.mjs <id>` turns them into triangles and writes `src/render/people/<id>.ts`. Nothing is
  taken out of the game they come from, and none of its marks are on them.
- Three levels (High about 30,000 triangles, Medium 13,500, Low 5,000), one file each of about 300 kB on the way, loaded only when somebody
  in the room is that character. A character uses the eleven joints of `src/game/body.ts`: in a seat drawn as an instance, thrown out as
  a skinned mesh whose points follow at most two neighbouring parts.
- Which level: `personLevel(finest, distance)` in `src/render/avatar.ts`, one step simpler from 11 m, two from 28 m.
- The back seats of the BRZ and the Porsche are low (`seatSize`): people there are drawn 10 to 14 % smaller.
- First person: sleeves and gloves of the character (`sleeve`, `hand` in its file; `hand.mjs` for the grip on the wheel).

Learned while making them:
- What comes out of a field is one closed surface. Turning single triangles that seem to face the wrong way tears holes in it, and
  thinning it out makes them large (bald heads on Medium and Low). It turns as a whole.
- Hair is a thin cover over the head: with few triangles it has to grow 1 to 2.5 mm (`cover`), lips too (`swell`).

## 7. What the four cars taught

- `steering.tilt` is more than 0 (the top of the rim is further from the driver); `temp/tools/cars/rim.mjs` measures it. With the wrong sign all looks
  right until one steers.
- A finer car is drawn only when all its meshes are made (`readyLevel`), or the picture stands still while they are.
- On High friends are drawn with the finest model up to 16 m, with the one of Medium up to 45 m, then as on Low.
- Police paint: "inside of the door" (dark) is only asked for near the doors. At a bumper's edge the triangle ran through the whole picture.
- Third brake lights: `THIRD` in `playerModels.ts`. Wipers further down the glass: `wipers` in `src/render/cars/<id>.ts`.
- Pictures of a car: `studio.mjs` (beside its model), `seat.mjs` (from the seat), `p7car.mjs` (in the game; POLICE=1, BRAKE=1).

- (M8) Seats first: `seats` in `shapes.ts` decides the driver's eye, so measure the hip points before the inside is judged. `fit` of the people: 36 to 90 mm of room over every head.
- (M8) From far away (level 3) the tool joins points of different materials and the paint fades to grey: make level 3 out of level 2, each material by itself
  (`farBody` in `m8.mjs`). The wheels of levels 2 and 3 are made by hand there, too (`withOwn`), since thin polished lines tear to splinters.
- (M8) A V8 with two pipes beats in odd waves (1, 3, 5, 7 in two turns), not in half of its eight: the test in `engine.test.ts` listens to those.
- A car with the wheel on the right: `mirror(q)` in its recipe turns the inside round before `sort` sees it.
- A second page server in a working copy with a linked `node_modules` rebuilds Vite's cache there for everybody: give it a `cacheDir` of its own.

- (Scorpio) 1,354,000 triangles in the file: a bake takes 80 to 190 s. The names of its materials say nothing, those of the nodes do. On Low lenses, grille and bumper
  lamps are sheets made by hand: at 6,500 triangles the real ones become splinters.
- (Scorpio) A bright roof lining glows at night: darken it in `looks` and look at it by night.
- Maker's signs hide on the hub of the steering wheel, in the wheel caps and behind side windows: look at each of these places at every level.

## 8. The next two cars (asked for on 2026-12-24; both are built)

| | `scorpio` | `m8` |
|---|---|---|
| Category, in the menu | `heavy`, "Heavy car: Scorpio" | `sports`, "Sports car: M8" |
| Model, by, licence | "2022 Mahindra Scorpio-N", https://sketchfab.com/3d-models/538b10f2860f44e694dc3e9d3e223bf8, BHP3D, CC BY 4.0 | "2020 BMW M8 Competition Coupé", https://sketchfab.com/3d-models/f68a25584899494391c8f2ae28c03b2f, Ddiaz Design, CC BY-NC-SA 4.0 |
| Size in the file | 4.67 long, 1.85 high, 2.18 wide with mirrors | 4.87 long, 1.39 high, 2.15 wide with mirrors |
| `place` | `scale: 1, back: true` (it looks backward) | `scale: 100, back: false` |
| Triangles | 1,354,000 in 186 pieces, 43 materials: three times the others, so baking takes longer | 235,000 in 1140 pieces, 22 materials |
| Steering wheel | on the RIGHT: mirror the inside (x to -x, and turn every triangle round, or it is seen from behind) | on the left, as ours |
| Inside | complete: dash, wheel, screen, door panels, three rows of seats (we use four), roof with a big glass | complete: dash, wheel, screen, four seats |
| Take off | badge on grille, wheel, boot; "SCORPIO" and "4XPLOR" lettering, the small sign on the front wings; both number plates | badge on bonnet, boot, wheel, rims, brakes; "M8" lettering; number plate |
| Keep | cream and orange inside, roof rails, side steps, red brakes | black carbon roof, black mirrors, dark rims, four exhausts |
| Sound | a diesel of its own, lighter than the Fortuner's | a deep V8 with turbo |

Width without mirrors, wheelbase, track, wheel radius and seats: measure on the model, for `SHAPES`. The files lie unpacked in
`car_models/raw/scorpio` and `car_models/raw/m8` (not in git).

### First: room in the first visit
The simple version of a car (levels 2 and 3) weighs 135 to 166 kB and is in the first download for all cars. Two more: about 3060 kB; the
build stops at 2900, and the owner's limit is 3 MB. So the simple versions become files of their own too: that of the chosen car
with the menu, the others in the background after it. Until one is here, a car of the same category stands in for it.
- `playerModels.ts`: `PACKS` and `hasCar` (true for levels 2 and 3 of every car today), `readyLevel`, `drawable`. Whoever builds meshes for all
  `CAR_IDS` at once has to wait for them: `ghostWreck.ts`, `cabins.ts`, `glass.ts`, the police kits.
- `vite.config.ts` (group `cars`) and `tools/sizeLimits.ts` name the cars. The build's sum for the first visit counts only the files named in the page: add the
  biggest simple car, which loads with the menu. New files of their own need a limit of their own, or they fall under the 25 kB for any other script.
- A category can have one car only (the Swift): then any car that is here stands in.
- Do this with the four cars there are, test it (also a download that fails, and joining late), and only then add a new one.

### Police paint has room for four cars (found on 2026-12-24)
`policed()` in `policeGlsl.ts` packs car + 4 x (from the middle) + 8 x slot into the red of a colour: a fifth car would be read as the first one's paint, 0.57 m
too low. The shader takes it apart with `mod 4` and `/ 8`, and column 5 already means "a word". `LIVERY.cars` is 4: the picture is 1984 pixels wide, six cars in one row
would be wider than the 2048 every graphics card can do, so they go into two rows. `tests/render/police.test.ts` counts to four by hand and would not notice.
`police.ts` paints all cars of `CAR_IDS` at once: only those in the room are needed.

### Every place with an entry for each car
The compiler finds these: `CARS`, `SHAPES`, `INSIDES`, `PACKS`, `FILES`, `VOICES`, `BANGS`, `CRACKLE`, `CHARACTER`. It does NOT find these:
`SIZE` in `avatar.ts` (people smaller, so that hair stays under a low roof: the M8 will need it), `THIRD` (third brake light) and
`CALIPERS` in `playerModels.ts`, the names in `vite.config.ts` and `tools/sizeLimits.ts`, `CREDITS` in the settings, the README (credits and the
sentence about what is not under MIT: the M8 belongs there) and `assets-src/cars/SOURCE.md`.
- New ids go to the END of `CAR_IDS`: its order is a number in some places.
- The protocol becomes 15: an older page does not know the new names and would refuse the room's message.
- `garage` in the settings stays: Fortuner and BRZ are the first pick of their category. The list on a button comes by itself with the second car.
- `tests/vehicle/categories.test.ts` already holds every car of a category to the same driving.
