# How Pass the Bomb and Two Drivers are built

The owner's rules are in `handoff-two-modes.md`, section 2, and are not repeated here. This is where they live in the code, and every field and message of both, so that the two branches do not fight over the same lines. Marks of the trials: `two-modes-marks.md`.

## Shared groundwork (on `main`, before the branches)
| What | How |
|---|---|
| Modes | `'bomb'`, `'duo'` at the end of `MODES`. `LENGTHS`: bomb none, duo 3, 5 (usual), 10 km: gates that exist, so the road stays as it is |
| Teams | `hasTeams(mode)` in `race.ts` (Co-pilot and Two Drivers) instead of `'copilot'` wherever the question is who sits where: `room.ts`, `multiplayer.ts`, `lobby*.ts`, `modePicker.ts`. `TeamCar` in `copilot.ts` (`slot`, `hits`, `alone`, `crew`); `BlindCar` is one with a `peek`. `teamCars(play)`: `play.blind` or `play.duo` |
| Switches | Bomb: cars always bump, everybody always comes back; both come from the mode (`bumpsIn`, `endlessOf`), what the leader had set for other modes stays, and the lobby shows no switch for them. Duo: as Co-pilot (hearts, or endless respawns if the leader wants) |
| Traffic | What the leader picks, in both; amount as in a race |
| Protocol 23 | see below. An older page cannot join (as with every version) |
| Party night | race, last, chase, Co-pilot, bomb, duo (3 km). Between the two team modes lies one without teams |

### What is new on the wire
| Where | Field | Meaning |
|---|---|---|
| `Play` | `bomb?: BombState` | `game/bomb.ts`: drivers at the start, bombs, passes, the last five holders with run times, when the next is drawn, who won |
| `Play` | `duo?: TeamCar[]` | the teams of Two Drivers |
| page to room | `{ t: 'hit', car, runMs, push, near? }` | my car and that one touched (`Hit` in `bomb.ts`); limited like introductions, by a rate of its own (6 a second) |
| page to room | `{ t: 'catchUp' }` | R, as for the police |
| `ComeBack` | `far` and `with` | a leap; `with`: behind whom. In this mode 60 m behind |
| page to room, page to page | binary, 8 bytes: type 7, flags (1: handbrake), u16 number, u16 run id, u8 gas, u8 brake | the pedals. Over the link on `state`; through the room only while there is no link, passed on to the driver alone |
| `crash` and its event | `did?: { gas, brake, wheel }` | Two Drivers: what the car was told a quarter of a second before the crash, in per cent (wheel: left is positive) |
| `RunOutcome` | `'bombed'` | the bomb went off in their car |
| `RunResult` | `passes?`, `held?`, `by?` | bomb: hits that passed it on, the longest time with it (ms), who gave them the one that went off (-1: drawn) |

## Pass the Bomb
### In the room (`server/bombRules.ts` as far as it can stand by itself, called from `room.ts`)
- **State** is `play.bomb`, changed only by `draw`, `pass`, `endHold`. Saved at once with every change, so a room that slept has the same bomb. Deadlines are run times, worked out anew after a wake. None is an alarm: whoever drives sends places all the time, and pages send theirs right after each deadline (as `tellCut` does), so the room looks in time.
- **Draw.** Half a second before its time (`DRAW_LEAD_MS`), so that every page shows it at the same moment. By chance among the drivers still in it whose tab is not hidden (nobody like that: all of them). A car that lies there after a crash counts, too: crashing is no way out.
- **Hit.** `HitJudge` and `HitPlaces` (places of all cars with their run times, from the frames). The one who was hit is believed at once if the places do not have the two more than 10 m apart; the bomb car alone waits 0.4 s and needs a push of 1 m/s and places within 1.5 m. Both must have been on the road at that moment: a crash does not undo a hit before it.
- **Zero.** The bang comes when every driver who is here has sent a place from 120 ms after zero or later (then no older hit is on its way: the room's line keeps its order), at the latest 700 ms after zero. Usually about 0.2 s. `end` of the hold is the room's run time then; the result has zero.
- **The bang.** The holder's page sees `bang` and wrecks its own car (`Simulation.blowUp`: thrown up, everybody out), which reports a crash like any other; the room knows that this one does not come back: `goOut('bombed')`, riders become watchers. No report within 1.2 s (page gone, tab hidden): the room writes the crash itself from the last place. If the car lies there after a crash already, there is no second one: it is out, and the bang is shown at the wreck.
- **Leaving with the bomb** ends that hold without a bang, and that player is out as anybody who leaves; next draw 5 s later. A holder whose line is down has 15 s like everybody, and the clock runs on.
- **R.** `leapBehind` with the places of now; the leap is the police's (`goBack`, 1.5 s, seen driving on until then), `with` says behind whom. No pause between two. Its first place back there is taken wherever it is: in this mode the room believes places (there is no distance to win).
- **End.** One left: `won`, 6 s to roll out. The last two gone together: whoever lasted longer. Fewer than two at the start: a plain drive, no bomb.
- **Results.** Winner, then whoever went out later. With passes, longest time, from whom.

### On the page
- `tuneOf`: police for whoever has the bomb at our time, runner for all others; changed without the ghost (`retune(tune, false)`).
- `Friend.through`: that pair drives through each other for 3 s (`noHitBack`); both pages work it out from the same run times. After it a car becomes solid only where there is room, as today, so whoever is inside the other then does not get thrown.
- **Reporting.** Every new touch of our car (`StandIn.touches`), when its push is over 1 m/s or after 100 ms, from 0.3 m/s on. No link to that friend: less than 1 m between the cars for 0.3 s gives `near`.
- Within 60 m of the bomb car (both sides) places go to the room five times a second.
- **Everything one sees and hears loads with the mode:** `src/render/bombScene.ts` (bomb, fuse, spark, flight, bang), `src/ui/bombView.ts` with `bomb.css` (sign on top), `src/game/bombNews.ts` (words, sounds). One `import()` each, as `chaseScene`.
- Everything is worked out for a run time: where the bomb is, how far its flight is, how fast it ticks. A driver asks for now, a rider for the time of their picture. News that come late start the flight late but never let it jump: a flight begun late is shown faster and ends on time or 0.25 s after it was heard of at the latest.

## Two Drivers
- `play.duo`: teams as in Co-pilot. The one who steers is the `driver`; seat 1 has the pedals; seats 2 and 3 ride.
- **Pedals.** `src/net/pedalFrames.ts` (8 bytes), sent by seat 1 when something changes (at most every 25 ms) and else 20 times a second over the link; without a link through the room 10 times a second at most. The driver's page takes them only from the front seat of its own car, of this run. `PedalsIn` holds them 0.25 s, then no gas and a gentle brake.
- **Whoever steers** has no pedals (their keys say so, once), automatic gears, ABS and traction control whatever their settings say. The handbrake belongs to the pedals.
- **Nobody at the pedals.** Away for 10 s or gone: whoever sits in the back moves up; nobody there: the driver gets the pedals, too, and drives on, but the team no longer has a place (`alone`: at the gate the result says so and it ranks behind the others).
- **View.** `seatOnly` for everybody in the car, the front seat too.
- **Hits.** Hearts, 5 s, last call and best time as in Co-pilot, all from the shared functions.
- **At once on the pedal player's page:** pedals on the screen and the engine's note follow their own foot; the car follows a little later.
- **`did`** gives everybody in the car the same two lines after a crash.
- **"Still there?"** counts the keys of both: pedals that change count as somebody at the wheel.
- **Alone in the room:** a plain drive to the gate.
- Loads with the mode: `src/ui/duoView.ts` with `duo.css`, `src/game/duoNews.ts`.

## What stays as it is
The five old modes: no field they read changes its meaning, `retune` keeps its ghost for them, and no code of the new ones runs when `play.bomb` and `play.duo` are absent.

# Repairs after the first review (checked in the code)
These win over what is written above.

| # | What | Do this |
|---|---|---|
| 1 | A hit of long ago could be reported and believed from anywhere, as the room keeps places for 2 to 8 s only | The room takes a `hit` only for a run time of the last 1.5 s. A place that is not known yet is asked for again, for whoever was hit, too; still not known at the end: believed only from the one who was hit |
| 2 | After a wake the room does not know how big the cars are | `HitPlaces.size()` from `run.cars` after a wake as well as at the start |
| 3 | The bang could come while a hit from before zero still waits in the judge | No bang while `HitJudge.due()` is set, at most `HIT_WAIT_MS` + 400 ms after that report |
| 4 | `hit` shared its allowance with all other controls and could be dropped | Its own limiter (6 a second) before the common one, as `signal` has. `sendControl` in meshConnection sends the held places first, as for a crash |
| 5 | `BumpCars` starts a new sum with each touch: read afterwards, the push of the last one is gone | Hand each touch on when it ends or after 100 ms, from inside `BumpCars` |
| 6 | A bomb car that is upside down or leaping at zero sends no places: 700 ms of waiting for nothing, and its crash was refused | Do not wait for a car with a `back` still to come. The room ends it by itself then, at `p.lastZ` |
| 7 | Between the bang and the report of the blown-up car (1.2 s) that player could come back, win, leave as `left`, or be drawn again after a wake | One function says who is blown up and still on the road (last hold has `bang`, no outcome yet). They are no driver any more for winner, draw, leap and comeback, and whatever ends them is `bombed`, at `zero`, `by` the giver. Zero is looked at before the grace of a lost connection |
| 8 | The last one left may still hold the bomb | End the hold without a bang and clear `next` |
| 9 | A wake after `next`: a bomb with half its time gone | Drawn from now on, never in the past |
| 10 | Only five holds are kept: passes and the longest hold of a player got lost | Counted in the player's record, cleared at each start |
| 11 | R put cars 20 m behind and 162 km/h fast at most | Here 60 m behind and as fast as the one ahead. Whoever it was meant for crashes meanwhile: the nearest one, at once |
| 12 | Two who drive through each other in the 3 s would pass it back in the first moment after | The time spent near each other counts from the end of those 3 s |
| 13 | Two Drivers: a pedal player with a hidden page stays connected and the car would brake for ever | Hidden for 10 s is gone, as a lost connection is; Co-pilot stays as it is |
| 14 | Two Drivers: back again after the steerer has got the pedals, both would press them | Pedals count only while the team is not `alone`, in the room and on the page. New link: `PedalsIn.clear()` |
| 15 | Pedals through the room come 10 times a second: 250 ms without news is only two of them | Try it with a slow line; through the room 400 ms before the car brakes |
| 16 | Taps of Co-pilot reach Two Drivers over a direct link; the crash that goes there has no `did` | Taps only with `play.blind`; `did` goes along |

## From the second reader (the same review by Claude; what both found stands above)
| # | What | Do this |
|---|---|---|
| 17 | Hiding the page for a moment makes a runner a ghost for 3 to 8 s, and out of the draw if done at the right time | The draw leaves out only who has been hidden for 3 s or more. What a runner gets for a flick, or for a crash on purpose, right before the hit: **the owner is asked**, build nothing for it yet |
| 18 | Party night: with 2 or 3 players there is one team, the room counted one driver after it and went back to the race | Repaired in the room (`before.role`); test with 2 and 3 players over all six rounds when the list is made longer |
| 19 | Zero while R is on its way: the car blew up and then came back whole | No R from zero on. A leap under way at the bang ends there, at the last place that was passed on; the page does not come back once its hold has `bang` |
| 20 | `with` puts the car into the runner's lane whether there is room or not | Here `placeBack`. The page takes the nearest visible car when it lands if the first one is gone |
| 21 | A hit the judge still thinks about when the hold ends | Before every `endHold`: `late(b, Infinity, gap)` once |
| 22 | Places at zero: sent at the moment itself they do not count, and a car far away sends once a second only | Every driver's page sends one at zero + 120 ms, and one 0.5 s before a draw |
| 23 | A hard hit wrecks both, and the claim needs the places from before | `HitPlaces.clear` at the first place of the new life, never in `down()` |
| 24 | The timer is at zero, and before the bang the last runner leaves: the holder "won" | A bang that is due is worked out before anybody goes out (as `cutFirst`), in `expire` as well |
| 25 | The bomb car lies there at zero: its wreck vanished when its comeback would have been | `endCrashes` leaves out a car whose last hold has `bang` |
| 26 | The holder's page is known to be gone, and the car stood whole for 1.2 s after the bang | Paused or not connected at the bang: the room writes the crash in the same step |
| 27 | `Friend.through` stays from run to run | Set anew in every step, as `inRun` and `direct` are |

R: after the leap the bomb car is a ghost for 0.5 s only (then until nobody is in it), instead of the 3 to 8 s after a crash: its timer runs on and it can hit nobody before. `Simulation.comeBack(..., 500)`.

## Decided by the owner on 2026-12-29, after the trials
- R puts the bomb car 30 m behind the nearest player (`LEAP_BEHIND_M`), not 60.
- A runner who crashes or hides the page with the bomb car 0 to 30 m behind them gets the bomb: a pass like any other, decided by the room alone. Not while the bomb car lies there or leaps, not within the 3 s without hitting back, not after zero. A lost connection is not hiding the page. (This answers number 17.)

# The review of both finished modes (2026-12-29), each finding checked in the code
Read by Claude and by Gemini, neither of them seeing the other's answer.

| # | Finding | Who | True? | Done |
|---|---|---|---|---|
| 1 | Whoever crashes in front of a bomb car on a slow line gets away: its place is not known yet, and the room looked only once | both | yes | The room looks again for up to 0.8 s |
| 2 | Away or hidden just before the start: the pedals are gone for the whole run | Claude | yes | The 10 s begin with the start |
| 3 | A team that "does not count" could win by losing its hearts further on | Claude | yes | It has no place, however it ends |
| 4 | The card in the lobby says a crash only costs time; "You crashed" after the bang | Claude | yes | Both say what is true |
| 5 | R puts the bomb car 96 m further back where there is no room at 30 m | Claude | yes, in about 3 of 100 cases in normal traffic | Small steps: about 16 m further back |
| 6 | The car brakes by itself, and the sign and the card name the pedal player | Claude | yes | "Nobody at the pedals", and no pedal in the card |
| 7 | "I am here again" can be dropped, and the pedals go to somebody else | Claude | yes, rare | Never dropped |
| 8 | A room that wakes up late lets somebody win who was away too long before zero | Gemini | yes, very rare | They go out first |
| 9 | A bomb car that would be back just after zero came back whole for a moment and blew up twice | Gemini | yes | It waits for the word of the room |
| 10 | Leaving in the middle of Two Drivers leaves its sign on the menu | Gemini | yes | All of it goes |
| 11 | A changed game can say that its car is beside somebody and pass the bomb | Gemini | yes | Left as it is: friends are believed about their own car here, as with their crashes; checking each step would refuse honest cars after a leap or a gap in the line |
| 12 | Watching from inside a car that blows up: the fire stays behind the wreck | Gemini | yes | It goes along |
| 13 | A wreck ahead counts as somebody to hit in the sign, though R works | Gemini | yes | Wrecks are left out |
| 14 | "0 are left" after the last bang | Gemini | yes | "One is left" |
| 15 | The results name the first pedal player, not the one who moved up | Gemini | yes | The last one |
| 16 | Whoever rides in a car with one driver left is told they will move up | Gemini | yes | Says what is true |
| 17 | "had it for 0 s at most" | Gemini | yes | At least 1 s |

## The review of these repairs (the same day, the same two readers)
Neither found a way for a round to end twice, never, or with a wrong winner, nor anything that changed in the older modes. All of this was checked in the code:

| # | Finding | Who | True? | Done |
|---|---|---|---|---|
| 1 | A car that lay there at zero comes back after 2 s if the news of the bang take longer | Gemini | yes, rare | It waits for the room, however long that takes |
| 2 | A crash after zero whose place is not known yet holds the bang up for 0.8 s | Gemini | yes | Only what can count is waited for |
| 3 | Hiding in front of a bomb car on a slow line: looked at with an old place | Gemini | yes | By the newest place of whoever hides, and asked again |
| 4 | A bomb car that was to come back just before zero but is hidden is gone without a wreck | Gemini | yes | It blows up where it lay |
| 5 | Somebody's grace that ends in the middle of a bomb cut the wait for a hit short | Gemini | yes | Only after zero |
| 6 | Watching from inside a wreck that was never drawn before: no fire | Gemini | yes, rare | Repaired |
| 7 | The sign still counted hidden pages as somebody to hit | Claude | yes | Left out, as the room does |
| 8 | Five bombs later the wreck of a car that lay there at zero was cleared away | Claude | yes | It stays for the whole run |
| 9 | A bomb car due back just after zero was waited for: the bang came 0.5 s late | Claude | yes | Not waited for |
| 10 | Passengers of a car that blew up read "You crashed" | Claude | yes | "The bomb went off" |
| 11 | Only whoever steers reads "Nobody at the pedals" | both | yes | Meant so: only their page knows it at once. After 10 s everybody reads who has the pedals |
| 12 | "I am here again" can still be dropped after 20 messages in a second | Gemini | yes | Left: no page sends that many |

# Two more rules and the words on the screen (the owner, 2026-12-29, after the first report)

- **Pass the Bomb: 10 minutes at most** (`ROUND_MS`). No timer runs past it, and no bomb is drawn that could not run 10 s. Whoever is still in then wins, all of them: `BombState.tied` has a bit for each, `won` is the first. At 9:00 everybody reads "One minute left".
- **Two Drivers: somebody gone for 10 s stops the game for all teams.** Gone: no connection (whoever plays), or in front a hidden page. The time counts from the start at the earliest. `Play.stop` says who and when; `firstGone` and `watchTeams` in `server/room.ts` decide it. Outcome `stopped`, with `by`: no place, no win; a team that is through keeps both, one out of hearts waits for nobody. Leaving the car, the front seat or the room stops it at once. So nobody moves up any more, and nobody drives alone: rows 2, 3, 6, 15 and 16 of the first review are about rules that are gone.
- **The words while one drives, in every mode:** no boxes. White letters with a dark edge on a soft dark back (`--on-road`, `--back` in `src/style.css`), one line at the top for what counts, one for news, the corners for the team and the players. Amber: news, or you. Red: danger. News say only what the line above does not. Measured with `temp/tools/words.mjs`: 4 to 8 % of the picture instead of 9 to 12. In a window of 1280 x 720 the first two lines end at about 13 % of the height; a third one (police chase, Co-pilot, after a crash) at about 19 %, with the longest names at 26 %: in the sky, over the road only for whoever sits low.

# The final review (2026-12-29, on f96dd4f3): Claude Opus 5.6 xhigh and Gemini Helium xhigh, both modes as a whole

| Finding | Who | True? | Done |
|---|---|---|---|
| Two Drivers: "is gone: 0 s" stays although the driver is back; a driver who falls silent is not announced | both | yes | `carState` and `checkSilence` look again |
| A pedal player or passenger whose line dies without closing is never gone | Claude | yes | pages ping every 2 s in this mode (`PING_DUO_MS`), 5 s without a word counts as gone since the last one (`saidAt`). Not for a hidden page in the back |
| Whoever left the back seat to watch, and later the room, stops the game | Claude | yes | taken out of `crew` when their place is freed |
| The run menu does not say that leaving ends the game for all | Claude | yes | says so, and asks whoever has the pedals first |
| Lines at the top lie on the list of players, or on each other when there are three | both | yes | one column (`#top`), measured with `temp/tools/lines.mjs` in eleven windows |
| The first message of Co-pilot lies on the countdown | Claude | yes | the countdown stands below three lines |
| A stopped game gives places in the results | Claude | yes | a dash |
| A bomb drawn late (the room slept) past 9:50 has less than 10 s, or none | Gemini | yes | `timeUp` also looks at the clock |
| Hiding in front of a bomb car whose places come late can save somebody | Gemini | in the code yes; the test for it also passes without the repair | asks for the moment of the last place |
| The wreck of somebody long out vanishes for whoever comes later | Gemini | yes | skipped for whoever has no car |
| After a long sleep the wrong team is named as gone | Gemini | yes | the time they were lost counts |
| Points for a close pass float high up inside the car | Gemini | yes | the hidden dial takes no room |
| Nothing on the screen names R any more | Gemini | yes, on purpose | it stands in the run menu; the comment was wrong |
| A hit written in another order gets round its limit | Gemini | yes | not heard |
| An empty name when a winner, or whoever was gone, has left | Gemini | yes | "somebody who has left", "Stopped: somebody left" |

## The reading of these repairs, by both (on 021d9ed6)

| Finding | Who | True? | Done |
|---|---|---|---|
| A newcomer who gets the place of a driver who is out: `settle` calls itself for ever, and the room answers nobody | Claude | yes, shown by a test | `firstGone` skips a team whose car nobody drives any more |
| Whoever looked away in the back with a page that slept ends the game by coming back | both | yes | `said` comes before what they say is looked at |
| Giving up the pedals for a back seat of the same car does not end the game, though the question says so | both | yes | the front seat counts, not only the car |
| The question can be missing, or come in another mode: the buttons outlive a run | both | yes | looked at when it is clicked |
| The question for whoever is alone, came later, or is through | both | yes | only for those in the `crew` of a team on the road |
| A word in the countdown takes away the five seconds after the start | Gemini | yes | `saidAt` only goes forward |
| A room that restarts forgets whom it waits for | Gemini | yes | taken from `play.stop` |
| A single winner who has left has no name | Gemini | yes | "Somebody who has left wins" |
| Hiding the page right after four other presses in two seconds is not heard | Gemini | yes, very rare | left |

These last repairs were tested, but read by nobody else. Left: in windows as narrow as a phone the list still touches other words, and in one of 640 x 480 the countdown touches the third line.
