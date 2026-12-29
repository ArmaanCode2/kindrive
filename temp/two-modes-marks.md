# Trials of the two next modes: the marks

Written on 2026-12-29, before the first run of any of the three trials, so that the numbers are judged by marks nobody fitted to them.
The robots' skills below are fixed here, too: they are not changed to reach a mark. The rules are the owner's (temp/handoff-two-modes.md, section 2) and are not tuned at all.

## 1. Pass the Bomb: `tools/bombtrial.ts`
Cars of one simulation each on the same road in the same traffic, exact places, no network. The cars cannot push each other here: a hit is worked out from their shapes and speeds.

| Fixed | |
|---|---|
| Skill | everybody 0.6 ("alike" of the police chase's trial). Written down besides: good bomb cars (0.95 against 0.4) and good runners |
| Players | 2, 3, 4, 8 |
| Traffic | normal and packed |
| Rounds | 60 of each |

A "full bomb" is one that was just drawn: 30 s, or 20 s with five or more players at the start.

| # | What | Good | Stop and ask |
|---|---|---|---|
| 1 | Full bombs passed before zero, each number of players and each traffic by itself | 50 to 85 % | under 50 or over 85 % in the middle of all eight cells, or a cell more than 15 points outside |
| 2 | Length of a round with four players | half of them within 5 minutes | longer |
| 3 | One player always stays behind the bomb car (it has R): how often they win, against the same rounds without that | at most 10 points more | more |
| 4 | One player crashes on purpose when the bomb car is right behind them: the same | at most 10 points more | more |
| 5 | A bomb car that crashes comes back and still passes it in time | written down | - |
| 6 | Everybody stays behind the bomb car, or everybody crashes on purpose: full bombs passed | written down; under 40 % is told to the owner | - |

Written down, too: passes per bomb, passes at each length of the timer, seconds from the draw to the first pass, how often R was used, how long a round is with 2, 3 and 8.

## 2. Hits: `tools/grazetrial.ts`
The two pages of `tools/bumptrial.ts` with a late, uneven link between them and to a room, page B's clock 10 ms ahead (`CLOCK=10`). The truth is both cars in one world. The judge is the game's own (`HitJudge` in src/game/bomb.ts).

| # | What | Good |
|---|---|---|
| 1 | Pushes over 1 m/s in the truth: the room passes the bomb | 95 of 100, over all links together, and 90 of 100 on each link |
| 2 | No touch in the truth, and the room passes it | at most 1 of 100 |
| 3 | From the hit until the room has decided | half within 0.25 s, 95 of 100 within 0.8 s |

Pushes under 1 m/s are written down: both answers are right there.

## 3. Two Drivers: `tools/duotrial.ts`
One robot steers and sees everything. The other one has the pedals, sees the traffic, does not know where the first one wants to go, and its foot reaches the car 0.2 s late. Three hearts, a hit costs one and 5 s, 5 km, 60 rounds of each.

| Tried | |
|---|---|
| Traffic | light, normal, busy, packed |
| Top speed | 130, 160, 200, 239 km/h |
| Pedals | careful (brakes for what is in the lane), hasty (looks late), always full gas |

| # | What | Good |
|---|---|---|
| 1 | Careful teams at the gate, in the setting that is chosen | 60 % or more |
| 2 | Always full gas, share at the gate | at least 15 points less than careful |
| 3 | Always full gas against careful on the same road: who is first at the gate | careful in more than half |
| 4 | Hits per round, careful | written down: under 0.3 is dull |

Stop and ask if no setting keeps 1 and 2. If several do: the one nearest to 75 % at the gate.

# Results

## Hits (2026-12-29, commit 384befe, 14,400 judged drives, 30 cases, 12 links)
| # | Mark | Page B's clock 10 ms ahead (the marks) | 0 ms | 25 ms |
|---|---|---|---|---|
| 1 | Over 1 m/s: the bomb passes | **3876 of 3876**, kept | 1572 of 1572 | 1488 of 1572 (94.7 %) |
| 2 | No touch, and it passes | **0 of 960**, kept | 0 of 384 | 6 of 384 (1.6 %) |
| 3 | From the hit to the decision, half / 95 of 100 | **95 / 164 ms**, kept | 60 / 153 | 108 / 266 |

The same with places once a second as with five. What is missed 25 ms apart are light hits from behind at 200 km/h (1 to 2 m/s): there a page sees the other car 1.4 m from its place. The clocks of two pages are usually closer than that.
Before the first run the judge was repaired in four places a reader had found (places that are not here yet, the order of two who were hit, a claim from far away), and once the trial itself: at some starts the timetable had made a car of the "truth" a ghost.
