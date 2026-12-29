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

## Two Drivers (2026-12-29, commit c28d916, 60 rounds of each, 5 km, pedals 0.2 s late)
Share of the rounds that reach the gate. Careful and hasty pedals: 60 of 60 in every setting, with 0 to 0.07 hits a round.

| Always full gas | 130 km/h | 160 | **200** | 239 |
|---|---|---|---|---|
| light | 100 % | 93 % | 68 % | 33 % |
| **normal** | 100 % | 93 % | **22 %** | 2 % |
| busy | 100 % | 100 % | 0 % | 0 % |
| rush hour | 100 % | 98 % | 0 % | 0 % |

| # | Mark | At 200 km/h in normal traffic |
|---|---|---|
| 1 | careful, 60 % at the gate | 100 %, kept |
| 2 | full gas at least 15 points less | 78 points less, kept |
| 3 | careful first on the same road | 52 of 60, kept |
| 4 | hits a round, careful | 0.02: these robots are too good to say whether it is dull |

- **Chosen: 200 km/h, normal traffic to begin with.** The mark's own rule (nearest to 75 %) cannot tell the settings apart, as all careful teams arrive. 200 and not 239: people are worse than these robots, full gas already loses clearly, and the faster car is no quicker in traffic (125 s against 124).
- Up to 160 km/h full gas costs next to nothing: the greatest danger to the mode is real, and the top speed is what answers it.
- Pedals 0.1 or 0.35 s late change nothing for careful teams (100 %), and little for full gas (18 and 22 %).

## Pass the Bomb, everybody drives as well as they can (2026-12-29, commit 048f458, 60 rounds of each)
| | 2 players | 3 | 4 | 8 |
|---|---|---|---|---|
| New bombs passed in time, normal | 100 % | 83 % | 76 % | 65 % |
| the same, rush hour | 100 % | 53 % | **40 %** | **20 %** |
| Passes for each bomb, normal / rush hour | 8.6 / 3.0 | 5.9 / 1.5 | 5.0 / 1.3 | 2.9 / 0.6 |
| Length of a round, s, normal / rush hour | 60 / 43 | 118 / 68 | 162 / 104 | 260 / 177 |

- Mark 1: middle of the cells 71 %, but rush hour with eight is 30 points under the mark: **missed there.** (With two the only new bomb comes while both are side by side at the start.)
- Mark 2: every round with four players is over within 5 minutes, kept.
- Mark 5: a bomb car that crashes passes it in 12 of 145 cases (8 %).

### One player who dodges (2026-12-29, commit 048f458, the same roads, 60 rounds of each): how often that player wins
| | 2, normal | 2, rush hour | 3, normal | 3, rush hour | 4, normal | 4, rush hour | 8, normal | 8, rush hour | all |
|---|---|---|---|---|---|---|---|---|---|
| Drives like the others | 47 % | 48 % | 52 % | 32 % | 23 % | 23 % | 7 % | 13 % | 31 % |
| Always stays behind the bomb car | 52 % | 48 % | 43 % | 33 % | 17 % | 20 % | 2 % | 2 % | 27 % |
| **Crashes on purpose just before the hit** | **92 %** | 55 % | **70 %** | 33 % | **57 %** | 32 % | **38 %** | 13 % | **49 %** |

- Mark 3: staying behind does not pay (4 points less), kept.
- Mark 4: crashing on purpose wins 18 points more over all, 32 in normal traffic and 4 in rush hour: **missed, stop and ask.** A runner who has crashed is away and then a ghost, so the bomb car cannot give them the bomb, and it costs them nothing.

### R made stronger (2026-12-29, commit 7a87149, busy and rush hour, 60 rounds of each): new bombs passed in time
| | 3, busy | 4, busy | 8, busy | 3, rush hour | 4, rush hour | 8, rush hour |
|---|---|---|---|---|---|---|
| As it is: 60 m behind, a ghost as after a crash | 66 % | 55 % | 34 % | 53 % | 40 % | 20 % |
| 30 m behind, a ghost for 0.5 s | 83 % | 76 % | 54 % | 55 % | 46 % | 24 % |

- Busy traffic comes inside the mark with every number of players. Rush hour with eight does not: there it is the traffic, not R, that decides.
- The shorter ghost by itself, still 60 m behind, changes nothing (busy 65 / 55 / 34 %, rush hour 52 / 40 / 21 %): it is the 30 m that help.

### With the owner's two decisions of 2026-12-29
R 30 m behind, and whoever crashes up to 30 m in front of the bomb car gets it. Marks 1 to 4 stay as they were written, and are judged once more by the same roads (before the run: rush hour with eight is expected to stay under mark 1, the owner knows).

Commit fca94bd, 60 rounds of each:

| | 2, normal | 3 | 4 | 8 | 2, rush hour | 3 | 4 | 8 |
|---|---|---|---|---|---|---|---|---|
| New bombs passed in time | 100 % | 91 % | 88 % | 71 % | 100 % | 55 % | 51 % | **28 %** |
| That player drives like the others: wins | 45 % | 52 % | 32 % | 20 % | 48 % | 42 % | 30 % | 12 % |
| Always behind | 50 % | 43 % | 22 % | 7 % | 48 % | 35 % | 22 % | 5 % |
| Crashes on purpose | 17 % | 13 % | 7 % | 2 % | 5 % | 0 % | 3 % | 0 % |

- Mark 1: the middle of the eight cells is 80 %, inside. Rush hour with eight stays outside, as expected and as the owner knows.
- Marks 2, 3 and 4 kept: four players take 187 s in the middle, staying behind and crashing on purpose do not pay any more.
- A bomb car that crashed still passes it in 35 of 100 cases in normal traffic (8 before): R from 30 m reaches somebody.

### Rounds without an end (2026-12-29, robots in a real room, commit 8c42963)
Three games with two players, one with three, one with eight: with the timer at its shortest (10 s) the robots hit each other back every 5 to 9 s, and after 150 s (20 to 26 passes) no game was over. With eight players the last two went on like that until the limit of 600 s. These robots never dodge. In the trial, where they do, a bomb has 3 to 9 passes and every round ended. So it is a question to the owner, not a fault of the code: may a round between two who are equally good go on for ever? The robots now stop chasing after 6 passes of one bomb.

After that change (commit c807ec7) all games end: bomb2 76 s, bomb3 131 s without direct links and 142 s with 300 ms, bomb8 332 s. Hits and misses judged again after the reviews (commit 8c42963, 7,200 runs): all marks kept, 3,912 of 3,912 hits over 1 m/s pass the bomb, 0 of 960 near misses do.

### Two Drivers: ten seconds with nobody at the pedals (2026-12-29, three runs in Brave)
The car brakes gently and then stands in its lane until somebody moves up or the wheel gets the pedals. In all three runs with two changes one after the other the traffic hit it there, and that cost a heart. This follows from the rules, so it is a question to the owner.
