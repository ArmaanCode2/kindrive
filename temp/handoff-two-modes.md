# Handoff: build Pass the Bomb and Two Drivers

Written on 2026-12-29 for a new session. Nothing of the two modes is built yet. The owner wants both, built as well as they can be, and has given the go for building them. **The go does not cover a deploy or a push.**

Read in this order: `CLAUDE.md` (rules of the owner), this file, `temp/plan-bomb-and-shared-car.md` (the reviewer's numbers), `temp/design-modes.md` (how the five modes of today are built, and why), README from "Race mode" to "Bumping". Then the code in the map below.

## 1. What this is
KinDrive is a free driving game in the browser for 1 to 8 friends, usually 2 to 4, who talk on Discord. TypeScript, three.js, Rapier, one Cloudflare Durable Object per room on the free plan.

- Every car is simulated on the page of its own driver, 60 steps a second. Pages send places to each other over direct links (WebRTC), 20 a second.
- The room decides the rules: who is caught, cut, out, who has won. Pages only report and show.
- Riders and watchers see the world 0.1 to 0.2 s in the past, on a bad line more. So every change of the rules carries its **run time**, and a page shows it when its own picture gets there.
- The road goes one way, three lanes, no turning round. The traffic is a fixed timetable made from a seed: nothing may move it.

Live: build adc14e05ad, protocol 22. `main` was pushed by the owner on 2026-12-27.

## 2. The rules, decided by the owner
Do not change these. If a trial says that one of them does not work, show the owner the numbers and ask.

### Pass the Bomb (2 to 8 players)
| | |
|---|---|
| Start | Everybody drives off as in Cruise. After 5 s a random player gets the bomb |
| Cars | The bomb car has the police's limits (`POLICE`, 275 km/h), all others the runners' (`RUNNER`, 239 km/h) |
| Pass | **Only a real hit** by the bomb car on another car. Not "staying close" |
| Bomb | Small, on the roof, never in the way of the view. At a pass everybody sees it fly over to the other roof: no jump, no sudden appearing |
| Hitting back | Not for 3 s |
| Timer | Starts anew with each pass, 3 s shorter each time: 30, 27, 24 ... never under 10. A new bomb starts at 30, with five or more players at 20 |
| Sign | A small dialog at the top with the timer |
| Bomb car crashes | It comes back with the bomb, the timer runs on |
| **R** | If nobody is within 200 m ahead of the bomb car, R puts it 30 m behind the nearest player (60 m until 2026-12-29: the owner's decision after the trial) |
| **Dodging** | Whoever crashes or hides the page with the bomb car up to 30 m behind them gets the bomb, an honest crash included (the owner's decision of 2026-12-29 after the trial) |
| Zero | The bomb explodes, that player is out of the round |
| Next bomb | 5 s later, if more than one is left, a random one of them gets it |
| End | Only when one player is left: they win |
| Out | Watch, or ride along in a friend's car, as in the other modes. Being in the bomb car is allowed |

**Refused by the owner:** spikes for those who are out. Do not offer them again.

### Two Drivers (2 to 8 players)
| | |
|---|---|
| Teams | Of two, made as in Co-pilot. A third player sits in the back and just rides |
| Jobs | One front seat **steers**, the other front seat has **gas and brake** |
| View | Locked to the inside of the car for everybody in it |

### Agreed in the plan, may be tuned by the trials
3, 5 or 10 km; first team at the gate wins; one team alone drives against its best time; three hearts, a hard hit costs one and 5 s; the seats move on by one after each round; if the player with the pedals drops out the car brakes gently, after 10 s the one in the back moves up, else whoever steers gets the pedals, too. Both modes join Party night. Bumping is always on in Pass the Bomb.

### Open: choose, and tell the owner in the report
- Names in the menu. "Pass the Bomb" and "Two Drivers" are working names.
- Runners who crash in Pass the Bomb: they come back, too (it follows from "only the bomb puts you out"). So respawns are always on and there is no switch for them.
- Two Drivers: one car for all teams (as `BLIND` does it), so that no team has the better one; its top speed by trial. Automatic gears, ABS and traction control always on. The handbrake belongs to the pedals.
- Traffic: what the leader picks, normal to begin with. For Two Drivers it must be dense enough that full gas loses.

## 3. What "all out" means here
The owner wants these two to be the modes friends ask for again. The rules are fixed, the quality is yours. Work on these until they are right:

**Pass the Bomb**
- The bomb is made in code: a round, dark body with a fuse that burns down and a spark that lights the roof at night. It blinks and ticks faster as the time runs out. It fits the roof of all ten cars and the police-like low views, and sits clear of the camera behind the car.
- The flight: an arc of about 0.7 s from roof to roof with a trail, a clang as it lands. Right on every page, also for riders and watchers, who see it later.
- The bang: flash, fire, smoke, pieces, a pressure wave one feels in the camera (not with reduced motion), heard from far away. Nothing in the game explodes today: this is new, and it must cost nothing while there is none.
- Whoever has the bomb knows it without reading: edges of the picture, ticking, gamepad. Whoever has not knows where it is: the holder's name, how far, ahead or behind. "Ben has it, 80 m behind you" is what makes people shout.
- Results that tell a story: passes, longest time with the bomb, who gave it to whom at the end. One award for Party night.

**Two Drivers**
- At the start each one reads their job in big words: "You steer", "You have gas and brake".
- The pedal player's own press shows and sounds at once on their page (pedals on the screen, engine note), although the car answers a little later.
- Both see both inputs. After a crash two lines say what each did ("Gas 100 %, wheel left"): that is the argument people laugh about.
- The keys that do nothing in your seat say so once, kindly.

**Both**
- Rules explained in three lines on the card, in the words of the other cards. Nobody needs to read more.
- Every quality level, keyboard and gamepad, narrow windows, reduced motion, sound switched off.
- Nothing may get slower: no allocation per frame, code of a mode loads only with that mode.

If you have an idea that changes a rule or adds one, do not build it: put it in the report.

## 4. Map of the code
| Where | What it is for you |
|---|---|
| `src/game/race.ts` | `MODES` (new ones at the END), `LENGTHS`, `choiceOf`, `pickRace`, `endlessOf`, `picksEndless`, `trafficOf`, `levelOf`, `compareResults`, `winnersOf`. Gates only at 3, 5, 10, 20 km: another one is another road for everybody |
| `src/game/chase.ts` | The model for a mode with clocks: pure, used by room and pages. `CatchClocks`, `ChaseTrack`, `reachOf` |
| `src/game/copilot.ts` | Teams: `teamsFor`, `moveOn`, `allGuided`, `guideOf`, hearts, `pickBlind` (checks what comes in) |
| `src/game/lastOut.ts`, `src/game/lives.ts` | People who go out one by one; coming back after a crash |
| `src/net/protocol.ts` | `PROTOCOL_VERSION` 22 -> 23, once for both modes, with a line in the list. `Play`, `RunOutcome`, messages |
| `src/net/validate.ts` | `parsePlay`: a page refuses what it does not know |
| `server/room.ts` | `takeRace` (chase switches bumping and respawns on and back), `startPlay`, `crash`, `comesBack`, `down`, `goOut`, `carGone`, `freePassengers`, `catchUp`/`goBack` (R of the police), `cut`/`nextCut` (waits for late news), `watchGuides`, `seatTeams`, `moveSeats`, `computeDeadlines`/`expire`, `buildResults`, `countWins` |
| `src/game/multiplayer.ts` | The session of a page. `tuneOf`/`retune`, `farBehind`, `toggleRestart` (R), `seatOnly`, `guiding`, `syncTeams`, `tap`, the bumps (`onBump`, `bumps.notes`) |
| `src/game/bumpCars.ts` | A friend's car one can touch. Per friend: `touches`, `touchMs`, `solid`; `isNear` says when there is none; `startTouch` is the moment of a hit |
| `src/game/simulation.ts` | `SimInput` (throttle, brake, steer, handbrake, shift; `analog` and `stick` speak of the steering only), `retune` (makes the car a ghost), `setBumps` |
| `src/game/game.ts` | The loop: input into `simInput`, the locked view (`seatOnly`), sounds, cameras. Big already: put new things into files of their own |
| `src/net/meshConnection.ts`, `links.ts`, `linkFrames.ts` | Two channels per link: `state` (never sent again, newest wins) and `events` (arrives for certain). `linkText` for texts; from riders it takes only taps today |
| `src/game/modeView.ts`, `src/ui/modeHud.ts`, `src/ui/runHud.ts` | What a mode says and sounds like; the warning in the middle; the top line |
| `src/ui/modePicker.ts`, `src/ui/lobbyState.ts`, `lobbyGroups.ts`, `lobbyScreen.ts`, `resultsPanel.ts`, `results.ts` | Card, lobby, results. `MODE_NAMES`, `MODE_CARDS`, `MODE_NEEDS`, `CRASH_LINES` |
| `src/game/party.ts` | Order of Party night, awards |
| `src/game/finishShow.ts` | The slow motion at the gate; right for a winner, too |
| `src/render/mist.ts`, `src/ui/blindView.ts` | How something that only one mode needs loads with it |
| `src/render/policeKit.ts` | How something is mounted on the roof of every car |
| `src/render/sparks.ts`, `puffs.ts` | Particles without allocation |
| `tools/sizeLimits.ts` | Main file 270 kB, multiplayer 45 kB, any other script 25 kB, packed. The build stops above that |
| `tests/game/pages.ts` | Whole pages in the real room on made-up time: the best way to test a mode. See `chaseRoom.test.ts`, `copilotRoom.test.ts`, `lastOutRoom.test.ts` |
| `tools/chasebots.ts`, `copilotbots.ts`, `modes.bots.ts` | Bots that play a mode in a running room |

`'copilot'` stands for "has teams" in about ten places (`room.ts`, `multiplayer.ts`, `lobby*.ts`, `modePicker.ts`). Give that question a function of its own first, then Two Drivers gets the teams for nothing.

## 5. Pass the Bomb: how it can work, and the traps
**State.** One field in `play`, written by the room alone, so there is never a second bomb and never none: holder, who gave it, run time of the pass, run time of zero, passes of this bomb, when the next one comes, who is out. All of it in run time.

**A hit.** Today each page works out touches for its own car and the room hears nothing. A page reports: whom, run time, how strong, its place. The reviewer's table (nobody has measured it yet):

| Who reports | Result |
|---|---|
| The one who was hit | Passes at once: it is against their own interest |
| Only the bomb car | Wait 0.4 s for the other; then it passes if the push was 1 m/s or more and the room's places have the cars within 1.5 m |
| A graze only the bomb car felt | Nothing |
| Two were hit | The earlier run time |
| Hit before zero, reported after it | Counts. The room waits about 0.7 s, as for a cut |
| No direct link between the two | They drive through each other today. Less than 1 m apart for 0.3 s counts as a hit |

**Traps**
1. **The 3 seconds.** `retune` makes a car a ghost for 3 s and up to 8 s if somebody is close, for everybody. The owner said no hitting **back**: a third car beside the new bomb car may be hit at once, and nobody should drive through the traffic because of a pass. So block only that pair, for exactly 3 s (`BumpCars` knows each friend by itself), and change the engine without the ghost.
2. **Leaning.** A long scrape is one hit. After the 3 s it needs a new touch.
3. **Places are rare.** With direct links the room gets places once a second (`ROOM_EVERY_MS`). In a chase pages send faster near a catch: do the same near the bomb.
4. **A bang is not a crash.** Every crash brings a car back in this mode; the bang puts it out. It should go the way of a crash (a wreck, everybody thrown out, riders become watchers), not of a cut (the car is simply gone). The room must know which is which, also if the bomb car lies on its roof waiting to come back, or its page is gone.
5. **R backwards.** The police only leap forward. Behind the nearest player can mean back down the road: `believe`, the road built around the car, and the picture on the other pages have never seen that.
6. **Ways out.** Staying behind the bomb car (R answers it), crashing on purpose (one cannot be touched for a while), hiding the tab, leaving. The trial must show that none of them pays.
7. **The room can fall asleep** and is made again from what was saved: deadlines, bomb and all. Late joiners and reloads see the same bomb.
8. Whoever's tab is hidden is never drawn for a bomb; a bomb car's clock runs on.
9. A hit at more than about 65 km/h difference wrecks both cars. The touch came first, so the pass counts.

## 6. Two Drivers: how it can work, and the traps
**The page of whoever steers simulates the car.** A wheel with a delay cannot be driven, a brake can. They are the `driver` of the car; the pedal player rides in seat 1 (`GUIDE_SEAT`).

| Ping between the two | Pedal reaches the car | The pedal player sees it |
|---|---|---|
| 40 ms | about 40 ms | after 150 to 180 ms |
| 150 ms | about 90 ms | after 260 to 290 ms |
| Through the room | 80 to 170 ms | after 250 to 450 ms |

(Worked out from the game's constants, not measured.)

**The pedals' way.** Whole state each time (gas, brake, handbrake) about 20 a second and at once when it changes, on the `state` channel with a sequence number, newest wins: a new kind of frame in `linkFrames.ts`. Without a link through the room, but few: what comes into the room counts against the free day (`server/gate.ts`). Nothing for 0.25 s: hold. Then no gas and light braking.

**Traps**
1. `linkText` and the frames take driving data only from drivers. Take pedals only from seat 1 of our own car, checked for shape and rate.
2. The front passenger may look from anywhere in Co-pilot (`seatOnly` leaves out the guide). Here nobody may.
3. The pedal player's tab hidden, reloaded or without focus: the pedals must be let go, never stuck at full gas.
4. "Still there?" and "away" must count the keys of both.
5. `play.blind` brings the fog with it. A field of its own is cleaner; share the functions, not the field.
6. The pedal player who only holds the gas is the greatest danger to the fun. Traffic, top speed and hearts decide it: that is what the trial is for.
7. Someone alone in the room has both jobs and simply drives to the gate, as in Co-pilot.

## 7. The work, in order
Use helpers (at most 7 at a time), each with a git worktree and a brief of its own. Commit after every step.

1. **Trials first,** both at once, in the cloud. Write them after `tools/chasetrial.ts` and `tools/copilottrial.ts`, with the marks written down before the first run.

   | Trial | Good | Stop and ask the owner |
   |---|---|---|
   | Bomb, 2, 3, 4, 8 players, normal and packed traffic | 50 to 85 % of 30 s bombs passed in time; four players done within 5 minutes; staying behind or crashing on purpose saves nobody noticeably | No numbers do that with the owner's rules |
   | Grazes (`tools/bumptrial.ts`, `CLOCK=10`) | Room and truth agree in 95 of 100 pushes over 1 m/s | They do not |
   | Two Drivers: one robot steers, one has the pedals 0.2 s late and does not know the plan | 60 % of teams at the gate, and always full gas at least 15 % worse | No traffic or speed does that |

2. **Groundwork on `main`,** before anybody starts on a mode: protocol 23, both modes in `MODES`, `play` and its checks, cards, "has teams" as a function. Small and tested, so that the two branches do not fight over the same lines.
3. **Both modes side by side** (branches `bomb` and `two-drivers`): rules in the room with tests, then what the page does, then picture and sound. Merge often.
4. **Tests.** Pure rules; the room (`tests/server`); whole pages (`tests/game/*Room.test.ts`), also with `KINDRIVE_LAG_MS=300`, without links, with somebody who leaves, reloads, hides the tab; the run menu; Party night. Bots: `bomb2`, `bomb3`, `bomb8`, `duo2`, `duo5` in `tools/modes.bots.ts`.
5. **Look at it** in the browser: two and three pages, every level, night, rain, all ten cars with a bomb on the roof, gamepad. Tools in `temp/tools` (`chase.mjs`, `copilot.mjs`, `last.mjs` are the models). `node temp/tools/shaders.mjs` after any change to a shader: tests and build do not compile them.
6. **Reviews** (section 8), repairs, a second look by both.
7. **Finished build** through `temp/tools/finished.mjs`, README (a section for each mode, controls, limits), `PROGRESS.md`, `temp/design-modes.md`.
8. **Report to the owner** and ask them to try both with a friend. Stop there. A deploy needs a new yes.

If the PC goes off, everything that is committed is safe: keep the state in `PROGRESS.md` after every step, so that a new session finds the place.

## 8. Reviews: Claude and Gemini Helium on xhigh, both, each time
The owner asked for both for this job. When: (a) the design and the trials' numbers before the modes are built, short; (b) each mode when it is built; (c) once more after the repairs, only the repairs.

**Claude:** a fresh agent that has not seen the work, or the `code-review` skill at `xhigh` on the branch. Give it the rules of section 2 and the code, never your own opinion.

**Gemini:** model `gemini-helium-xhigh` with the `agy` program. Its allowance is shared with the owner's other work: `agy usage` before each run (100 % on 2026-12-29); under 25 % ask instead of waiting. Run it in a review copy (a detached worktree of the commit) with the task in a file:

```
cd <review copy> && agy --model gemini-helium-xhigh --effort xhigh --mode plan --print-timeout 45m -p "$(cat review-task.txt)" > <report>.txt 2> <report>.err
```

- Write into the task: "You only read. Never call the shell or command tool: a single call ends the review without a result. Change nothing." Without that line it stops with nothing.
- Name the files to read, the rules of the mode, and the questions. Pictures go into the copy beside the task.
- Ask for: file and line, what goes wrong and with which steps, how to repair it, much or little. Ten that matter most, worst first. "Say so when you are not sure."

Questions for both: can there be two bombs or none; can a pass be faked, lost or felt as unfair at 150 ms; what happens at the very moment of zero; pedals that stick; a player who leaves, reloads or hides the tab at the worst moment; a room that slept; an old page; allocations per frame; is it clear on the screen what one has to do; what would make it dull after three rounds.

Check every finding in the code before you repair it: some will be wrong. Keep a table: finding, who, true or not, what was done.

## 9. How to work here
`CLAUDE.md` is the law. What it does not say:

- **No `Co-Authored-By` line and no other mention of Claude in commits** (the owner, 2026-12-27). Tell every helper that commits.
- ` M CLAUDE.md` in the main folder is the owner's own change, and the folder `kindrive/` in it (an empty repository of its own) is not ours either: add files by path, never `git add -A`.
- The limit for the processor on this PC is 60 % by the owner's word. `CLAUDE.md` says 40: leave the text as it is.
- **Tests in the cloud.** Task file (no double quote in it), then

  ```
  powershell -NoProfile -Command "Start-Process powershell -ArgumentList '-NoExit','-NoProfile','-ExecutionPolicy','Bypass','-File','scripts/cloudSession.ps1','-Task','<absolute path>','-Out','<absolute path>'"
  ```

  The `-Out` file has the session's id (`session_...`); read it with the tool for cloud sessions (`list_events`). In the task: only run and report; the exact commit, and `git checkout -b check <commit>` if the branch is missing; `npm ci`; Node 24 for everything; **every command in the foreground** (a session that waits for one in the background falls asleep and never reports); side by side `npm run typecheck`, `node node_modules/vitest/vitest.mjs run --shard=1/2` and `2/2`, `npm run build`; a table with counts and seconds, all failures in full, the size of the main file. Check that the commit in the report is the one you meant.
- **Worktrees.** `node_modules` as a junction to the main folder (`cmd /c mklink /J`). A second page server needs a cache of its own (`vite.own.config.ts` with `cacheDir: '.vite-own'`, both not in git). Take the junction away with `cmd /c rmdir <link>` before `git worktree remove`, or the real folder is emptied.
- One heavy job at a time on the PC: `node scripts/lib/capped.mjs node <script>`. It cannot start `npm` or `bash`.
- `wrangler dev` started before a build serves new files as the web page: start it after the build. A solo drive waits for the gas: press W in checks. In a fresh browser the road needs 10 to 14 s.
- Measure before you explain why something feels wrong. The last time the explanation was wrong and only the measurement showed it.

## 10. Done means
- Both modes by the rules in section 2, on every quality level, with keyboard and gamepad, with 2, 3, 4 and 8 players, over a line of 150 ms and without direct links.
- Full suite, types, build and bots pass in the cloud on the last commit.
- Both reviews of each mode are answered, finding by finding.
- The five old modes are as they were.
- The report in simple words with tables: what was built, the numbers of the trials, what the reviews found, what was chosen from the open list, what was not tested (say it plainly), ideas left over. At the end one question: whether the owner wants to try it now.
