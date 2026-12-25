# Handoff: four new cars (Alto, Wrangler, Nano, Ferrari)

Written 2026-12-25 for a new session that knows nothing about this work. Places in the code are from commit `a96344c`; search for the
name if they have moved. `CLAUDE.md` has the owner's rules and comes before everything here.

## 1. What the owner wants, in their words

> i want to implement 4 car models . nano and ferrari in sports car category, alto in hatchbag , wrangler in heavy. i want these to be
> implemented in the app. [...] starts implementing them one by one. it should not hold back in making any improvements in the desgin and
> go all out. and also include both the claude and gemini helium xhigh reviews for each model deisgns

What follows from that:
- **This is the go for all four.** Begin at once, finish one car, then take the next without waiting. After each car show the owner its pictures and go on.
- "Go all out" is about the design: lamps, rims, inside, living displays, police version, wreck, sound. Section 6 has ideas for each car.
- **Two reviews of every car's design**, one by Claude and one by Gemini Helium xhigh (section 7). Gemini is asked for in this work; for anything else it stays "only when asked".
- Building is allowed, going live is not: that needs a new yes, once, at the end. Never push.

## 2. Where we are

KinDrive is a free driving game in the browser (TypeScript, three.js, Rapier, one Cloudflare Durable Object for each room): up to 8 friends, one endless road, the same traffic for everybody.

| | |
|---|---|
| Live | https://kindrive.kindrive.workers.dev, build `fca2846d21`, protocol 21, since 2026-12-25 |
| Code | branch `main`. Far ahead of GitHub until the owner pushes: only they push |
| Cars today | Swift (hatchback), Fortuner, Scorpio (heavy), BRZ, Porsche, M8 (sports) |
| Tests | 3434 pass, types and build clean; all bots pass |
| Sizes | main file 249 kB (limit 270), first visit 2300 kB (limit 2500; the owner's own limit is 3 MB) |

` M CLAUDE.md` in `git status` is the owner's own uncommitted edit: leave it alone and out of every commit.

## 3. The four models

They are the owner's downloads and lie unpacked in `car_models/raw/<id>/` (never commit `car_models/`). I looked at all four from every side and from inside: complete and
undamaged. The overview pictures are in `temp/tools/out/later/four-cars/four-<id>.jpg` (not in git).

| | `alto` | `wrangler` | `nano` | `ferrari` |
|---|---|---|---|---|
| Category, name in the menu | `hatchback`, Alto | `heavy`, Wrangler | `sports`, Nano | `sports`, Ferrari |
| Model | "2020 Maruti Suzuki Alto 800" | "2007 Jeep Wrangler Rubicon", two doors, hard top | "Tata Nano" | "Ferrari Daytona SP3 \| www.vecarz.com" |
| By | BHP3D | Ddiaz Design | BumpkinCZ | vecarz |
| Licence (license.txt) | CC BY 4.0 | **CC BY-NC-SA 4.0**, like Swift, BRZ, M8 | CC BY 4.0 | CC BY 4.0 |
| Page: sketchfab.com/3d-models/... | `2020-maruti-suzuki-alto-800-dad66ee4a05a4f51bd0b9bf64ba6d4ef` | `2007-jeep-wrangler-rubicon-693abb51754b46e28edd06c2c9b6b861` | `tata-nano-b40695a12723449dbdc5976700c8f1b6` | `ferrari-daytona-sp3-wwwvecarzcom-0e2db7979f52452f8705e3ae2068e99d` |
| Triangles, pieces, materials | 634,000 / 107 / 32 | **33,900** / 24 / 13 | 170,000 / 28 / 23 | **2,208,000** / 524 / 66 |
| `place` (scales fitted to the real size: check wheelbase, track and tyre radius) | `scale: 0.791, back: true, x: 0, y: 0, z: -0.213` | `scale: 100, back: false, x: -0.661, y: 0, z: 1.047` | scale 1.257, `y: -0.045, z: -0.2`, **and a quarter turn** (section 5) | `scale: 1, back: false, x: 0, y: -0.007, z: 0.121` |
| Then it is, metres (long, high, wide with mirrors) | 3.44, 1.52 with aerial, 1.76 | 4.25 with spare wheel, 1.94 with aerial, 1.95 | 3.10, 1.65, 1.99 | 4.69, 1.14, 2.38 |
| Tyres: radius, from x to x | 0.256; 0.571 to 0.723 | 0.408; 0.651 to 0.908 | 0.242; 0.668 to 0.818 | front 0.344; 0.710 to 0.979, rear 0.362; 0.673 to 1.029 |
| Axles at z | 1.101 / -1.261 | 1.385 / -1.047 | 1.057 / -1.210 | 1.196 / -1.451 |
| Steering wheel | on the RIGHT: `mirror` the inside | left | left | on the RIGHT: `mirror` the inside |
| Real size, from memory (check) | 3.445 x 1.515 x 1.475, wheelbase 2.36 | about 4.16 with spare, 1.873 wide, 1.80 high, wheelbase 2.42 | 3.099 x 1.495 x 1.652, wheelbase 2.23 | 4.686 x 2.05 x 1.142, wheelbase 2.651 |

What is special about each:
- **Alto.** The names of its nodes tell what is what (`chassis`, `dash`, `door`, `LIGHT`, `wheel`, `steering`), as in the Scorpio by the same maker. Cream and black inside, a colour screen.
  Take off: the sign on grille, boot, steering wheel and all wheel caps, the "ALTO" plates front and rear, the lettering at the rear left, the stickers on the sun visors.
- **Wrangler.** Tiny numbers in the file (hence the scale of 100, as in the BRZ and the M8 by the same maker: with it wheelbase and tyres are those of the real one) and very few triangles: from outside it is good, but dash, seats and lamps are coarse and dark, their detail is only in
  small blurred textures. The game has no textures on cars, so most of the inside has to be made by hand, like the inside of the Fortuner (`tools/models/cars/fortunerInside.mjs`).
  There are two seats behind. Take off: "Jeep" on the grille and the steering wheel, "RUBICON" along the bonnet, signs in the wheels. The length counts the spare wheel: decide what others can hit.
- **Nano.** Lies crosswise in its file: its nose looks to -X. The dials sit in the MIDDLE of the dash, checked cloth on seats and dash, an engine in the rear. At the tyres it is 1.64 m wide, the real one 1.50:
  probably about 9 % too wide, so look at photos and squeeze it if they say so. Take off: the sign on bonnet, boot, steering wheel, wheel caps.
- **Ferrari.** The hardest one, so the last.
  - 2.2 million triangles: a bake takes minutes and much memory (`node --max-old-space-size=6000`). Leave out what nobody sees (engine, underbody, inside of the nose) before anything else is worked out.
  - Take off: horses and shields on bonnet, grille, wings, wheel caps, headrests, belts, steering wheel; the script on the dash; the name on the brakes; "GS GARAGE" behind the seats.
  - **It has two seats and the engine right behind them, the game has four in every car** (`PASSENGER_SEATS` = 3; lobby, Co-pilot, ragdolls and the view back count on it). The Porsche had the same
    problem: two small seats of our own behind the front ones, people there drawn smaller (`SIZE` in `avatar.ts`). Do the same: the engine room is the place, under the louvres, about z -0.95 to -1.1. Move
    the bulkhead back, measure with `temp/tools/people/fit.mjs`. A rule for cars with two seats would touch the whole room: do not build that without asking the owner.

## 4. Decided already, so do not ask again

- **No logos and no brand names on the cars.** Where one was there is smooth body colour. The names in the menu stay plain: Alto, Wrangler, Nano, Ferrari.
- **Every car of a category drives exactly the same** (`specOf()` gives one object for a category). The Nano drives like a sports car, 270 km/h: that is what the owner wants. Never give a car numbers of its own.
- Everybody sits on the left. New ids go to the END of `CAR_IDS`, in the order they are built.
- Order: **Alto, Wrangler, Nano, Ferrari**: from the easiest to the hardest, each teaching the next. One car at a time.
- No new packages that ship. No file of the models in git, only what the tool bakes. No private paths, names or keys in files or commits.

## 5. First, before any car: make room (one commit, tried with the six cars there are)

| What | Why | Where |
|---|---|---|
| **Police paint has room for 8 kinds of car, there will be 10** | `POLICE_CARS = 8`: it breaks with the third new car. A ninth car would be read as another car's paint. The shader has the 8 in numbers of its own: `kdBadge / 16.0` is 2 x 8, and `axle.x > 7.5` / `< 8.5` mean "in the picture" (field 9), which the ninth and tenth car would hit | `policeGlsl.ts`, `policeKit.ts`, `policePaint.ts`; test `tests/render/police.test.ts` |
| The same: precision | The car's number rides on the red of a colour. With 12 kinds the largest value stays under 32,768 and red keeps 1/512; with 16 it would be 1/256 | `policed()` |
| The same: the size of the picture | It breaks with the FIRST new car: 3 fields in a row, 496 x 816 pixels each, so seven cars are 1488 x 2448 and ten 1488 x 3264, and only 2048 is sure on every card. Four in a row and three rows with fewer pixels for a metre fit (`perMetre` 80: 1587 x 1958), or fields only for the cars in the room | `LIVERY` |
| A quarter turn when a model is placed | The Nano: new x = old z, new z = -old x, for places AND normals. `place` knows only `scale`, `back`, `x`, `y`, `z` | `point` and the normals in `tools/models/bakeCar.mjs`, `source()` in `temp/tools/cars/studio.ts` |
| Raindrops sparkle where the lamps are | One place for all cars: 0.66 to the side, 0.88 high, 2.1 m ahead and behind. The Nano ends at 1.55 m, the Ferrari's lamps are low | `kdLamp` in `src/render/paintDrops.ts`. Only if it costs nothing measurable |

## 6. One car, step by step

`temp/design-cars.md` tells how a car is made and what the first six taught (section 7: read it, it saves days). `temp/car-helpers.md` (not in git) has the limits, the picture tools and how to
work. The head of `tools/models/bakeCar.mjs` explains every entry of a recipe. Best recipes to start from: Alto from `scorpio.mjs`, Wrangler from `brz.mjs` and `fortunerInside.mjs`, Ferrari from `porsche.mjs`.

| Step | What | Done when |
|---|---|---|
| 1 | Shape: size, wheels, hip points of the four seats | `SHAPES[<id>]`, measured on the model, not guessed. Seats before the inside is judged: they decide the driver's eye. Then, with another car's model as a stand-in, let the cloud run the tests that drive and crash every car (`tests/vehicle/`, `tests/simulation*.test.ts`): whether a car of 3.1 m or one 1.14 m high passes them is better known before the modelling |
| 2 | Recipe: outside on all four levels | beside its model from eight sides it looks the same; no holes, no logos, no splinters on Low |
| 3 | Inside and what is alive | dash, steering wheel, doors, roof; displays in the car's own style (speed, revs, gear, way, map with friends); mirrors; hands on the wheel |
| 4 | Everything round it | the table below |
| 5 | Pictures | eight sides at levels 0 to 3; from the seat by day, at night, in rain; as a police car, as a wreck, with four people, in the lobby beside the others |
| 6 | Two design reviews (section 7), repairs, a second look | nothing open that a player would see |
| 7 | Tests in the cloud, one commit on `main`, a line in `PROGRESS.md`, pictures to the owner | types, tests and build pass |

**Every place with an entry for each car.** The compiler finds: `CARS`, `CAR_IDS` and `CarId` (`vehicle/cars.ts`), `SHAPES` (`vehicle/shapes.ts`), `INSIDES` (`render/cars/index.ts`), `FILES` (`render/playerModels.ts`),
`PLACES` (`render/plates.ts`: number plates at each level, and before a police car's nose), `LEAN` (`render/lookRound.ts`: whoever looks round has to see the friend right behind), `VOICES` and `BANGS` (`sound/engine.ts`),
`CRACKLE` and `CHARACTER` (`sound/soundSystem.ts`), `CYLINDERS` in `tests/sound/engine.test.ts`, `PAINTS` in `temp/tools/cars/studio.ts`.

**It does NOT find:** `SIZE` in `render/avatar.ts` (people smaller under a low roof: the Ferrari needs it), `THIRD` (third brake light) and `CALIPERS` in `render/playerModels.ts`, `soloColor` in `render/playerColors.ts` (the Porsche is yellow alone),
the lists of cars in the picture tools (`seat.mjs`, `rim.mjs`, `p7car.mjs`, `fit.mjs`, `soundbands.mjs`), `CREDITS` in `ui/settings/model.ts`, the README (credits; the sentence about what is not under MIT: **the Wrangler belongs there**),
`assets-src/cars/SOURCE.md`. The protocol becomes 22 with the first car (an older page does not know the new names); one number is enough for all four as long as none is live.

**Ideas for "all out"** (take what looks good, add your own):

| Car | Outside | Inside | Sound |
|---|---|---|---|
| Alto | real reflectors behind clear lamps, black honeycomb below, thin aerial, black window frames | the colour screen alive with the map, cream panels, gear lever and handbrake | 3 small cylinders: a dry, uneven buzz |
| Wrangler | seven slots with depth, round lamps with rings and a cross of light, fog lamps, spare wheel in the car's colour, hinges, steps, mud flaps, black arches | made by hand: round vents, grab handle, four dials, bolts, roll cage, seats with seams | a lazy V6, deep, with tyre hum of its own |
| Nano | big tall lamps with orange, side air scoops, tiny wheels, slots at the rear | checked cloth in the paint's own materials, the pod of dials in the middle alive, thin steering wheel | 2 cylinders in the rear: a putter that sings at the top. The funniest car in the game |
| Ferrari | blades at nose and rear, hidden slim lamps, one line of tail light, twin square exhausts, black glass roof, louvres, big rims with red brakes | carbon, red leather, belts, a curved display of dials, coloured switches | V12: high, clean and singing, the best sound of all |

Improvements of what all cars share are welcome when they show, too. Then the six others must not get worse: compare each of them before and after.

**Limits.** Triangles and file sizes as in `temp/design-cars.md`, section 3, and `temp/car-helpers.md`; `tools/sizeLimits.ts` stops the build. Only the chosen car's simple version is in the first visit, the others come behind it. Eight cars
together may cost High at most 10 % and Medium and Low at most 5 % more than today (`temp/tools/cars/crowd.mjs`, against `fca2846d21`, in turns). The Wrangler starts under its limits: detail is made, not kept.

## 7. The two design reviews of each car

Both at the same time, neither knows what the other finds. Give them pictures AND code. First make one folder for each car with
- `compare-high.jpg`, `compare-low.jpg`: our car beside its model from eight sides (`studio.mjs <id> compare`),
- `seat.jpg`: from the seat straight ahead, left, right, down, by day and at night; `cabin.jpg` (our inside beside the model's),
- `game.jpg`: on the road by day, at sunset, in rain at night, braking; `police.jpg`, `wreck.jpg`, `people.jpg` (four people), `lobby.jpg`.

**What both are asked:** what gives it away as a game car rather than the real one; proportions, lamps, rims, gaps, colours, materials; holes, splinters, turned triangles; anything left of a logo or a name; what is
wrong from the driver's seat; what looks worse than the Porsche or the M8; on Low, what is lost that should not be. In the code: recipe, displays, plates, seats. For each: which picture and where, what one sees, how to repair it, how much it would add. The ten that matter most, worst first.

| | Claude | Gemini Helium xhigh |
|---|---|---|
| How | a fresh subagent (general-purpose), reads and looks, changes nothing, runs nothing | `agy --model gemini-helium-xhigh --effort xhigh --mode plan --print-timeout 45m -p "$(cat task.txt)" > answer.txt`, started in a copy of the project (a git worktree) that holds the picture folder |
| Must be in the task | the folder, the files, "you change nothing" | "You only read. Never call the shell or command tool: a single call ends the review without a result. View the pictures with your tool for viewing files." |
| Known | gets the code and the pictures, not your opinion | sees pictures (tried on 2026-12-25). Takes 10 to 40 minutes. `agy usage` shows the allowance: look before and after, tell the owner; under 20 % of the week ask first |

Then: check every finding yourself before you repair it (reviewers are wrong now and then), repair what is true, take new pictures and let both look once more at what was changed. Two rounds at most, unless something is really broken.
Save the answers beside the pictures and tell the owner in a short table what each of them found.

## 8. How to work here

- **On the owner's PC:** only pictures in their Brave (no window, temporary profile), baking, and frame rates; every heavy command through `node scripts/lib/capped.mjs <command>` (40 % of the processor), one at a time. The page for pictures:
  `node scripts/lib/capped.mjs node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173 --strictPort`; stop exactly that process when done. No download of a browser, no test suite here.
- **Types, tests, build and bots run in the cloud:** commit, write the task into a file without a double quote in it, start `scripts/cloudSession.ps1` in a window of its own, read the result with the tool for cloud sessions. The task that works:

  ```
  You only run tests and report. Do not edit, commit, push or open pull requests.
  Commit <full hash> on main. If the branch is missing: git checkout -b check <full hash>. If the folder is not clean, leave it alone and use a clean git worktree of the commit.
  The machine is Linux with 4 processors, without Windows tools. Run npm ci first. Use Node 24 for every check: npx -y -p node@24 -c '<command>'.
  Run every command in the FOREGROUND: a session that waits for a background command goes to sleep and never reports.
  Side by side in one command: npm run typecheck ; node node_modules/vitest/vitest.mjs run --shard=1/2 ; the same with --shard=2/2 ; npm run build.
  Final report: a table with each check, pass or fail, counts and seconds; all failures in full; the size of the main file with gzip; what was not run.
  ```

- **Tests do not compile shaders.** After any change to a shader, and at the very end, run `node temp/tools/shaders.mjs` (Brave, 2 minutes, all levels). Low once lost its whole road with every test green.
- Commit after each step; the message says what changed for players and ends with the attribution line. Keep `PROGRESS.md` up to date, so that a crash of the PC loses little.
- A copy of the project (git worktree) with a linked `node_modules`: give its Vite a `cacheDir` of its own, and when you remove the copy take the link away first (`cmd /c rmdir <link>`), or the real folder is at risk.
- Write to the owner in simple words, short, with tables and pictures, without emoji.

## 9. When all four are in

1. The whole suite and the build once in the cloud; all bots once, `PLAY=last8` and `PLAY=chase8` too, and a chase with the four new cars as police.
2. `shaders.mjs` on High, Medium and Low; cost of eight cars, new ones and old ones mixed; the menu and the lobby with five sports cars in the list, also at 1024 x 640.
3. Ask the owner for one finished build on their PC, look at it (the first start on Low in a fresh profile, a room with two pages, each new car once), and let them try it.
4. A short report with tables and pictures, what is not perfect, and only then the question about going live. Deploy a clean commit as `CLAUDE.md` says, and compare `/build-id.txt`.
