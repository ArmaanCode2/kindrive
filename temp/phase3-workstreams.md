# Phase 3 workstreams: passenger seats, spectating, the settings dialog

Plan: `temp/kindrive-plan.md` section 7 "P3" (scope and exit check), section 5.5 (run rules), 5.6 (cameras,
interior, avatars), 5.9 (lobby flow, two timelines, spectators, passenger extras). Contract (committed, read
before anything else, do not edit; report problems instead):
- `src/net/protocol.ts`: `PlayerRole`, `PASSENGER_SEATS`, `SeatRef`, new `PlayerInfo` fields (`role`, `seat`,
  `hazards`), statuses `riding` / `spectating`, client messages `role`, `leaveCar`, `horn`, `hazards`, server
  messages `denied`, `event`, the 4-byte head-direction frame (`HEAD_STATE_*`, `MAX_HEAD_STATES_PER_SECOND`).
- `src/net/contracts.ts`: `HeadStateRecord`, `PlaybackClock`, `InterpolatedCarTracker`, `RoomConnection.sendHeadState`,
  `RoomConnectionEvents.onHeadState`, and the note that the server sends last known car states after a welcome.
- `src/net/phase3.ts`: head codec (done), placeholders for the playback clock and interpolated tracker.
- `src/game/settings.ts`: `GameSettings`, `DEFAULT_SETTINGS`, `SettingsStore` (done, tested).
- `src/game/simulation.ts`: `restoreCar(state)` (done, tested). Use `setPaused(true)` then `setPaused(false, 0)`
  after it, so a rejoining driver comes back as a ghost.
Main already compiles with neutral defaults (role 'driver', seat null, empty head handlers). Replace them.

## Rules for every workstream
- Work only in the files you own (below). Test first. No per-frame allocation in step/render/codec/sample code.
  No `innerHTML` with player text. Keep `npm run typecheck` and `npx vitest run` green on your branch.
- Commit on your own branch in small slices, each message ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never push, deploy, log in, or install anything. If `node_modules` is missing in your worktree:
  `cmd /c mklink /J node_modules E:\antigravity\kindrive\node_modules`. Never delete that junction's contents.
- Servers: never touch ports 8787 or 5173. If you need a local server, start your own on the port given to you
  and stop it when done. Browser checks use Brave via `temp/tools/browse.mjs` (see `temp/tools/README.md`); never
  download a browser.
- Report (under 400 words): files, how it works, test counts, checks run with real output, contract problems,
  anything left undone, branch name and last commit hash.

## A. Server: roles, seats, events, head relay, last car state (owns `server/**`, `tests/server/**`; own port 8790)
Rules (abuse cases first, as in P2):
- `role` in the lobby: driver (seat null); passenger needs `seat` = a free seat 1..3 in the car of a player whose
  role is driver, else `denied` (`seat-taken` / `no-such-car`); spectator. A driver who switches to passenger or
  spectator frees their passengers: those become spectators (role spectator, seat null).
- `role` during a run: driver -> `denied not-now`. Passenger/spectator only for players not driving (status
  waiting, out, riding, spectating); passenger needs a free seat in a car whose driver is driving or paused.
  Status becomes riding / spectating.
- Run start needs every connected, non-away player ready (as now) and at least one ready driver; otherwise it
  stays in the lobby. At start: drivers -> driving (spawn slot = player id); passengers whose driver is a driver
  -> riding; anyone else -> spectating (role spectator).
- `leaveCar` (driver driving or paused) -> out. A driver going out (leaveCar or the 15 s rule) makes their
  passengers spectators (role spectator, seat null, status spectating). The run ends when no driver is driving
  or paused (as now). Restart counting includes every role.
- `horn`: only from someone in a car (driver driving/paused, or passenger riding); at most 1 per 300 ms per
  socket (drop extra); broadcast `{t:'event', kind:'horn', car, by, at: now}` to everyone.
- `hazards`: from someone in that car; sets the driver's `hazards`; broadcast room. Not persisted.
- Head frames (`HEAD_STATE_BYTES`): only while running, from drivers and passengers; drop above
  `MAX_HEAD_STATES_PER_SECOND`; overwrite byte 1 with the sender's slot; relay to everyone else. Never stored.
- Last car state: keep each slot's last relayed car frame in memory (preallocated, 38 bytes). Clear on a new run
  and when that driver goes out. After a welcome during a run, send the joiner every stored frame, including
  their own slot's (a driver rejoining gets their car back). Not persisted (lost on hibernation: fine).
- Role and seat survive hibernation (persist them, within the P2 write limits: no-op requests cost nothing,
  role/hazards share the tight control bucket). Update the storage-write tests.

## B. Network: playback clock and interpolated tracker (owns `src/net/**` except `protocol.ts` and `contracts.ts`, `tests/net/**`)
- Replace the placeholders in `src/net/phase3.ts` (you may split it into files; keep `src/net/index.ts` exports).
- `createPlaybackClock()`: as documented in `contracts.ts`. Delay between `MIN_PLAYBACK_DELAY_MS` (80) and
  `MAX_PLAYBACK_DELAY_MS` (250), chosen from recent arrival lateness and jitter so about 3 samples per car stay
  ahead; playback speed changes by at most 2% while the delay moves; never runs backwards; no allocation in advance().
- `createInterpolatedCarTracker()`: Hermite position (with sample velocities), slerp rotation, between the two
  samples around the playback time; holds the newest sample (stale after `EXTRAPOLATE_LIMIT_MS`); same tick and
  duplicate rules as RemoteCarTracker (including the flag-change rule); no allocation in sample().
- Exit tests: 20 Hz samples with 150 ms delay and ±50 ms jitter plus 200 ms stalls: playback-timeline residual
  (frame-to-frame jump minus the car's own motion) under 0.1 m in steady driving and under 0.5 m at stall
  releases; interpolation error against ground truth p95 under 0.1 m at 40 m/s with lane changes.

## C. Game: roles, views, avatars, horn and hazards, rejoin (owns `src/game/**` except `simulation.ts`, `snapshot.ts`, `settings.ts`; `src/main.ts`; `src/ui/**` except `src/ui/settings/**`; `src/render/**` except `quality.ts` and `governor.ts`; `src/style.css`; `index.html`; `tests/game/**`; `tests/ui/**`; own dev port 5181)
- Lobby: a role picker: "Drive my own car", "Ride with <name>" (each driver's car with 3 seats, taken seats
  greyed), "Spectate". `denied` shows a short message. During a run, players who are not driving get a panel
  (Esc) to ride with a driver (free seats only) or spectate; drivers get "Leave car" (confirm) there.
- Riding: no own physics; the world is drawn at the playback run time (`createPlaybackClock`): the host car and
  every other car from `createInterpolatedCarTracker`, traffic at the playback time. Cameras: cockpit at the
  seat (free-look, seat positions in car space), close chase and wide chase on the host car.
- Spectating: same timeline; target = any driver; next/previous with `[` and `]` (or click a name in the run
  list); cameras cockpit (at the target driver's head, following their head direction), chase, wide; when the
  target goes out, keep the camera on the car 3 s, then move to the next driver. No control of any car.
- Avatars: simple low-poly people built in code (head, torso, arms; 10-14 boxes; the parts P4's ragdolls will
  reuse) in every occupied seat of every visible car, driver in seat 0. Heads follow head direction. Your own
  avatar is hidden in your cockpit view. Send own head direction at `HEAD_STATE_HZ` while driving or riding.
- Horn: H (drivers and passengers) sends `horn`; on `event` play a short synthesized horn (WebAudio, volume from
  settings audio master x effects), at `at` mapped to your timeline (riders and spectators play it delayed by the
  playback delay). Hazards: G toggles; the car blinks orange indicator lights while `hazards` is on.
- Rejoin mid-run as a driver: when a car state with playerId === you arrives after the welcome, restore the car
  (`sim.restoreCar`, renderer reset, then resume as a ghost) instead of the spawn slot.
- Settings you consume (from one `SettingsStore` you create in `main.ts` from `localStorage` and pass around):
  camera defaultView, fovOffset, mouseSensitivity, invertLook; display units, showHud, showHints. Add these
  public methods to `Game` for workstream E to call: `setShadows(on: boolean)`, `setViewDistance(v: ViewDistance)`,
  `setRenderScaleCap(cap: number)`, `setFpsCap(fps: 0 | 30 | 60)`. Mount the settings UI with E's function
  `mountSettings(root, store, hooks)` (signature below) from `main.ts`, and ignore game keyboard input while
  `hooks.onOpenChange(true)` is in effect.

## D. Bots and scenario (owns `tools/**`, `tests/tools/**`; own server port 8791)
- Bots can be drivers, passengers (pick a free seat) or spectators; riders and spectators run the playback
  clock and interpolated trackers like the game.
- Scenario (7 bots, faults on half as before) adds: 2 riders and 1 spectator; a seat already taken is denied;
  a driver bot uses `leaveCar` and its riders become spectators; a mid-run joiner rides; a driver bot drops for
  8 s and rejoins: its car comes back where it was (within 50 m of its last sent position, not at the spawn);
  every bot receives a horn event; head frames are relayed.
- Exit metrics: passenger and spectator residual (as defined in B) under 0.5 m per frame at 20 Hz with 150 ms
  jitter; "near miss from the back seat": a rider's playback view of the host car versus the driver's own
  recorded pose at the same run time, error p95 under 0.3 m.

## E. Settings dialog (owns new `src/ui/settings/**`, new `src/game/settingsApply.ts`, `src/input/**`, `src/render/quality.ts`, `src/render/governor.ts`, `src/core/framePacer.ts`, new `tests/settings/**`; own dev port 5182)
- A gear button in the top-right corner (menu and during runs) opens a dialog with sections Graphics, Controls,
  Camera, Display, Audio (disabled, "Sound arrives in a later update"). Every control applies immediately through
  `SettingsStore.update`; "Reset to defaults" button; Esc or the close button closes it. Keyboard and screen-reader
  usable (labels, focus trap, focus returns to the gear). Opaque panel (no full-screen translucent layer).
- Export from `src/ui/settings/index.ts`:
  `mountSettings(root: HTMLElement, store: SettingsStore, hooks: { onOpenChange?(open: boolean): void }): { open(): void; close(): void; isOpen(): boolean }`.
- `src/game/settingsApply.ts`: `applyGraphicsSettings(game, s)` subscribed to the store, calling `game.applyTier`
  (auto = the benchmark's choice), `game.setShadows`, `game.setViewDistance`, `game.setRenderScaleCap`,
  `game.setFpsCap` (C adds the last four; code against those names). Controls: steering sensitivity and gamepad
  dead zone applied in `src/input/**`. F4 keeps cycling the tier and writes `graphics.tier` back to the store.
- Tests: pure mapping functions (view distance to metres and fog, fps cap to pacer target, sensitivity curves).
  Browser check of the dialog in Brave with screenshots (open, change each section, reload, values kept).
