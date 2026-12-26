# Checkpoint: four new cars (2026-12-26, night)

The owner's go for all four stands (2026-12-25): Alto, Wrangler, Nano, Ferrari, one after the other, no waiting in between, work in parallel where it can be. Ask before a finished build on the PC, and ask again before going live. Never push. Nothing of this is live; protocol 22.

## Where each car stands

| Car | Branch | State |
|---|---|---|
| Alto | `car-alto`, in `main` | done: two reviews and a second look by both (Claude, Gemini), repaired; 3494 tests, types, build pass in the cloud (7b9cf4a) |
| Wrangler | `car-wrangler`, first state in `main` (f5d340d) | 3553 tests, types and build pass; both reviews are in, repairs being made (`notes/wrangler-repairs.md` beside the pictures), then a second look, cloud run, into `main` again |
| Nano | `car-nano` | built, 3555 tests pass (c183b98); both reviews are in, repairs being made (list beside the pictures, `notes/nano-repairs.md`), then a second look |
| Ferrari | `car-ferrari` | built (0c1d299), cloud run and both reviews running; then one list of repairs, a second look, merge `main` (its branch does not have the Wrangler yet; `policePaint.ts` was changed by Nano and Ferrari) |

Each branch has its working copy under `.claude/worktrees/` (the copy for `car-nano` is `car-nano-build`; the folder `car-nano` holds `car-alto`; `review` is for the reviewers, it holds only copies). In them `node_modules` and `car_models` are links: take the links away before a copy is removed.

## Also asked for on 2026-12-26: real indicators

The owner: the indicators "are not realistic and are just rectangles"; find where they really sit on each car, put the light there, and let it start like a progress bar and end with a cut. Branch `indicators` (working copy `.claude/worktrees/indicators`): the light is a mesh in the shape of the lens, laid on the bodywork, one table per car, one function of time (fills in 200 to 250 ms, holds, goes out at once; 760 ms a period as before), dash arrows and sound in step with it. Cars without an entry get one from their lamps. Built for all ten cars (ddbed0c, merged with `main`); types, build and all tests but one pass: "allocates nothing" finds 96 bytes a picture in Node (0 in Brave), the cause is being measured in the cloud. It goes into `main` before the last three cars; each of them then adds its own entry. Not part of it: a key for left and right, and the traffic's indicators (to be suggested to the owner).

## Go on like this

1. `git worktree list`, `git status` in each copy, read the three handoffs.
2. Finish each car (its handoff says what is missing). One heavy run at a time each, all share the processor limit: 60 % since 2026-12-25, set by the owner (`CLAUDE.md` still says 40 %, the owner has been asked whether to change it).
3. Per car, in the order Wrangler, Nano, Ferrari: look at its album, merge `main` into its branch, cloud run (types, tests in two shards, build), two reviews at the same time, check what they say in the game's own pictures, repair, second look by both, cloud run, merge into `main`, a line in `PROGRESS.md`, a short message with pictures to the owner.
4. Merging: the lists hold all cars at the end in this order: swift, fortuner, brz, porsche, m8, scorpio, alto, wrangler, nano, ferrari. Watch `CAR_IDS`, `SHAPES`, `PLACES`, `LEAN`, `VOICES`, `BANGS`, `THIRD`, `SHINE`, `ARCH`, `FILES`, the comment of protocol 22, README, credits, `SOURCE.md`.
5. When all four are in: section 9 of `temp/handoff-four-cars.md` (whole suite, all bots, `shaders.mjs` on every level, cost of eight cars, menu and lobby with five sports cars), then ask for one finished build.

## To decide or look at before merging

- Ferrari: `tests/render/police.test.ts` was made softer for cars under 1.21 m high (word on the doors 0.19 m, wanted over 0.2). Better: find 1 cm more room, then take that back.
- Nano: the same test allows a smaller word on the bonnet of cars under 1.75 m wide, and one on a steep bonnet that is read from ahead. Check that it still fails for a word nobody can read.
- Nano: `policePaint.ts` moved the word on the doors of two old cars (Swift 6 cm lower, Fortuner 2 cm higher): compare pictures before and after, the old cars must not get worse.
- Nano: metal in the car's own colour inside (`interior.ts`, `cockpit.ts`, `game.ts`): look at two old cars from the seat.
- Wrangler: its box is 4.22 m long, not the 4.05 m that was tested before: driving and crash tests again.
- Wrangler: `tyres.ts` (inner tyre walls darker on all cars) and `policeKit.ts` (aerials ahead of a word on the roof; `car-alto` changed this file too): merge by hand, compare the old cars.
- Nobody has listened to any of the new engine sounds.
- The small scripts of the Ferrari are only in its working copy (`temp/tools/out/ferrari/`): keep that copy until the car is done.

## What the Alto taught

- The review task and the cloud task are kept beside the pictures in the main folder, `temp/tools/out/later/four-cars/notes/` (not in git).
- Studio pictures are harsher than the game: judge colours in the album.
- After every bake look at: POLICE on boot and bonnet (`placesOf`), the front plate on Low (a point may touch it: `places.mjs`, then the test), the pillars from the seat on Medium and Low.
- Triangles given to one share are missing in another: check the whole car after a change of `SHARES`.
- Measured, not guessed: `temp/tools/cars/sweep.mjs` tries values for the lean and for the cracks of the exhaust. More `thump` or less `hard` takes the note out of a crack.
- Type checks and tests only in the cloud.

## Left on purpose

Red slivers in the lower lip of police cars and the grain on pale plastic (all cars share them); the bumper of the Alto's wreck shines a little.
