# Checkpoint: four new cars (2026-12-26, night)

The owner's go for all four stands (2026-12-25): Alto, Wrangler, Nano, Ferrari, one after the other, no waiting in between, work in parallel where it can be. Ask before a finished build on the PC, and ask again before going live. Never push. Nothing of this is live; protocol 22.

## Where each car stands

| Car | Branch | State |
|---|---|---|
| Alto | `car-alto`, in `main` | done: two reviews and a second look by both (Claude, Gemini), repaired; 3494 tests, types, build pass in the cloud (7b9cf4a) |
| Wrangler | `car-wrangler` | see `temp/handoff-wrangler.md` on its branch; not reviewed, not tested in the cloud as a whole |
| Nano | `car-nano` | see `temp/handoff-nano.md` on its branch; the same |
| Ferrari | `car-ferrari` | see `temp/handoff-ferrari.md` on its branch; the same |

Each branch has its working copy under `.claude/worktrees/` (the copy for `car-nano` is `car-nano-build`; the folder `car-nano` holds `car-alto`; `review` is for the reviewers, it holds only copies). In them `node_modules` and `car_models` are links: take the links away before a copy is removed.

## Go on like this

1. `git worktree list`, `git status` in each copy, read the three handoffs.
2. Finish each car (its handoff says what is missing). One heavy run at a time each, all share the processor limit: 60 % since 2026-12-25, set by the owner (`CLAUDE.md` still says 40 %, the owner has been asked whether to change it).
3. Per car, in the order Wrangler, Nano, Ferrari: look at its album, merge `main` into its branch, cloud run (types, tests in two shards, build), two reviews at the same time, check what they say in the game's own pictures, repair, second look by both, cloud run, merge into `main`, a line in `PROGRESS.md`, a short message with pictures to the owner.
4. Merging: the lists hold all cars at the end in this order: swift, fortuner, brz, porsche, m8, scorpio, alto, wrangler, nano, ferrari. Watch `CAR_IDS`, `SHAPES`, `PLACES`, `LEAN`, `VOICES`, `BANGS`, `THIRD`, `SHINE`, `ARCH`, `FILES`, the comment of protocol 22, README, credits, `SOURCE.md`.
5. When all four are in: section 9 of `temp/handoff-four-cars.md` (whole suite, all bots, `shaders.mjs` on every level, cost of eight cars, menu and lobby with five sports cars), then ask for one finished build.

## What the Alto taught

- The review task and the cloud task are kept beside the pictures in the main folder, `temp/tools/out/later/four-cars/notes/` (not in git).
- Studio pictures are harsher than the game: judge colours in the album.
- After every bake look at: POLICE on boot and bonnet (`placesOf`), the front plate on Low (a point may touch it: `places.mjs`, then the test), the pillars from the seat on Medium and Low.
- Triangles given to one share are missing in another: check the whole car after a change of `SHARES`.
- Measured, not guessed: `temp/tools/cars/sweep.mjs` tries values for the lean and for the cracks of the exhaust. More `thump` or less `hard` takes the note out of a crack.
- Type checks and tests only in the cloud.

## Left on purpose

Red slivers in the lower lip of police cars and the grain on pale plastic (all cars share them); the bumper of the Alto's wreck shines a little.
