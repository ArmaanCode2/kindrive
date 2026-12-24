# Handoff: two new cars (Scorpio, M8) and the next modes (Co-pilot, chase extras, party night)

Written 2026-12-24 for a new session that knows nothing about this work. Line numbers are from commit `1ef1cd2`; search for the
name if they have moved. `CLAUDE.md` has the owner's rules and comes before everything here.

## Where we are
KinDrive is a free driving game in the browser: up to 8 friends in a room, one endless road, the same traffic for everybody.

| | |
|---|---|
| Live | https://kindrive.kindrive.workers.dev, build `d87f462f52`, since 2026-12-24 |
| Code | branch `main`, no other branches. It is ahead of GitHub until the owner pushes: only they push |
| Modes that are live | Cruise, Race, Last one out, Police chase |
| New and live since 2026-12-24 | cars Swift, Fortuner, BRZ, Porsche; characters Jett, Neon, Iso, Sage, Gekko; new engine sound |
| Tests of the live code | 2685 pass, types and build clean; bots 131 of 131 (before the sound was added, which they do not use) |
| Built of the new plan | nothing yet |

## The job
1. The owner wants to **add things to the plan first**. Take their additions, put them into `temp/plan-modes-later.md`, and show them the plan.
2. **Build nothing until they say so.** "Start phase 1", "start the cars" (phases 1 and 2), "start Co-pilot" (phases 1 and 3). Cars and modes do not need each other: the order is theirs.
3. Then one phase after the other, as far as they asked. Each deploy needs a new yes: all earlier ones are used up.

| Phase | What | Whose idea |
|---|---|---|
| 1 | Who comes back after a lost connection cannot be hit until the road behind is clear | ours, not confirmed on its own |
| 2 | Two new cars: Scorpio (heavy car), M8 (sports car). They must go in without harm to what is live | the owner's |
| 3 | Co-pilot: a driver who can hardly see, a guide beside them. A trial comes first | the owner's |
| 4 | Chase extras: boost, spike strip, helicopter | ours |
| 5 | Party night: all modes in turn, awards | ours |

## Read next, in this order
1. `CLAUDE.md`: the rules. Your notes from earlier sessions (memory) hold what is private.
2. `temp/plan-modes-later.md`: the plan, short. This is the one to change.
3. `temp/plan-modes.md`, phases 3 to 5: every rule in full. Its phase numbers are older: 4 there is phase 3 in the plan.
4. `temp/design-modes.md`: how the modes are built, with a part about Co-pilot.
5. `PROGRESS.md`, the top 25 lines: what is done and what was found. For the cars all of `temp/design-cars.md`; its section 8 is about these two.

## Phase 1: what we know
- The car comes back at 0 m/s, often in the fast lane, where traffic drives 33 m/s and never brakes. It is a ghost for 3 s, then solid if no car is within 1.5 m, however fast one is coming.
- Replayed 460 times: hit from behind in 5 % of the runs after an 8 s loss of the connection, in 2 % after a hidden tab.
- Place: `updateGhost()` in `src/game/simulation.ts` (line 678), `RESUME_GHOST_STEPS` (68), braked to a stop in `setPaused()` (260). The same ghost protects a car after a crash (`comeBack()`, 513: that one returns rolling, not standing) and a runner who turns into police (`retune()`, 501), so look at the chase after a change.
- Idea: stay a ghost while a car behind would reach us within 2 to 3 s, with an upper limit in time. Tests are in `tests/simulationGhost.test.ts`.
- It also ends a rare failure of the bots ("no driver crashed by accident", bot1).

## Phase 2: the two cars, step by step
The owner put both models into `car_models/` (kept out of git, never commit it). They are undamaged and lie unpacked in `raw/scorpio` and `raw/m8`; I looked at both from
outside and inside: complete, with a full inside. Facts, licences, what to take off and every place in the code: `temp/design-cars.md`, section 8.

| Step | What | Done when |
|---|---|---|
| 1 | The simple versions of the cars load after the menu, tried with the four cars there are. Without it the first visit grows to about 3060 kB: the build stops at 2900, the owner's limit is 3 MB | full tests and bots pass, the first visit is smaller than today (2761 kB), a failed download and joining late work |
| 2 | One car, on a branch of its own. The M8 first: a small file, steering wheel on the left, and close to the BRZ, whose recipe (`tools/models/cars/brz.mjs`) is by the same author | it looks like its model from eight sides and from the seat, on High, Medium and Low; as a police car, as a wreck, with four people, at night |
| 3 | Into `main` as one commit, after a full cloud run and a review by Claude | nothing open |
| 4 | The Scorpio the same way. Its inside has to be mirrored, and it has three times the triangles of the others | as 2 and 3 |
| 5 | Frame rate against the live version, in turns (`temp/tools/cars/crowd.mjs`) | High at most 10 % fewer pictures a second, Medium and Low as before |

- **Same category, same driving, always:** `specOf()` gives one object for a whole category. Give no car numbers of its own. `tests/vehicle/categories.test.ts` holds it.
- **What was hard last time:** badges that leave holes, the sign of the steering wheel's tilt, heads through a low roof, police words under the paint, a model that comes late and stops the picture. Section 7 of `temp/design-cars.md` has the answers.
- A guide for a helper who makes one car lies in `temp/car-helpers.md`. It is kept out of git because it names a folder of this computer: leave it there.
- If a car turns out badly it can be left out: take its id out of the lists. A browser that has it stored then gets the BRZ (`carNamed` in `src/game/settings.ts`); test that once.

## Phase 3: where Co-pilot starts in the code

| Part | Where | What is there already |
|---|---|---|
| List of modes, lengths | `src/game/race.ts` (`MODES`, `LENGTHS`, `modeOf`) | gates at 3 km exist (`GATE_KMS`) |
| Mode card, players needed | `src/ui/modePicker.ts` (`MODE_CARDS`, `MODE_NEEDS`) | |
| What changes during a run | `Play` in `src/net/protocol.ts` (213) | the room decides, pages only report |
| Rules of the room | `server/room.ts` | the chase is the example to follow |
| A car that comes back after a crash | `src/game/lives.ts`, `back` of a player | built for the chase, meant for the hearts too (`Simulation.comeBack`) |
| Seats, choosing a seat | `src/ui/rolePicker.ts`, role `passenger` with `seat` | driver, front seat, two back seats, in every car |
| Views | `src/render/cameras.ts` (`CAMERA_ORDER`, `WATCH_ORDER`, `next()`) | the driver's lock and the guide's freedom belong here |
| The finished picture | `src/render/picture.ts` | the cloth goes over it, so that it covers mirrors too |
| Display during the drive | `src/ui/modeHud.ts`, `src/game/modeView.ts` | |
| Test players | `tools/chasebots.ts`, `tools/lastbots.ts`, `tools/modes.bots.ts` | a model for co-pilot bots |

- The trial decides whether the mode is worth it: a bot that gets its orders 0.5 to 1.5 s late, at several speeds and amounts of traffic. If nothing works, stop and tell the owner.
- The protocol is 14. When a message changes, or a new car name can be in one, raise it; players then have to reload once.
- Size: `main` is 277 of 285 kB, the first visit 2.76 of 2.9 MB (`tools/sizeLimits.ts`). Raise a limit only on purpose, and say so.

## How we work here
- **Tests, types, bots, builds: in the cloud**, as `CLAUDE.md` says. Start each session with `scripts/cloudSession.ps1` in a window of its own; its link is saved after some seconds. In the cloud use `node_modules/.bin/vitest run`, not `npx vitest`. If the bots stop at once, the room server is missing: `npm run server:dev`.
- **On this computer** only pictures and frame rate, through `scripts/lib/capped.mjs`. Say why first.
- **Reviews by Claude only**, in the cloud after each phase. They found 16 faults in the cars and 6 in the sound, so they are worth it. Check each finding in the code before you repair it.
- **Look at pictures yourself.** Useful: `temp/tools/chase.mjs`, `race.mjs` (two players), `p7car.mjs` (cars), `cars/seat.mjs` (from the seat), `cars/crowd.mjs` (frame rate), `sounddrive.mjs` (sound), `live.mjs` (the live site after a deploy). Their first lines say how.
- **Helpers** work in a copy of their own (`git worktree`). Bring their work to `main` as ONE commit, so that no private path from a small commit becomes public. A copy holds links to `node_modules`: remove the link before the copy.
- Tell the owner what is happening when something takes long. Simple words, short, tables, no emoji.

## Open, and only the owner can judge
- How the new engine sound and the bangs are to the ear. To change them: `BANGS` in `src/sound/engine.ts`, `CRACKLE` in `src/sound/soundSystem.ts`.
- A round with real friends on different networks; Firefox and Safari were never tried.
- How bumping and the two new modes feel.

## Told already, no need to repeat
- Riot's rules forbid its characters in other games. `CHARACTERS_ON` turns them off.
- The Swift, BRZ and M8 models may never be used to earn money (CC BY-NC-SA 4.0), which is stricter than the rule in `CLAUDE.md`: the owner chose them all the same.
- The names of the parts in the files of the BRZ, Porsche, Scorpio and M8 look as if they came out of other games. Nobody can prove it.
