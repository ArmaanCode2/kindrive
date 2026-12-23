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
- Teams are the seats that exist: driver, front seat (guide), rear seats. The room starts the mode only when every driver has somebody in front.
- A hit that would end the run costs a heart instead: the page tells the room (`hit`), puts its own car back on the road as a ghost for 3 s, the same way as in the chase. No hearts: out.
- The cloth is drawn over the finished picture, so mirrors and all views of the driver are covered.

## Score of the evening
- `wins` per player in the room's record, shown in the lobby and the results. Gone when the player's seat is given up.
