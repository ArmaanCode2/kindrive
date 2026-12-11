# Phase 2 workstreams (parallel agents)

Phase 2 of `temp/kindrive-plan.md` (section 7, "P2"): friends online, everyone in their own car. Read that section, plus:
- §5.5, the run rules and the 15 s driver disconnect / hidden-tab rule;
- §5.9, the lobby flow, room state persistence, car state, timelines, clock and passing through;
- §6.4, "lobby full".

Ignore anything the plan assigns to P3 to P5: seats, spectators, crashes and ejection, WebRTC, the gatekeeper.

The contract is already committed. **Do not change these files** (if one is wrong, say so in your report):
- `src/net/protocol.ts`: messages, the 38-byte car state layout, constants, `spawnSlot()`.
- `src/net/contracts.ts`: interfaces of the client network layer.
- `src/net/index.ts`: factory signatures. Only workstream B fills them in.
- `vite.config.ts` (dev proxy `/api` and `/ws` → 127.0.0.1:8787, `__KINDRIVE_BUILD__`).
- `vitest.bots.config.ts`.
- `package.json`. Its scripts are `server:dev`, `bots`, `deploy` and `typecheck`. **No new dependencies.**

## Rules for every workstream

- Work only in the files you own (listed below). Everything else is read-only for you.
- TypeScript, strict. `npx tsc --noEmit` must pass, and so must `npx tsc -p server/tsconfig.json --noEmit` once that file exists.
- `npx vitest run` must pass in full, including the existing 143 tests.
- Test first. Write the failing test, see it fail, then implement. Pure logic goes in pure modules with unit tests.
- No per-step or per-frame allocations in hot paths. Reuse objects and typed arrays.
- No `innerHTML` with any player-supplied text (nicknames): use `textContent`.
- Commit on your branch in small working slices. End each commit message with:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- **Never** push, deploy, log in to Cloudflare, or install packages.
- If your worktree has no `node_modules`, create a junction to the main checkout's instead of installing:
  `cmd /c mklink /J node_modules E:\antigravity\kindrive\node_modules`
- **Browser checks** (if any) use the user's Brave, never a downloaded Chrome. Use `temp/tools/browse.mjs`; it already points at Brave.
- Report:
  - what you built (files);
  - test results with counts;
  - anything in the contract that was wrong or missing;
  - anything left undone.

## A. Room server: `server/**`, `wrangler.jsonc`, `tests/server/**`
- **Pure room logic, `server/room.ts`:**
  - No Cloudflare types. Inject `now`, randomness and storage.
  - Covers: the join and hello checks (validation, lobby full, version check against the creator's build); slots; leader; ready leading to start (seed, `t0 = now + START_DELAY_MS`); joining mid-run (status `waiting`); restart once all connected players have pressed; pause and resume; the 15 s grace leading to `out`; the 60 s seat hold and reconnect by `clientId`; ping/pong; rate limits; and `room` snapshot broadcasts on change.
  - Expiries are checked lazily on every incoming event (the room gets ~20 car-state frames/s per driver). Also expose `nextDeadline()` so the adapter can set a Durable Object alarm for a room where nobody is talking.
- **Worker and Durable Object, `server/worker.ts`:**
  - `POST /api/rooms` creates a 6-character code from `ROOM_CODE_ALPHABET` with crypto randomness, returning `{ code }`.
  - `GET /ws/:code` upgrades into the room DO by `idFromName(code)` and returns 400 for a malformed code.
  - Use the WebSocket Hibernation API: `ctx.acceptWebSocket`, the `webSocketMessage`/`Close`/`Error` handlers, and `serializeAttachment` for socket identity. Room state goes in DO storage (SQLite-backed class), restored on wake. **No `setTimeout`/`setInterval`** in the DO; use an alarm only for `nextDeadline()`.
  - Binary car-state frames: validate the length (exactly `CAR_STATE_BYTES`) and the type byte, overwrite byte 5 with the sender's slot, and relay to every other socket in the room. Drop frames from players who are not `driving`/`paused`, and frames beyond the rate limits.
  - Generic error responses with no stack traces.
- **`wrangler.jsonc`:**
  - `main: server/worker.ts`, a current `compatibility_date`;
  - `assets: { directory: "./dist", not_found_handling: "single-page-application", run_worker_first: ["/api/*", "/ws/*"] }`;
  - a Durable Object binding `ROOMS` → `RoomDO` with `migrations: [{ tag: "v1", new_sqlite_classes: ["RoomDO"] }]`.
  - Field names were checked in `node_modules/wrangler/config-schema.json`.
- **`server/tsconfig.json`:** types `@cloudflare/workers-types`. It covers `server/**` and may import `src/net/protocol.ts`.
- **Tests:** `tests/server/room.test.ts` covers every rule above, plus abuse cases (oversized or invalid JSON, a bad nickname, a hello sent twice, frames before the hello, spoofed playerId bytes).
- **Local smoke test:** run `npm run server:dev` (wrangler dev, no login needed) and a small Node script using the global WebSocket to create a room, join 2 clients, ready, start and relay a car-state frame. Stop the server afterwards.

## B. Client network layer: `src/net/**` (except `protocol.ts` and `contracts.ts`), `tests/net/**`
- `clock.ts`: `SessionClock` per contracts.ts (lowest-RTT of a 16-sample window, slew under 50 ms at ≤1% rate, step otherwise).
- `codec.ts`: encode/decode per the layout in protocol.ts. **Tests:** round-trip error bounds (position ≤ 0.5 cm, velocity ≤ 0.5 cm/s, angular velocity ≤ 0.5 mrad/s, rotation angle error < 0.005 rad), clamping of out-of-range values, rejection of malformed frames.
- `remoteCars.ts`: `RemoteCarTracker` per contracts.ts.
  - Test with a synthetic car at 40 m/s doing lane changes, received with 50-150 ms delay, ±30 ms jitter, 3% dropped and occasional 200 ms stalls.
  - The drawn pose must never jump more than 1 m between consecutive 60 Hz frames, outside samples flagged as crashes (there are none in P2).
- `connection.ts`: `RoomConnection` per contracts.ts. It works in the browser and in Node 24 (global WebSocket).
  - Validate every server message's shape before passing it on.
  - Reconnect with backoff for up to `SEAT_HOLD_MS`, with no retry after a fatal error code.
  - **Tests:** a fake WebSocket and injected timers.
- `faults.ts`: `withFaults()` per contracts.ts (deterministic seeded jitter).
- Replace the placeholders in `src/net/index.ts` with real exports. Keep the signatures.

## C. Game and lobby: `src/game/game.ts`, `src/main.ts`, `src/ui/**`, `src/render/**`, `src/style.css`, `index.html`, `tests/game/**`
- **Multiplayer mode alongside solo.**
  - `/` shows a menu: Solo drive, Create room, Join with code. `/r/CODE` opens the join flow directly.
  - Nickname is remembered in `localStorage`. `clientId` is a random UUID in `sessionStorage`.
- **Lobby UI (DOM, opaque, small).** It shows:
  - the share link with a copy button;
  - the roster with ready states and a leader mark;
  - a Ready toggle;
  - a "run in progress, you join next run" screen for `waiting`;
  - restart progress ("3 of 4 pressed restart");
  - "you're out until the next run";
  - errors (lobby full, version mismatch, connection lost / reconnecting).
  - Keep lobby logic in a pure reducer (`src/ui/lobbyState.ts`) with tests.
- **In a run:**
  - **Start:** on `room.run`, call `sim.restartRun(seed, mySlot)`. Show a countdown until run time 0 (`sim.setClockFrozen(true)` until then).
  - **Clock:** each frame call `sim.syncRunTime((clock.now() - t0) / 1000)`.
  - **Own car state:** send it at `CAR_STATE_HZ` via `sendCarState`, with world z = physics z + originZ and flags from the snapshot (PAUSED, GHOST, braking...).
  - **Other players:** draw each one's car from `RemoteCarTracker.sample()` at the current run time, using a `PlayerCarView` with a per-slot body colour. Faded while `stale` or GHOST. They pass through each other, with no physics bodies.
  - **R key:** toggles a restart press in multiplayer; it still restarts instantly in solo.
  - **Tab hidden:** on `visibilitychange` hidden, send `pause` true and call `sim.setPaused(true)`; on visible, send false and call `sim.setPaused(false)`.
- **Simulation API:** C and D use these; the orchestrator adds them before C and D start (see `src/game/simulation.ts`): `restartRun(seed, slot)`, `syncRunTime(seconds)`, `setClockFrozen(bool)`, `setPaused(bool)`, `snapshot.ghost` / `snapshot.paused`.

## D. Bots and network harness: `tools/**`, `tests/tools/**`
- **`tools/bot.ts`:** a headless player.
  - Builds on `Simulation`, `createRoomConnection`, `createRemoteCarTracker` and the codec, run in Node through vitest.
  - Joins a room by code, readies, follows `room.run` exactly as the game does (`restartRun`, `syncRunTime`, countdown freeze) and drives with a lane keeper, random lane changes and occasional braking.
  - Sends car state at 20 Hz and tracks other players' cars.
  - Records metrics: the biggest per-frame jump of each remote car's sampled pose (60 Hz sampling), stale time, reconnects and errors.
- **`tools/room.bots.ts`:** the multi-bot scenario (run by `npm run bots`, server URL from `KINDRIVE_URL`, default `http://127.0.0.1:8787`).
  1. Create a room and join N bots (default 7; env `BOTS`).
  2. Run for T seconds (env `SECONDS`, default 60).
  3. Apply faults from `withFaults` to half the bots: 150 ms delay, ±50 ms jitter, 200 ms stalls every 5 s.
  4. Exercise the restart rule: all but one press restart, check that nothing restarts, then the last presses and every bot sees the new run.
  5. Exercise one bot hiding (pause) for 5 s and resuming, and one going silent for 20 s, which must become `out`.
  6. Print a metrics table and fail if any remote car jumps more than 1 m between frames, or any bot errors.
- **Tests:** unit tests in `tests/tools/**` for the bot's pure parts (the lane keeper, metrics), against fakes.
