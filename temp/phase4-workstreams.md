# Phase 4 workstreams: crashes, ejection, ragdolls, run rules

Plan: `temp/kindrive-plan.md` section 7 "P4" (scope and exit check) and section 5.5 (detector, calibration,
eject event, ragdolls, windshield, wreck, crash menu, run states). Netcode: `temp/research-netcode.md` "Hard
case 4: crash ejection sync" and "claim on contact". Physics: `temp/research-physics.md` (ragdoll joints:
spherical limits only through the raw API, revolute limits, cost measurements).

Contract (committed in 0030a4d; read it first, do not edit; report problems instead):
- `src/net/protocol.ts`: `crash` and `claim` client messages; `crash` and `claim` events; `RoomSnapshot.results`
  (`RunResult`, `RunOutcome`); `BodyState`, `CrashReport`, `isBodyState`, `isCrashReport`, `pickBodyState`,
  `pickCrashReport`; `RUN_START_Z`, `MAX_CLAIMS_PER_RUN`, `CRASH_DETECT_GRACE_MS`, `CRASH_MENU_DELAY_MS`,
  `RESULTS_DELAY_MS`; PROTOCOL_VERSION 3.
- `src/net/validate.ts`: the client parses the new events and results strictly.
- `src/game/body.ts`: the 11 body parts (`AVATAR_PARTS`, order is the contract: ragdoll part i = avatar part i)
  and `SEAT_HIP_POINTS`. No three.js: physics and render both build from it.
- `src/game/eject.ts`: `ejectSeed(runSeed, car, runMs)` (the room uses exactly this) and
  `ejectLaunch(seed, seat, crash, out)` (deterministic launch per occupant). The crashing client computes the
  seed itself and spawns at once; the room's event carries the same seed for everyone else.

## Rules for every workstream (same as P3)
- First run `git merge main` in your worktree: worktrees can start from an older commit. Work only in the
  files you own. Test first. No per-frame allocation in step/render/codec code. No `innerHTML` with player text.
  Keep `npm run typecheck` and `npx vitest run` green. Commit small slices on your branch, each message ending
  with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never push, deploy, log in, or install anything without listing it (dev-only tools are allowed after a
  licence check: say which). If `node_modules` is missing: `cmd /c mklink /J node_modules E:\antigravity\kindrive\node_modules`
  and never delete that junction's contents. Never touch ports 8787 or 5173; use your own port. Browser checks
  use Brave through `temp/tools/browse.mjs` or a Playwright script like `temp/tools/p3check.mjs`; never
  download a browser. CC0 assets only, if any (check the licence file).
- Report (under 450 words): files, how it works, test counts, checks with real output, contract problems,
  anything left undone, branch and last commit hash.

## A. Server: crash, claims, results (owns `server/**`, `tests/server/**`; own port 8790)
- `crash`: from a driver whose status is driving or paused, at or after run time 0, `runMs` between 0 and
  (now - t0 + 2000); `state` must pass `isCrashReport`. Once per run per driver (later ones ignored). The driver
  goes out with outcome crashed (record the out time); passengers become spectators (the existing out rule);
  broadcast `{t:'event', kind:'crash', car, at, runMs, state: pickCrashReport(state), seed: ejectSeed(run.seed,
  car, runMs), occupants, seats}` with occupants = the driver then the car's passengers in seat order.
- `claim`: from a driver driving or paused; `id` an integer 0..MAX_TRAFFIC_ID; `state` passes `isBodyState`.
  The first claim per id per run wins (at most MAX_CLAIMS_PER_RUN per run, later ones ignored); broadcast the
  `claim` event. Per-socket limit 5 claims/s (drop extra; close only on gross abuse). Never persisted.
- Results: when a run ends (no driver driving or paused), build `RunResult` for every player who drove in that
  run: distance = max(0, last relayed car frame's world z - (RUN_START_Z + spawnSlot(id).zOffset)) (decode z from
  the stored 38-byte frame), timeMs = out time - t0, outcome crashed / left (leaveCar) / lost (grace or
  disconnect). Put them in the snapshot's `results`; clear them when the next run starts; persist them with
  the run-end save (no new per-frame writes). Keep every P3 write bound.

## B. Physics: crash detector, ragdolls, wreck (owns `src/game/simulation.ts`, `src/game/snapshot.ts`, `src/physics/**`, `src/traffic/**`, `src/vehicle/**`, `tests/simulation*.test.ts`, `tests/physics/**`, `tests/traffic*.test.ts`)
Add to Simulation and the snapshot (C and E code against exactly these names):
- Detector (plan 5.5): on chassis contact-force events whose contact is mostly horizontal (|dir.y| < 0.7),
  Δv = change of horizontal velocity over the last 100 ms. Δv >= 9 m/s: hard crash; 4-9: hard hit. Rolling over at
  speed is also a hard crash. Off while run time < CRASH_DETECT_GRACE_MS, while paused, ghost or frozen, and after
  a crash. `snapshot.crash: (CrashReport & { runMs: number }) | null` is set on the step a hard crash happens
  (state = the car just before the impact, d = unit direction from the car toward what it hit) and stays set until
  restart. `snapshot.hardHit: number` = Δv of a hard hit on that step, else 0. After a crash the car is a wreck:
  controls ignored, brakes locked, still dynamic.
- Ragdolls: a pool created up front (no allocation at crash time), one rigid body per `AVATAR_PARTS` entry,
  revolute knees and elbows, spherical hips, shoulders, neck and waist with raw-API limits (wrap them in one
  tested helper), light damping. `sim.ejectOccupants(crash: CrashReport, seed: number, seats: number[]): number[]`
  spawns one ragdoll per seat at the seat pose in the car (car pose = crash state), every part launched with
  `ejectLaunch(seed, seat, crash)` (linear + angular), ignoring that car's chassis for EJECT_IGNORE_CAR_MS; returns
  ragdoll ids (fewer if the area has no road collision: see below). `sim.releaseRagdoll(id)`,
  `sim.setRagdollCap(n)` (Low 4, others 8), `sim.setFollowedRagdoll(id | -1)` (never recycled). Over the cap, the
  oldest unfollowed ragdoll is recycled. `snapshot.ragdolls` / `snapshot.ragdollCount`: per active ragdoll
  `{ id, seat, parts: Pose[] }` with poses in physics coordinates like the car's (prev and curr for
  interpolation if you keep both; say which).
- Remote crashes and viewers: `ejectOccupants` works wherever road collision exists. Viewers (riders and
  spectators run no car physics) need `sim.hostRagdolls(worldZ)` (move the origin and stream road collision
  around that point with the own car disabled) and `sim.stepRagdolls()` (step physics for ragdolls only).
- Claims: `snapshot.newHits` / `snapshot.newHitCount`: traffic cars this client's car hit on that step, each
  `{ id, state: BodyState }` (world coordinates) for C to claim; `sim.applyClaim(id)`: remove a car someone else
  claimed from this client's schedule (release its body if it has one).
- Exit tests (automated, plan P4): 29 km/h into a wall: no ejection; 54 km/h into a wall: ejection; a 15 degree
  scrape at 108 km/h: no ejection; a 15 cm curb: nothing (build the wall and curb as static colliders in the test);
  8 active ragdolls: physics p99 measured and reported (target <= 8 ms on the floor laptop; report this PC's
  numbers), and the Low cap of 4 engages.

## C. Game: crash flow, crash menu, results, claims (owns `src/game/**` except the files B, E or the contract own, `src/main.ts`, `src/ui/**` except `src/ui/settings/**`, `src/style.css`, `index.html`, `tests/game/**` except B's, `tests/ui/**`; own dev port 5181)
- Own crash (solo and multiplayer): on `snapshot.crash`, spawn ragdolls (`ejectOccupants` with
  `ejectSeed(run seed, you, runMs)` and the occupied seats; solo: seat 0, the run's traffic seed); multiplayer
  drivers send `crash`. The camera goes to your own ragdoll (E's ragdoll camera); after CRASH_MENU_DELAY_MS the
  run menu opens with Ride with (free seats) and Spectate.
- Remote crash event: snap that car to the crash pose (100 ms blend) and show it as a ghost wreck coasting from
  the crash state (E's model); spawn its occupants' ragdolls when your timeline reaches `runMs` (drivers: now;
  riders and spectators: the playback time; viewers host ragdolls with `hostRagdolls`). Riders of the crashed car
  get the ragdoll camera on their own ragdoll, then the menu.
- Claims: send `claim` for every `snapshot.newHits` entry (multiplayer drivers); on a `claim` event by someone
  else, `sim.applyClaim(id)` and show the car as a ghost wreck coasting from `state` on your timeline.
- Results: when the room ends a run with `results`, show a results panel after RESULTS_DELAY_MS (distance, time,
  outcome, sorted by distance, your row highlighted) with "Ready for the next run". Solo: after your crash and
  RESULTS_DELAY_MS, your own result and "Press R to restart". The crashed player never drives again that run.
- Hard-hit and crash feedback: E's camera shake and cracked or shattered windshield on `hardHit` / crash; a short
  synthesized impact sound (WebAudio noise burst, volume from settings master x effects).
- Wire E's render pieces into game.ts (E exports them; you own game.ts).

## D. Bots and crash scenario (owns `tools/**`, `tests/tools/**`; own server port 8791)
- Bots can crash on purpose (steer into the median barrier or rear-end traffic at speed) and report: every bot
  gets the crash event; every bot computes identical launches for every occupant (`ejectLaunch` with the event's
  seed); the crashed car's riders become spectators; a crashed bot rides with a driver that has a free seat; two
  crashed bots ask for the last free seat at the same time and exactly one gets it; a crashed bot can't drive
  again that run; the last crash gives every bot the same `results`; a claim reaches every bot and non-owners
  drop that id from their schedule. Keep every P2/P3 check passing.

## E. Render: ragdolls, glass, shake, ragdoll camera, ghost wrecks (owns new `src/render/ragdollView.ts`, `src/render/glass.ts`, `src/render/ghostWreck.ts`, `src/render/cameras.ts`, `src/render/cockpit.ts`, `src/render/carModel.ts`, `src/render/avatar.ts`, `tests/render/**`; own dev port 5182)
- Ragdoll view: instanced boxes per part from `AVATAR_PARTS` (shirt/trouser/skin colours like the avatars),
  driven by `snapshot.ragdolls`; Low tier cap respected; no per-frame allocation.
- Windshield: a cracked texture on hard hits and a shattered state with a burst of glass particles on a crash
  (cockpit and exterior), cheap on Low.
- Camera shake API (amplitude from Δv, decays in ~0.4 s) and a ragdoll camera mode (follows a ragdoll's pelvis
  from behind and above, smoothed), added to the camera rig.
- Ghost wreck: a pure, tested coasting model `ghostWreckPose(state: BodyState, tSeconds, roadY(z)?, out)`
  (velocity and spin decaying to rest, stays on or above the road) plus a faded car or traffic-car view for it.
- Export small functions/classes that C wires into game.ts; describe the exact calls in your report.
