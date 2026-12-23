# Trial of Phase 4: do bumps between friends' cars feel right?

Written before the first run of the trial, so that the numbers are judged by marks nobody fitted to them.
The trial: `tools/bumptrial.ts`, started by `tools/bumptrial.bots.ts` (how: at the top of that file).

## What is compared
- **Truth:** both cars in one physics world, no network.
- **Trial:** two pages, one car each. Each page has the other car only as a stand-in that follows the friend's news.
- Same start, same drivers, same clock. Ten starts per case, each a little different in place and speed.

## What a player notices (the reasons)
| What | When one notices | So |
|---|---|---|
| Strength of a push | A push a third weaker or stronger than expected still feels like "that kind of push". Below 1 m/s (4 km/h) one cannot tell the difference at speed. | Marks 1, 2 |
| Too strong is worse than too weak | The harm is one-sided: a crash ends the run. With 15 m/s difference each car rightly loses about 7.5 m/s, and a crash starts at 9. So the third that is allowed downwards would be a wrong crash upwards. | Mark 2 is tighter |
| Cars inside each other | 0.35 m is the depth of a bumper: up to there it looks like a dent. Deeper is seen, but 150 ms (9 frames) in the middle of a hit are not. | Mark 3 |
| The friend's car in the wrong place | One metre is a third of a lane: the next move against that car is then wrong. A second is the time one needs to look and answer. | Mark 4 |
| A jump of the friend's car | The game draws up to 0.7 m of correction in a frame far away. Bumper to bumper the camera is 5 to 7 m away, so half of that. | Mark 5 |
| Being thrown | Nobody forgives this one. | Marks 6, 7: never |
| Trembling while leaning | A hard knock every second or more feels like a broken game. | Mark 8 |

## The marks
"Change" is how a car's velocity changes from just before the hit to 0.4 s after it (a pushed car that hears of it by message is done by then), as a vector.

| # | Mark | Limit | How many runs |
|---|---|---|---|
| 1 | Change of each car, difference to the truth | 1 m/s, or 35 % of the truth if that is more | 9 of 10 |
| 2 | Change of each car, larger than in the truth by | 1 m/s, or 20 % if that is more | 9 of 10 |
| 3 | Own car and drawn friend deeper than 0.35 m inside each other | at most 150 ms in a run | 9 of 10 |
| 4 | Drawn friend's car away from where it really is, 1 s after the hit | 0.6 m | 9 of 10 |
| 5 | Largest jump of the drawn friend's car in a frame, beyond its own motion | 0.35 m | 9 of 10 |
| 6 | Flung: change more than 3 m/s over the truth, or off the ground (and not in the truth) | none | all |
| 7 | Crash where the truth has none | none | all |
| 8 | Leaning and braking: hard knocks (own car's speed changes 0.5 m/s in one step) more than in the truth | 1 per second | 9 of 10 |

- **50 ms and 100 ms with 1 % loss:** all marks.
- **Flung (mark 6) compares the same steps on both sides,** from the earlier first touch to a second after the later one. At first each
  side was measured from its own first touch. In 2 of 60 runs of braking the page touched 16 to 18 steps later, so its second held more
  braking, and that alone looked like 5 m/s too much (over the same steps it was 0.2 to 0.4). The limit is still 3 m/s.
- **Without a clock error.** Mark 4 is meant for two pages with the same clock, as the trial has it. A clock that is 10 ms off moves
  the friend by 0.3 m at 100 km/h and 0.58 m at 200, always the same way: nobody can see that, and both pages still agree on the hit.
- **150 ms with 3 % loss:** marks 6 and 7. The others may be worse, and are written down.
- 20 ms and the other losses are measured to see where it breaks.
- Leaning and braking have no single hit. There marks 1 and 2 are taken over the whole contact: the largest difference
  of the car's own velocity to the truth, limit 1.5 m/s. For braking this also says how much longer the way to a stop is.

## Written down, without a mark
- Speed made or lost by both cars together (in one world it is zero): says why mark 1 fails, no player sees it.
- Whether both pages saw the hit, and how often the message about one-sided hits was used.
- A crash in the truth that the trial does not have: unfair to nobody.
- Largest distance between the drawn friend and the real one at any time.
- Largest step of an own car beyond its own speed ("step off"), in the trial and in the truth. The physics can hold up fast
  cars for a step when they meet. If this is more than a few centimetres, read it before any other number.
- Time of a physics step without friends, with one, with seven. Aim: seven friends within 40 m cost less than 0.3 ms.

## Result (2026-12-23, after the repairs of the review; 2520 runs)
- 50 and 100 ms with 1 % loss: every mark kept in every case but one. Cutting in at 200 km/h at 100 ms: a change of speed off by
  1.02 m/s in more than one run of ten, the mark says 1.
- 150 ms with 3 % loss: marks 6 and 7 kept (nobody flung, nobody out wrongly). Mark 4 missed when hit at a corner at 100 km/h
  and when leaning at 200: a second later the friend is drawn up to 1 m off (1.6 m in single runs with less loss).
- Both pages saw the touch in every run.

## If it fails
1. The knobs in `src/game/bumpCars.ts` (`BUMP`), one at a time, with `TUNE=` (no new code needed).
2. Softer bumps: less than the real push, never more. Friends can live with that.
3. No bumping on slow links (as now without a direct link).

## What the trial cannot show
- Both pages have one exact clock here. Real ones differ by some milliseconds, 10 ms are 0.55 m at 200 km/h. `CLOCK=10` tries it.
- Two cars only. No traffic and no walls near the hit.
- Drivers are simple: they hold a line and a speed, and lift a quarter of a second after a hit.
- How it feels in the hands. Numbers can say no, only you can say yes.
