# Review of Phases 1-4 (2026-12-22, commit 630b487)

Review only: no game code was changed. Two independent reviewers (Phase 1; Phases 2-3 server and netcode) plus my own
Phase 4 review and Brave checks. "Mine" = I reproduced it myself; "reviewer" = reproduced by a reviewer's test, not
rechecked by me; "read" = confirmed by reading the code only.

## Phase 1: solo driving
| # | Severity | Problem | Where | Confirmed | Smallest fix |
|---|---|---|---|---|---|
| 1.1 | High | Start solo and touch nothing: traffic rear-ends and ejects you (13.9 s in Brave; 12 of 12 simulated starts, 12-26 s). Start lane is clear for 10 s only and traffic never brakes | src/traffic/conveyor.ts:57 | mine | Hold the car as a ghost in the menu and until the first throttle |
| 1.2 | Medium | One black frame at every automatic resolution change (4 in the first 11 s on Mid) | src/game/game.ts:839 (resize after render) | mine, screen capture | Set a flag, resize just before the next render |
| 1.3 | Medium | 70-85 Hz screens drop to Low when the browser has no GPU timer (p90 frame 26.7 ms at 75 Hz reads as missed frames) | src/render/governor.ts:109, src/core/framePacer.ts | pacing mine, tier drop reviewer | Judge by average frame rate; no pacing below ~90 Hz |
| 1.4 | Medium | GPU timer stops for good once 5 queries are pending, so quality stops adapting correctly | src/render/gpuTimer.ts:22-35 | read; reviewer with a fake GL | Poll at the start of begin() |
| 1.5 | Medium | S does nothing while rolling backwards above 32 km/h (-72 -> -71 km/h in 1.5 s; W gives -40) | src/vehicle/playerCar.ts:157 | mine | Brake when forward < -maxReverseSpeed |
| 1.6 | Medium | Facing backwards, traffic pops in ~80 m away and the road ends 200-300 m away | src/game/game.ts:91, src/world/chunks.ts:87 | read (reviewer) | Swap ahead/behind ranges when looking back |
| 1.7 | Improvement | Solo has no pause and no way to the menu (Esc does nothing; the car keeps going with settings open) | src/game/app.ts:89 | mine | Pause in solo on Esc and settings; add "Main menu" |
| 1.8 | Low | Mid can be blurrier than Low on laptops with 150% display scaling (612-720 rows vs 720) | src/render/quality.ts:39 | reviewer | Mid maxPixelRatio 1.5, recheck Iris Xe |
| 1.9 | Low | A traffic car about to be hit is drawn up to 6 degrees / 0.4 m off its real position | src/traffic/trafficPhysics.ts:153 | reviewer | Set rotation from the schedule each step |
| 1.10 | Low | Gamepad look speed depends on frame rate | src/input/input.ts:203 | reviewer | Multiply by frame time |
| 1.11 | Low | Start-up benchmark ignores machines at 10 fps or less, which then start on Mid or High | src/game/benchmark.ts:14 | reviewer | Accept few samples if the time ran out |
| 1.12 | Improvement | Auto quality never steps back up after one slow spell | src/game/game.ts:842 | read | Allow a step up after a long quiet period |

## Phase 2: friends online
| # | Severity | Problem | Where | Confirmed | Smallest fix |
|---|---|---|---|---|---|
| 2.1 | High | "Away" rule: a friend who tabs away in the lobby (or while riding) blocks the room forever; a driver hidden over 15 s who comes back and votes is still marked away 60 s later and misses the next run; same for someone out who watches | src/game/multiplayer.ts:761, server/room.ts:827, 1874 | server side mine, full session reviewer | Send pause on every visibility change in any phase; send pause:false on input while away; a visible player who voted is not away |
| 2.2 | Medium | Tapping G, R or Ready 5 times a second gets you thrown out after ~4 s (4005) | server/room.ts:63, src/game/multiplayer.ts:425 | mine | Limit these toggles to ~2 a second in the client |
| 2.3 | Medium | After a deploy, a reloading friend can't rejoin while anyone is on the old page (still refused after 10 min); if all reload, refused for ~60 s | server/room.ts:1562 | mine (the 60 s: reviewer) | Take the new build when nobody else is connected; clearer message |
| 2.4 | Low | After laptop sleep the run clock can be wrong for up to ~70 s | src/net/clock.ts:59 | reviewer (browser behaviour not checked) | Clear old samples when a new one contradicts them |
| 2.5 | Improvement | A visible but idle friend can block the lobby; the planned "leader can remove a player" was never built | plan 5.5 | read | Add remove player |

## Phase 3: passengers and spectators
| # | Severity | Problem | Where | Confirmed | Smallest fix |
|---|---|---|---|---|---|
| 3.1 | High | On slow links riders and spectators see cars in guessed positions: ~17 s of a 60 s run at 500 ms delay, nearly all of it at 1.2 s (India today), guessing up to 39 m ahead | src/net/playbackClock.ts:36,48, src/game/multiplayer.ts:848 | clock mine, session reviewer | Ignore countdown samples (run time 0); raise the delay cap to ~3 s and the ignore limit to ~5 s |
| 3.2 | Medium | The one bot run with riders up to 18 m off: likely a ~0.75 s stall early in the run, made worse by 3.1. Not proven; 1 of 7 runs, not reproduced on a cold server | same | model (reviewer) | Hold playback when the watched car's data runs out |

## Phase 4: crashes
| # | Severity | Problem | Where | Confirmed | Smallest fix |
|---|---|---|---|---|---|
| 4.1 | Medium | Holding Space when the results appear presses "Ready" on release; in a one-player room the next run starts at once | src/ui/resultsPanel.ts:82 | mine, Brave | Ignore keys held since before the panel opened (or no focus) |
| 4.2 | Medium | Holding Space when the crash menu opens closes it | src/ui/rolePanel.ts:100 | mine, Brave | Same |
| 4.3 | Medium | After a rear-end crash others see your car stop and roll back at 11 km/h; it really continues at ~109 km/h. Barrier crashes: shown 27, really 81 km/h. The wreck is shown a median 25 m (max 95 m) from the real one | src/render/ghostWreck.ts crashWreckStart | mine | Send the speed after the impact with the crash and coast from it |
| 4.4 | Medium | A mid-run joiner or reloader is never told which traffic cars were hit (or whose car crashed): wrecks drive on for them | server/room.ts:640, 779 | mine | Send this run's claims and crashes after the welcome |
| 4.5 | Low | A room restart within 20 s of a crash or "Leave car" can undo it, and the run may not end | server/room.ts:1308, 1391 | reviewer | Save at once when a driver goes out |
| 4.6 | Low | On other screens a wreck can slide through a barrier (2 of 58 crashes, worst 5.5 m) | src/render/ghostWreck.ts | mine | Clamp the slide to the road edges |
| 4.7 | Tests | The 8-ragdoll timing test failed in 1 of 2 full runs (message not kept; its 30 ms check is the only timing-dependent one). Alone it reads 4.3 ms | tests/simulationRagdolls.test.ts:340 | mine | Move wall-clock checks out of the normal suite |

Docs: README line 22 still says crashes arrive in phase 4.

## Checked and fine
- 800 reckless runs (132 simulated minutes): no car fell through the road, was launched, got past a barrier or stuck on its roof.
- Driving at 100 and 1000 km from the start, 300 restarts, chunk seams; spacing of traffic; keys and window switching.
- Seats, reconnects, hibernation, message checks, nicknames, storage writes in normal play.
- Settings dialog, menus at 375 px, 640x360 and 1280x720, all cameras on Low and High, no console errors.
- `npm audit`: 0 vulnerabilities. Typecheck clean; 1433 of 1433 tests in the last full run (the first run failed 4.7).
- Cold-server 7-bot run: all checks passed.

Not tested: Firefox, Safari, the UHD 620 laptop, friends on other networks, hours of continuous play.
