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
