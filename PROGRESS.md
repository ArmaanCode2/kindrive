# Progress: Phase 7, graphics and weather

## Status
Resuming? Read this block first.
- Updated: 2026-12-22, Phase 7 is done and live
- Asked for: start and complete Phase 7, first 7A, then 7B; settings that run on a normal PC and a High that is smooth in multiplayer on a PC with a graphics card; after building, look at other three.js games and improve in rounds
- Plan: temp/kindrive-plan.md section P7 (steps, budgets, what must not break)
- Done 7A: picture pipeline (HDR, glow, anti-aliasing), weather and time of day in the run record (protocol 6), light and sky, rain, spray, wet road with a mirror, skid marks, smoke, brake lights, drops and wipers, settings, start-up check in the hardest weather
- Done 7B step 1: car models (tools/models/bakeCars.mjs, src/render/carBuild.ts, carModel.ts)
- Done 7B step 2 (cockpit), step 3 (hills, woods, posts, bridges, signs), round 1 (lightning bolts, soft shadows under cars, horizon), review (21 findings) and its recheck, all fixed, round 2 (bumpers and seams on the cars, third brake light, tall grass, tar seams, banks under the bridges, lights exactly on their lamps)
- Next: Phase 8 only when the owner asks. The owner pushes and test-drives
- Tools: temp/tools/p7perf.mjs (speed), p7shots.mjs (sheet of skies and views), p7car.mjs (player cars from all sides), p7warm.mjs (nothing compiled mid-drive), p7room.mjs (two browsers, same sky and cars), p7crowd.mjs (one browser and 7 bots), p7auto.mjs (a new visitor's start), p7wreck.mjs (a friend's crash up close). The picture tools run without a window; SHOW=1 shows them
- Measured on c74ceee in a storm at night, dense traffic, p90 of the GPU (chase / cockpit): AMD Low 2.0 / 4.4 ms (limit 5), AMD Mid 7.9 / 9.7 (limit 11), RTX High with 7 friends close by 5.4 / 6.9 (limit 11), CPU 4.0 / 4.8 (limit 5), all at their full frame rate
- Code: branch main, one commit per step; the owner pushes. On 2026-12-22 the owner had the history rewritten (a private folder name taken out of old notes): every commit has a new number. Build numbers of live versions are the old ones: live build 322990194c is commit 5408a675b5 now
- Last checks on c74ceee: suite 1991 tests, typecheck, p7warm, p7auto (Auto picks High on the RTX, Mid on the AMD chip), p7wreck; on 800fc5c: p7room, 7 bots with links (83 checks) and without (76)
- Answers from the owner: weather random or picked (leader in a room); models free ready-made (CC0), improved and optimised first; one deploy at the very end, when all checks pass
- Subagents running: none
- Rules that stay: never push; max 2 subagents; Brave only; nothing that costs money; no new packages for players without asking; public repo, so no private paths, names or addresses; check the PC's load before a bot run or a speed measurement (a covered window draws 1 fps)
- Live since 2026-12-22: Phase 7, build 322990194c, Cloudflare version 85e95d5a-08e9-4036-97c8-3f283332332e (before it Phase 6: build 9b99f61a0c, version 1f4a156a-79c9-46fc-8251-02dddfbaf195; `npx wrangler rollback` goes back). Checked on the live site in Brave: start as a new visitor, solo, two players in a storm at night
- Open: the owner's test drive (handbrake too harsh?), friends on other networks, Firefox, Safari, a real weak laptop
- Left for later: Phase 8

## Design decisions of the upgrade before Phase 8
| Topic | Decision |
|---|---|
| Road | Three lanes a side, narrower, with bends. Centreline and height are sums of smooth bumps made of plus, minus, times, divide and square roots only, so every browser gets the same road. Protocol 7: old and new versions cannot share a room |
| Traffic | Lane changes are part of the schedule: a pure function of seed and time, no messages |
| Countries | Meadow, forest, coast, red canyon, town: which one comes where is a pure function of the seed (world/regions.ts) |
| Plants | Three levels of detail by distance from the rail and the camera; far ones are a few triangles |
| Cars | Three CC BY models for the players' cars, baked by tools/models/bakeHeroes.mjs into points and triangles; vans, trucks, buses, off-roaders and pickups are shaped in code. Credits in the settings and the README |
| Dents | Carried in the red channel of a car's instance colour, shaped in the vertex shader: no extra data per car |
| Glass | One picture of the cracks for the windscreen seen from outside and inside. It cracks at a hard hit and has a hole where somebody went through |
| Driving | More power, steering that answers at once, a body that leans and dives (drawn only: the physics does not know) |
| Ragdoll | Tense in the air, loose at the first knock, limp on the ground, still in the end: then it sleeps, or an arm wedged under the body would tremble for ever |
| Out through the front | A car that goes forward throws people out ahead, wherever it was hit; the room's seed decides the rest, so all screens agree |
| Crash camera | Starts where the player's camera is, without a cut, follows the body at 3 to 3.5 m and goes round what stands in the way. No slow motion: a room has one clock |
| See-through cars | Pixels left out in a 4x4 pattern, not blended: no sorting, and inside parts stay hidden |
| Speed | A light blur at the edges of the picture only, off with "reduced motion" and with its own switch |

## Design decisions of Phase 7
| Topic | Decision |
|---|---|
| Weather | A pure function of traffic seed, choice and run time (world/conditions.ts): no messages while driving, everyone sees the same. The run record carries the choice and everyone's car (protocol 6) |
| Slippery road | Rain takes up to 26% of the grip; a wreck slides as on a dry road, so ghost wrecks still match |
| Light | One set of uniforms patched into three's Lambert material (render/worldShading.ts). Street lamps are a formula of the place on the road, not light objects; only the watched car has a real beam, the others get pools of light |
| Fog | Mixed in before the tone curve (tone.ts), or it would not match the sky |
| Reflections | A mirrored picture, small: Mid only lights and sky, High also cars, posts and trees; Low the sky by formula |
| Wipers | How long ago a blade passed follows from its place in the sweep, so nothing is stored per pixel |
| Level at the start | The benchmark measures a thunderstorm at night. A frame rate over 60 is a bonus: the resolution control defends 60 |
| Settings | Switches only take away from a quality level, they never add |
| Cars | rgsdev pack (CC0). Baked to points, triangles and one part number per triangle; fitted to the physics size at load. Varieties come from the car's number, so all screens and wrecks agree |
| Sports car | The coupe, not the roadster: friends sit in the back |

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
6a18325 (1), 94cd8c7 (2), 79c0866 (3), 8429a10 (4). Live build e905bfdf3a; the one before was ba65b312b8.
