# Handoff: Phase 5, direct connections between players

Written 2026-12-22 for a new session that knows nothing about this project. Read this file first, then the files in
"Read next". Line numbers are from commit `6849214`; search for the name if they have moved.

## What we are building

KinDrive is a co-op driving game in the browser. Up to 8 friends join a room with a code or a link. Everyone drives
their own car on the same endless highway through the same traffic. If you crash hard, you and your passengers fly out
as ragdolls, and you watch or ride with a friend until the next run. The mood is inspired by Quickdrive; the art, name
and code are our own. It is free to play and free to host.

- Live: https://kindrive.kindrive.workers.dev (build `e905bfdf3a`)
- Client: TypeScript, three.js (drawing), Rapier (physics), Vite
- Server: one Cloudflare Worker plus one Durable Object per room, Workers **Free** plan

Phases 1 to 4 are done, reviewed, fixed and deployed: driving, rooms, seats and spectating, crashes. Phase 5 is next.
Phases 6 (driving physics), 7 (graphics, weather) and 8 (sound, launch) come later and are not part of this job.

## Why Phase 5

Each player sends their car's position 20 times a second to the room server, which passes it to everyone else. On the
free plan Cloudflare serves the owner in India from Europe (Paris on 2026-12-11, Marseille on 2026-12-22). A car update
took 1.2 s (median) to reach a friend, 2.8 s at the 95th percentile. Drivers therefore see friends' cars about a second
late. Phase 5 sends positions straight from browser to browser with WebRTC and keeps the room server as the fallback.

## Read next, in this order

1. `PROGRESS.md`: current state. Replace its Status block as you work.
2. `temp/kindrive-plan.md`: section "P5" (scope and exit check, line 676), then 5.9 (multiplayer), 6.6 (TURN),
   6.7 (India routing), and the status block of P4 (line 642).
3. `temp/research-netcode.md`: the WebRTC mesh design (sections around lines 185, 508 and 556) and its risks (line 597).
4. Code: `src/net/contracts.ts`, `src/net/protocol.ts`, `src/net/connection.ts`, `src/game/multiplayer.ts`
   (`connect`, `afterSteps`, `onCarState`, `ingest`, `holdLimit`), `server/room.ts` (`control`, `binary`, `carState`).
5. `README.md`: what players are told. "Known limits" and "How it works" change with this phase.

## What was measured for Phase 5 on 2026-12-22

| Question | Result |
|---|---|
| Can two Brave windows on this PC connect directly? | Yes, 4 of 4 tries. Open in about 135 ms, round trip about 1 ms (`node temp/tools/p5-rtc.mjs`) |
| Does Brave find its public address through free STUN? | Yes, 4 of 4 with `stun.cloudflare.com:3478` and `stun.l.google.com:19302`. When two windows on one PC connect first, it often stops looking; that is not an error |
| How big are the connection messages? | Offer or answer about 543 bytes, one candidate about 235, an offer with 3 candidates 931. The room closes the connection of anyone who sends more than `MAX_CONTROL_BYTES` = 1024 |
| What kind of network is the owner on? | A phone's USB connection, no IPv6. Four services on port 3478 all see the same public port; Google on 19302 sees a second one and a service on 443 a third (`node temp/tools/p5-nat.mjs`). So the public port changes with the destination port |

**The last row is the main risk of this phase.** A friend's browser listens on yet another port, so the public port the
owner's browser announces is probably not the one the friend will see. That still works when the friend's network is
lenient, and usually fails when both networks behave like this. How many of the owner's friends are affected is not
known: nobody has tested it between two real networks. That is why step 4 puts a real test with friends early instead
of at the end. This is one connection on one day; home broadband may behave better.

## Steps

Each step ends with passing tests. Percent done = steps done out of 9.

| # | Step | Done when |
|---|---|---|
| 1 | **Introductions through the room.** Protocol version 5: a client message to one player and the matching server message, for offers, answers and candidates. The room stamps the sender, checks size and shape, limits the rate, and never stores or logs the content | Server tests: delivery, spoofed sender, wrong or empty slot, oversized, flood, 8 players joining at once without a disconnect, no extra storage writes |
| 2 | **Links between players.** One connection per pair with a `state` channel (`ordered: false, maxRetransmits: 0`) and a reliable `events` channel. Handles both sides offering at once, a reload, a player leaving, a slot taken over by someone else, a lost network, and trying again | Unit tests with a fake `RTCPeerConnection`; three Brave windows all connect |
| 3 | **Link light in the lobby.** Green, yellow or red per player, with "direct" or "relayed" and the delay. Direct and relayed counts and delays come from `getStats()` and are logged in the browser console | Works in Brave, also without colour (text or shape), and updates without moving keyboard focus |
| 4 | **Early real-world test.** Deploy steps 1 to 3 while cars still use the relay. Give the owner a two-minute test for friends on other networks: open the room, wait 20 s, send a screenshot of the lights. Then go on with step 5 without waiting. If the answer comes and most pairs are relayed, tell the owner what a relay in Mumbai or TURN would need, and let them choose | Deployed, checked live, test described to the owner |
| 5 | **Car and head positions over the links.** Each pair uses its link when it works and the relay when it does not, and switches without a visible jump. The room still gets every driver's position, less often | "Traps" 1 to 5, 8 and 9 are handled; tests with loss, reordering, a link dying mid-run, and mixed direct and relayed players |
| 6 | **Crashes sooner.** A crash also goes over the `events` channel, so friends see the ragdolls when the car stops, not a second later. The room stays the judge (see "Decisions") | Same ragdolls and results for everyone, each crash played once, whichever copy arrives first; tests for a direct copy the room changes, refuses or never confirms |
| 7 | **Bots with real links.** The bots use WebRTC in Node and a layer that drops 1 to 3% of messages | 7-bot scenario passes with links, and still passes with links off |
| 8 | **Cost per frame.** Measure network work with 7 links in the browser | At most 1 ms per frame on this PC. The weak laptop in the plan is not available: say so |
| 9 | **Finish.** README and plan status, full suite, bots, Brave, one adversarial review of the whole diff, one recheck of its fixes, commit, deploy, live check, report | All of it, then stop. Do not start Phase 6 |

### Exit check from the plan, and who can do it

| Check | Who |
|---|---|
| 8 players on at least 3 networks, one a phone hotspot, all connect directly or by fallback and see which in the lobby | Owner with friends |
| Two players in India: delay of car positions (p95) measured and logged; correction per frame under 1 m | Owner with one friend; the logging must be ready |
| Share of direct and relayed connections logged through `getStats()` | You |
| Smooth motion with 1 to 3% loss on the data channels | You |
| Network work at most 1 ms per frame with 7 peers | You, on this PC only |

Whatever needs the owner is reported as "not verified" until they have done it.

## Traps found in the code

1. **The room still needs positions.** The plan says car state never touches the server after this phase; Phase 4 made
   that wrong. The room uses each driver's frames to notice a silent driver (`DRIVER_SILENCE_MS`, 5 s), to check
   crashes (within 30 m of the last frame) and claims (60 m), for result distances, to put a car back after a reload,
   and to show cars to late joiners. Stop sending and every driver is marked out. About 5 a second is enough for these
   rules (at 130 km/h a car moves about 7 m between frames), **with these exceptions, which must go to the room at once:**
   - the newest frame right before `crash` and before `leaveCar`. The room takes the result distance from its last frame,
     and the bots allow 3 m; a frame that is 200 ms old is 6 m off at 30 m/s. Reload and late joiners use it too;
   - the frame with the PAUSED flag that `setHidden` sends. It must not depend on the lossy `state` channel alone.

   `CRASH_SPEED_FRAMES` counts frames, not time: 10 frames are 0.5 s at 20 a second, but 2 s at 5 a second.

   | To the room, 8 drivers | Free daily quota lasts about |
   |---|---|
   | 20 a second (today) | 3.5 hours |
   | 5 a second, everyone direct | 14 hours |

2. **Old copies look like a restarted sender.** `remoteCars.ts` and `interpolatedCars.ts` drop late and repeated frames
   by tick, but 5 older ticks in a row mean "the sender's counter restarted" (`TICK_RESTART_STREAK`), and the car jumps
   back. That was safe over TCP. Relayed copies arriving a second after the direct ones, or plain reordering, will
   trigger it.
3. **Late copies slow down riders and spectators.** `ingest` in `multiplayer.ts` calls `playback.observe` for every live
   frame, repeated or not. One relayed copy that is 1.2 s late raises the viewing delay for the whole world. Only the
   first arrival of a frame may count. One delay serves all cars, so a single relayed car still sets it for a rider
   whose own driver is direct: decide on purpose whether the watched car should lead.
4. **Clocks.** Everybody's run time comes from pings to a server in Europe. If two players' clocks differ by 100 ms, a car
   at 30 m/s is drawn 3 m off, however fast the link is. Measure the difference over the direct link and log it. The
   plan's target is under 20 ms. Traffic depends on the same clock, so any correction must apply to it too.
5. **Whom the room relays to.** It copies every frame to everyone. It has to learn which pairs are direct. The receiver is
   the one who knows that frames arrive, so let the receiver say it no longer needs the copies. A driver may only send
   less often to the room when nobody depends on the relay.
6. **Limits on introductions.** A socket may send 10 control messages a second (burst 20); a sustained flood closes it.
   Seven peers with an offer and several candidates each go over that. A message over 1024 bytes also closes the socket
   (`control` in `server/room.ts`), and an offer with 3 candidates is already 931. So introductions need their own rate
   limit and their own size limit, checked before the general `tooBig`. They must never use up the allowance a crash needs.
7. **Slots are reused.** A player is a slot from 0 to 7. After a reload or a leave the same slot can be a new page or a new
   person. Messages for the old connection must not reach the new one.
8. **Trust.** The room overwrites the sender's id in every relayed frame. On a direct link nobody does, so take the id
   from the connection, never from the frame. Check length and shape, and cap how many messages a peer may send.
9. **The room is also a filter and keeps things in order.** Both are lost on a direct link:
   - It drops positions from anyone who is not driving or paused. A crashed driver keeps sending until the room answers,
     so the receiver has to ignore them itself.
   - Positions carry no run id. Today the message about a new run always arrives before that run's first position. A
     direct position can overtake it, and with run time 0 and a newer tick it would be accepted into the old run.
10. **Many fakes.** `RoomConnection` is implemented in `src/net/connection.ts`, `tools/bot.ts`, `tests/tools/fakeRoom.ts`,
   `tests/game/multiplayer.test.ts`, `sessionP3.test.ts`, `sessionP4.test.ts` and `sessionRoom.test.ts`. A wrapper that is
   itself a `RoomConnection` (room socket plus links) keeps the game session and the bots almost unchanged, because
   both create theirs through `createConnection`.
11. **Unknown server messages are dropped** by `src/net/validate.ts`, and `connection.ts` has a switch that must list every
    type. The test harness checks every message the room sends with the client's validator.

## Decisions already made

- Full mesh, at most 7 links per player. Free STUN from Cloudflare and Google, both listed.
- **TURN stays off.** It may need a payment card (plan section 6.6). Do not enable it, or anything metered, without asking.
- Pairs that cannot connect directly keep the room relay. A relay in Mumbai (AWS) is an option only if step 4 shows that
  many pairs need it. That is the owner's choice, because it needs an account and maybe a card.
- The room stays the judge of who is out, who hit a traffic car first, seats, results and the start. Links only make
  things arrive sooner.
- **A crash that arrives over a link is provisional.** A client can compute the same seed (`ejectSeed` in
  `src/game/eject.ts`), but the room may still change the crash: it limits the run time (which changes the seed), can
  replace the position or the speed, can leave out `after`, decides who was in the car, or refuses it. `crashAt` in
  `multiplayer.ts` keeps the first copy per car and ignores the second, so a direct copy would make the client throw
  away the room's version. Step 6 has to say what happens when the two differ and when the room's never comes. Also:
  the sender must be the crashing car and must be driving or paused, the same validators apply, and a direct copy has no
  room time (`at`), which the "happened before I joined" rule (`rec.past`) needs.
- Players in a room can find out each other's IP address with direct connections. The owner has been told. Say it in the
  README. Never log or display addresses.
- `werift` (MIT, version 0.29.3 was approved, 0.29.4 is current) may be installed as a development tool for the bots.
  No new packages that ship to players without asking.

## How to work here

- Windows 11, Git Bash and PowerShell, Node 24. There is no project guide file; these rules replace it.
- Test first, small slices, no allocation per frame in network, physics and drawing code, no `innerHTML` with player text.
- Update `PROGRESS.md` after every step, so a crash loses little.
- At most 2 subagents at the same time. One heavy job (full suite, build, bots) at a time.
- Deploy only when the owner's prompt allows it: once in step 4 and once in step 9.
- Commit after each step on `main` (this file, `PROGRESS.md` and the two `temp/tools/p5-*.mjs` probes go into the first one); the message says what changed for players. **Never push**: the owner does that.
- The repo is public: no private paths, addresses, email or keys in files or commits.
- Browser checks run in the owner's Brave with a temporary profile, as in `temp/tools/p4check.mjs` (lines 1 to 40).
  Never download a browser. `window.__game` gives scripts access to the game, its session and its simulation.
- Look before you delete anything you did not make, and stop only programs you started.
- Write to the owner in simple words, short, with tables, without emoji.

| Command | What it does |
|---|---|
| `npx vitest run` | All unit tests: 1,547 passed on 2026-12-22, about 80 s |
| `npm run typecheck` | Client, server and bots |
| `npm run server:dev` and `npm run dev -- --port 5173 --host 127.0.0.1` | Room server on 8787 and the game on 5173 |
| `BOTS=7 SECONDS=90 npm run bots > temp/bots.log 2>&1` | 7 bots against the local server, about 3 minutes. Do not edit `server/` meanwhile: it restarts the rooms |
| `KINDRIVE_BUILD=$(git rev-parse --short=10 HEAD) npm run deploy` | Deploy a clean commit. Then compare `/build-id.txt` with it |

If a deploy goes wrong, `npx wrangler rollback` returns to the previous version (now `e765ad50-d5b3-4acd-93ae-8f2c54c548fa`).

## Known and still open

- In the bot run, the 15 fps bot sometimes sees a car on a bad link move just over 1 m too far in one frame (1.03 m; limit
  1 m). Known since Phase 4. Do not raise the limit to get a pass; faster links may reduce it.
- Never tested: Firefox, Safari, Intel Iris Xe or UHD 620 graphics, friends on different networks.
- `POST /api/rooms` has no rate limit (planned for Phase 8).
