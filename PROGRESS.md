# Progress: Phase 6, real driving physics and better ragdolls

## Status
Resuming? Read the armaan-think skill's references/phase.md first, then this block.
- Updated: 2026-12-22, Phase 6 done and deployed; not pushed (the owner pushes)
- Asked for: look at the Phase 6 plan, improve it, then build Phase 6 safely
- Plan: temp/kindrive-plan.md section P6 (7 steps, targets, what must not break)
- Done: step 1 (measuring tool `npx vitest run --config temp/tools/p6car.config.ts`, CAR=..., ASSISTS=0; numbers of the old car in the plan); steps 2-3 (tyre.ts, drivetrain.ts, cars.ts, playerCar.ts, handling.ts: three cars, four assists); step 4 (reload, pause, restart, wrecks, bots); step 5 (settings section Driving, car row in menu and lobby, Q/E and LB/RB, gear and revs in HUD and cockpit; `node temp/tools/p6check.mjs`); step 6 (ragdolls: body tension tense/loose/limp, joint motors that really work, closed joints in what is drawn; `P6=p6ragdoll npx vitest run --config temp/tools/p6car.config.ts`)
- Next: the owner's test drive (keyboard, real gamepad, three cars). Phase 7 only when the owner asks. Known and accepted: a parked car creeps under 3 cm a minute on 3 degrees (the steepest road in the game has 2.9, measured over 40 seeds x 200 km), 1 to 3 mm a second on 8 degrees; a handbrake turn at 60 km/h with full lock held for half a second spins the car into the barrier
- Code: branch main, one commit per step; the owner pushes
- Last checks (final game code, b7e2ace): suite 1885 tests ok, typecheck and production build ok. 7 bots on a quiet PC: LINKS=0 PASS (76 checks); LINKS=1 first FAIL (every check ok, but all bots stood still for 1.2 s and so saw every car jump), then PASS twice (83 checks each). The cause of that pause is not proven. Not the physics: the same seed replayed costs at most 1.2 ms a step, and as much as in Phase 5 with 0 to 6 people on the road (`P6=p6stall`). The bots now name the cause of a pause (tools/stall.ts). Brave, no console errors: menu, settings, gears, cockpit, lobby (`p6check.mjs`), gamepad (`p6pad.mjs`), reload in a run and the steering wheel for driver and passenger (`p6room.mjs`), 3-player crash (`p5crash.mjs`: the friend sees it after 27 ms, the room confirms after 1 s). Ragdolls: drawn joint gap 58 cm -> 0, limbs in the air 4.1 -> 1.9 rad/s, distance to rest unchanged. Old car -> new sedan: 0-100 5.1 -> 6.0 s, top 187 -> 216 km/h, 100-0 32.3 -> 34.5 m, one lane sideways at 130 km/h 0.82 -> 0.90 s, cost per step 7 -> 7 microseconds. Live since 2026-12-22: Phase 6, build 9b99f61a0c, Cloudflare version 1f4a156a-79c9-46fc-8251-02dddfbaf195 (before it Phase 5: build 1d449cc254, version 43d5c810-8a1b-445d-8a43-82596d1b4f8f). Checked on the live site in Brave: menu, cars, gears, settings, lobby, reload in a run, 3-player crash; no console errors
- Subagents running: none
- Rules that stay: never push; deploy only when the owner approves it (the approval for Phase 6 is used); max 2 subagents; Brave only; nothing that costs money; no new packages for players without asking; public repo, so no private paths, names or addresses; check the PC's load before a bot run
- Open from Phase 5: the test with friends on other networks (lights, `[links]` console lines), Firefox, Safari, the weak laptop
- Left for later: Phases 7-8

## Design decisions of Phase 6
| Topic | Decision |
|---|---|
| Physics engine | Stays Rapier. Its vehicle controller keeps the suspension rays; its own grip is switched off and the tyre forces are ours |
| No fallback mode | The old driving model is not kept beside the new one. A bad release is undone with `npx wrangler rollback` |
| Protocol | Unchanged (version 5): the choice of car is local |
| Wheel speed | Solved for at the end of the step (tyre.ts), not from the old speed: stiff tyres at 60 steps a second would ring. ABS and traction control are limits inside that solution |
| Steering help | The front wheels turn at most the tyres' best slip angle away from where the front of the car goes; so a slide is countersteered. In the car, so the gamepad and the bots have it too |
| Keyboard | Full lock at speed after 0.26 s, not 0.4: with softer tyres the car answered too late |
| Wheels, gear, revs | State of their own: PlayerCar.syncWheels() after every velocity set from outside |
| Steer in the car state | Angle of the front wheels, square root of its share of 35 degrees (steerToWire): a wide countersteer arrives, and at speed the steps stay fine. Same byte, protocol 5 |
| Reload in a run | The session keeps { runId, car } in sessionStorage: the car of this run comes back, a new choice waits for the next |
| Holding still | The tyre stops the contact with the mass a force really has to move there (giveX, giveY); with the car's whole mass a car on two wheels shook |
| Ragdoll motors | Through the raw joint set (joints.ts setAngularMotor): Rapier 0.21 gives ball joints without motor methods, so the damping of Phase 4 never worked on them |
| Ragdoll joints | Closed only in the drawn poses (closeJoints); the simulation still opens one for a frame at speed |

## Design decisions of Phase 5 (made before step 1)
| Topic | Decision |
|---|---|
| Where | One wrapper in src/net that is itself a RoomConnection (room socket plus links); the session and the bots get it through createConnection. Without RTCPeerConnection it passes everything through |
| Who is who | Each page has a random link id (u32), sent in the hello and shown in the player list. A signal names the target's slot and link id; the room drops it when they no longer match. New link id in a slot: new link. Same id after a room reconnect: the link stays |
| Who offers | The lower slot, always. Channels are `negotiated` with fixed ids. A failed or slow attempt (about 20 s) is replaced by a fresh connection, with growing pauses |
| Direct frames | Small header (type, run id, sequence) before the 38-byte frame. Slot from the link, never from the frame. Other run id: dropped. Sender not driving or paused in the room list, or already crashed: dropped |
| One arrival filter | Per slot, ahead of the session, for direct and relayed frames together: newer tick wins; same tick only if later run time or PAUSED appears; reset on a new link id or run. So trackers and the playback delay never see late copies (traps 2 and 3) |
| Trap 5 (differs from the handoff) | The room keeps copying every frame to everyone and receivers drop duplicates: messages the room sends are free (temp/research-hosting.md line 115), and copies are already on the way when a link dies. The receiver tells the driver "I hear you directly" in its link heartbeat; the driver sends 5 a second to the room only while every other connected player says so, else 20 |
| To the room at once | Any PAUSED or GHOST change; the newest frame right before crash and leaveCar. PAUSED also goes over the events channel |
| Riders | The latest car still sets the viewing delay for the whole world: if the watched car led, relayed cars would run past their newest position and freeze |
| Clocks | Measured over the link and logged. A correction only if the data shows it is needed, and then inside the session clock so traffic moves with it |
| Direct crash | Provisional. Receiver computes seed and occupants itself. Room copy equal: nothing. Different: cancel and play the room's. Never confirmed: cancel after a timeout |

## Before this
Phases 1-4 were reviewed (26 findings, temp/review-phases-1-4.md) and fixed on 2026-12-22, one commit per phase:
587e959 (1), b30af26 (2), 4af4280 (3), e905bfd (4). Live build e905bfdf3a; the one before was ba65b312b8.
