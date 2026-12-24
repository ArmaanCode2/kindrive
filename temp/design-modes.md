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
- Everybody drives with the same car underneath (one spec), police with 5 % more.
- Back after a crash, never by way of `out`: that writes a result, frees the passengers, opens the crash menu and may end the run. The driver stays on the road with a new `life` and `backAt`; until then the car is hidden and its places are refused. What holds once per run becomes once per life: on the page `crashedRunId`, the saved crash, `pendingCrash`, `crashAt`, `provisional`; on the links `crashedRun`; in the room the crash check, `told`, the last place, the speeds, the believed way, the silence clock; the trackers start afresh. The crash message says which life it was.
- `settle()` has an ending of its own for the chase: police never finish. `finish` from police is refused on the page and in the room.
- Built and tested first: crash, back, a second crash, a reload in between.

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

**Trial.** `tools/copilottrial.ts`: a driver who only gets coarse orders, 0.5 to 1.5 s late, from a guide who thinks ahead or does not.

## Score of the evening
- `wins` per player in the room's record, shown in the lobby and the results. Gone when the player's seat is given up.
