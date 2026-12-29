# How the new modes are built

The rules for players are in `plan-modes.md`. This is where they live in the code.

## The choice
- `RaceChoice` (game/race.ts) gets `mode?: 'last' | 'chase' | 'copilot'`. Absent: a race with `km` > 0, a cruise with 0, as before. `modeOf()` says which.
- `km` stays the distance to the gate: race and chase 5, 10, 20; co-pilot 3, 5, 10; last one out 0. So the gate and `finish` work for chase and co-pilot as they are. Nothing asks `km` to know the mode: `modeOf()` does.
- Gates at 3 km too: `GATE_KMS` keeps tunnels away from all of them, so every road changes once more with protocol 13.
- Co-pilot adds `cloth` and `taps`.

## What changes during a run: `play`
- One object in the room's state, saved with it, and in the snapshot: `cut` (last one out), `police`, `ends` (chase), `hearts` (co-pilot). Null in a cruise and a race.
- Whoever joins late or reloads knows everything from the snapshot. Pages never decide, they report.

## Last one out
- `cut: { at, n, out }`: when the next cut is (room's clock), how many there were, who went last.
- At that moment every page sends its place at once (`flush` on the connection: with direct links a place waits up to a second otherwise). The room waits for the first place of every car after the cut, at most 0.7 s, and works out where each was at the very moment between that one and the one before. Only when none came it carries the last one on.
- The cut counts from its moment: a crash after it changes nothing, one before it comes first.
- The cut is a lazy deadline: places wake the room anyway, an alarm would be a billed write.
- One car left: outcome `won`, 6 s to roll out, results. Fewer than two drivers at the start: no cuts, a plain drive.
- Weather `rising` (only the room sets it, when the leader left the weather to chance) and a steeper ramp of the traffic: both pure functions, so every page has the same.

## Police chase
- `play.police`: a bit for each slot. The room picks the first ones, whoever was police least often first.
- One clock: the room alone measures the 8 seconds, from the run times in the places it hears (about five a second), with one pure function (game/chase.ts). Pages run the same function on their own picture, only to show it, hold at 1 until the room has decided, and send their places faster from 6 s on. No message says `caught`.
- Every change carries its run time: whoever rides or watches sees the past, and sees the change when it happens there.
- Everybody drives with the same car underneath (one spec), police with 5 % more. (Since 2026-12-25: 18 % more top speed, 50 % more engine, 8 % more grip and brakes; a crash no longer makes anybody police. See README.)
- Back after a crash, never by way of `out`: that writes a result, frees the passengers, opens the crash menu and may end the run. The driver stays on the road with a new `life` and `backAt`; until then the car is hidden and its places are refused. What holds once per run becomes once per life: on the page `crashedRunId`, the saved crash, `pendingCrash`, `crashAt`, `provisional`; on the links `crashedRun`; in the room the crash check, `told`, the last place, the speeds, the believed way, the silence clock; the trackers start afresh. The crash message says which life it was.
- `settle()` has an ending of its own for the chase: police never finish. `finish` from police is refused on the page and in the room.
- Built and tested first: crash, back, a second crash, a reload in between.

## Chase extras
One key for both sides, F (gamepad: X): boost for runners, spikes for the police.

- **Boost** is the page's own business: every close pass (`ClosePasses`, there today) fills the bar by a third, a pass in a row by more. Full: F gives 4 s of 1.8 times the power and 20 % more top speed. The bar stands beside the speed, only for runners. A crash or joining the police empties it. The others simply see a faster car, no message.
- **Spikes**: a police page sends `{ t: 'spikes', lane }` (the lane of the leading runner as it sees it). The room takes it if the sender is police, 45 s of the run are over, the last one was 60 s ago (one clock for all police), and the gate is more than 700 m from the leading runner. It writes `chase.spikes = { ms, z, lane, by }`, z 500 m ahead of the leading runner, and that travels in the snapshot, so whoever comes in late sees it, too. It lies there for 30 s.
- Whose car goes over it is decided by its own page, step by step (`game/spikes.ts`, pure): between two steps past z, within the lane by half a car, not a ghost. Then 4 s of 0.75 times the grip and no pull over 42 m/s. Police cars, too. The traffic drives over it unharmed: it follows its plan.
- **Helicopter**: from the moment half of the runners have joined, if there were two or more at the start (`chase.runners`, noted by the room). A pure function of the chase and the run time says when; every page draws it over the leading runner it sees. Shape and rotor made in code, no model. By night a cone of light and its spot on the road, by day a shadow; its sound comes from the worker like every other one.
- **Last runner**: one left of two or more: their name and distance stand over them on every police page however far away they are, and the sirens carry further for them.
- **Balance**: `tools/chasetrial.ts` lets cars of one simulation each play a chase with exact places, no network, many times: how often runners get away without the extras, with each of them, with all. 
  Result (2026-12-24, last trial, 288 runners per setting): without extras 33 % of them get away; with the first numbers (strips from 10 s on, 6 s flat, 0.65 grip) 22 %; with strips that do nothing at all 21 %, so what costs is leaving the lane, most of all right after the start, when there is no lead to lose; with the first strip after a minute and no boost 31 %; with the numbers above 28 %, which is within chance of 33 %. A boost alone, weak or strong, does not change the share for these drivers (31 and 30 %), so it may be strong enough to be felt. The first strip stays at 45 s: after a minute it would come in only half of the short chases. These drivers are no people: watch how it goes with friends.

## Co-pilot
**Choice.** `MODES` gets `copilot` (at the end), 3, 5 or 10 km, 5 to begin with. `RaceChoice` gets `cloth?: 'thin' | 'thick'` (absent: normal) and `taps?: false` (absent: on), both only in this mode. Traffic amount `light`, tune `blind` (the chase's one car, but 130 km/h at the most).

**Teams** are the seats that exist: driver, seat 1 (guide), rear seats.
- `teamsFor()` (game/copilot.ts, pure) puts everybody who is there into cars of two or three. The button "Make teams" (anybody may press it) asks the room for it; the room does the same by itself at the start for whoever would drive alone. One player alone: a plain drive to the gate.
- After a round that somebody finished or lost, the seats of every team move on by one, in the lobby, where everybody sees it and can change it. After "restart" they stay.

**`play.blind`**, in every snapshot: per car `{ slot, hits, peek, alone, crew }`. `crew`: who began in it, for the wins and the results.
- A hit that would end the run takes the way of the chase: `down()`, a new `life`, back on the road after 5 s in this mode (that is the time it costs; `COME_BACK_MS`, 4.5 s, stays the least). The third one is `goOut('crashed')`. `comesBack` in the room and in `multiplayer.ts` both ask for the chase alone today.
- `peek`: the driver asks once, the room notes it, 5 s are added to their time at the gate. So the first car through may not have won: with a peek and another team still on the road the finish says "FINISHED" and the time, no place.
- The others get 120 s after the first one is in, not 60: blind teams are further apart.
- The guide is away for more than 10 s, or has left the seat: the passenger moves up. Nobody there: result `alone` at once, the car may roll on (as `won` does in Last one out: `isIn` takes both), the cloth is gone.
- Pages decide nothing. "Blind" is a pure question to the snapshot: this car is in `play.blind`, is not `alone`, is not through the gate, and its guide is connected in seat 1.

**The cloth** is one element over the picture and under the speed, so it covers the mirrors, every view and all three levels of detail. Normal: a strip free at the top (sky, mirror, a little road) and one at the bottom (wheel, speed, a little bonnet). Thin: the picture behind it blurred. Thick: only the strip at the bottom. It falls at the finish and when the team is out, and lifts for a peek. The driver's page stays in the first person, their map is dark, and their view keys do nothing; the passenger stays in the first person too. Traffic beside the car and the grooves at the lane edge are louder for a blind driver.

**Alone against the clock.** With one team in the run its best time for that length is kept on the driver's computer (best.ts), and the results say when it was beaten.

**Guide.** Road notes from the road itself (pure: the next bend, its side, how sharp, how long, how far; tunnel; gate). Shoulder taps: the arrow keys (they do nothing for a passenger today) go straight to the driver's page as a small text over the direct link, or through the room without one; heard in that ear, felt on the gamepad, seen as a dent at that edge of the cloth. At most four a second.

**Size.** All that only this mode needs on a page (cloth, notes, taps) is a file of its own that loads when the mode is picked.

**Trial, done on 2026-12-24: worth building.** `tools/copilottrial.ts`: a driver who only gets coarse orders, 0.5 to 1.5 s late, from a guide who thinks ahead or does not; 5 km, three hearts, five rounds each. 100 km/h: always at the gate, nearly no hits (dull). 130 km/h in light traffic: 45 of 45 at the gate, 0.5 hits a round. 130 km/h in race traffic: 44 of 45, 0.9 hits. 160 km/h: 14 to 13 of 15 in light traffic, 32 of 45 in race traffic, up to 2.6 hits. So 130 km/h and light traffic (78 % of the places empty) it is, as planned; people are worse than these teams.
**Changed on 2026-12-24 by the owner: 200 km/h.** The same trial, light traffic, 45 rounds each: 130 km/h 45 at the gate with 0.6 hits, 160 km/h 33 with 1.6, 200 km/h 25 with 2.1. Always flat out saves only 12 s over 5 km, as hits cost time: how fast to go is now the team's own choice.

## Party night (built on 2026-12-24)
- A mark on the race choice (`party: true`), no state of its own: so it is saved, sent and shown like every choice. `game/party.ts` has the rounds (race 5 km, last one out, chase 5 km, co-pilot 3 km) and `nextRound()`.
- The room moves on by itself in `toLobby`, only after a run with results and only if the leader has not picked something else meanwhile. A restart stays with the mode. With fewer than two who would drive it stays with the race; whoever is connected counts, also after a minute without touching anything.
- After Co-pilot (also when another mode is picked by hand) everybody drives, rides or watches again as they had chosen themselves: a player's `before` keeps it from the first seat the mode gives them. Whoever drove blind least often is next when teams are made (`blinded` of a player).
- In the lobby "Party night" is an entry of the list of modes; the card says which one is next, "Skip this mode" is the leader's.
- **Awards** (`awardsOf`): worked out on every page from the results, so all see the same: closest pass (`pass`, cm: each page tells the room its best at once, kept in the player's record and never saved for it), most catches, longest escape (chase), best guide (whoever guides at the gate, `led` of the driver; fewest hearts lost, then the faster team). They stand under the results in every mode, not only in a party night.

## Score of the evening
- `wins` per player in the room's record, shown in the lobby and the results. Gone when the player's seat is given up.

## Pass the Bomb and Two Drivers (built on 2026-12-29)
How both work, every field and message: `design-two-modes.md`, with the repairs of the reviews and the owner's two decisions at its end. The numbers of the trials: `two-modes-marks.md`. In short:
- **Bomb:** `play.bomb` holds the last five holds; the room alone draws, passes and ends them (`server/bombRules.ts`, rules in `src/game/bomb.ts`). Pages report hits, the room checks them against the places it has. All that is seen and heard asks `BombShow` for the time.
- **Two Drivers:** `play.duo` is the teams of Co-pilot without the fog. The pedals travel as 8 bytes from page to page (`src/net/pedalFrames.ts`), through the room only without a direct link.
