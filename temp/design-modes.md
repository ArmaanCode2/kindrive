# How the new modes are built

The rules for players are in `plan-modes.md`. This is where they live in the code.

## The choice
- `RaceChoice` (game/race.ts) gets `mode?: 'last' | 'chase' | 'copilot'`. Absent: a race with `km` > 0, a cruise with 0, as before. `modeOf()` says which.
- `km` stays the distance to the gate: race and chase 5, 10, 20; co-pilot 3, 5, 10; last one out 0. So the gate, `finish` and `followRace` work for chase and co-pilot as they are.
- Co-pilot adds `cloth` and `taps`. Protocol 13.

## What changes during a run: `play`
- One object in the room's state, saved with it, and in the snapshot: `cut` (last one out), `police`, `ends` (chase), `hearts` (co-pilot). Null in a cruise and a race.
- Whoever joins late or reloads knows everything from the snapshot. Pages never decide, they report.

## Last one out
- `cut: { at, n, out }`: when the next cut is (room's clock), how many there were, who went last.
- At that moment every page sends its place (`sendOwnState`). The room waits for all of them, at most 0.7 s, and carries each car's believed place on to the very moment of the cut with its own speed. So two cars side by side are told apart to about a metre, whatever the delay.
- One car left: outcome `won`, 6 s to roll out, results. Fewer than two drivers at the start: no cuts, a plain drive.
- Weather `rising` (only the room sets it, when the leader left the weather to chance) and a steeper ramp of the traffic: both pure functions, so every page has the same.

## Police chase
- `play.police`: a bit for each slot. The room picks the first ones, whoever was police least often first.
- The runner's page and the police car's page both measure the 8 seconds on their own picture and tell the room (`caught`). The room keeps its own rough clock from the places it hears (every second with direct links) and believes a report only if a police car was behind that runner for most of the time.
- Everybody drives with the same car underneath (one spec), police with 5 % more.
- Back after a crash: the room keeps the crash as it is, holds the driver out for 5 s, then puts them back with a new life: `play.lives[slot]` counts up, `play.back[slot]` says when and where. Pages draw that car again from that moment of their own timeline on. This is new and gets built and tested first.

## Co-pilot
- Teams are the seats that exist: driver, front seat (guide), rear seats. The room starts the mode only when every driver has somebody in front.
- A hit that would end the run costs a heart instead: the page tells the room (`hit`), puts its own car back on the road as a ghost for 3 s. No hearts: out.
- The cloth is drawn over the finished picture, so mirrors and all views of the driver are covered.

## Score of the evening
- `wins` per player in the room's record, shown in the lobby and the results. Gone when the player's seat is given up.
