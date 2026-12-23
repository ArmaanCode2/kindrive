# Phase 8: sound, and safe to share with everybody

Prepared and built 2026-12-23, not live yet. It replaces the P8 part of `temp/kindrive-plan.md` where the two differ.

## What was built, and where it differs from this plan
| Plan | Built | Why |
|---|---|---|
| Listen first, then into the game | Both at once: the sounds are in the game, and `/sounds.html` plays each of them alone | The owner asked for the whole phase in one go. Every sound is a few lines in `src/sound/synth.ts` and easy to change |
| Each engine in two ways to compare | Only loops made once at the start, blended and pitched | A worklet costs more and is known to crackle; the loops are worked out 25 to 75 times faster than they play |
| Recordings where code sounds poor | None | Nobody has heard them yet |
| Through the room: positions always in pairs | Every position at once, with the head in the same message; pairs only past 50 % of the day (`thrift`) | With pairs all the time, bots with a bad connection saw cars twice as far from their place |
| Past 50 % of the day no relayed friends in new runs | Nobody is left out; see the line above | Kinder |
| The gate watches the day | It counts requests only, not running time and saved rows | Nobody has seen those two numbers yet; the dashboard shows them |
| All direct: one message a second | The same; every 400 ms for somebody whose way to the room is slow (round trip over 300 ms) | A test showed a friend's car jumping 40 m when a direct link broke with 0.6 s each way to the room |
| A Durable Object class of its own for the gate | One more object of the class that exists | A new class needs a migration, and those can stand in the way of a quick way back |
| The real numbers before 8B | Still open: only the owner and friends can get them | The limits work without them |
| Asked again by itself, at most 3 times | The menu asks again when it is opened, at most once a minute | Simpler, and costs less |

## What was there before
| Part of the old P8 list | State |
|---|---|
| Loading screen, graphics check on the first visit | Done in P7 and after |
| First visit at most 20 MB | Done: about 2.2 MB |
| Final cockpit, cars in levels of detail, mirrors by quality | Done |
| Link picture, title, description, icon | Done |
| Horn and a simple crash bang, made in code | Done (`hornAudio.ts`, `impactAudio.ts`) |
| Volume sliders | Drawn; engine and interface are switched off until there is sound |
| Limits against misuse, busy screens, status | Nothing: anyone can make rooms without limit |
| Asset budget check in the build | Nothing |

## What was found while preparing
1. **The free plan carries fewer players than the old plan says.** It counted about 33 billed requests per player and hour. Since P5 every driver also sends 5 positions a second to the room, also when all are connected directly (`ROOM_GAP_MS` in `meshConnection.ts`). 20 messages are billed as 1 request:

   | For each player and hour of driving | Billed requests | Player-hours in a day (100,000) | One full room of 8 |
   |---|---|---|---|
   | All connected directly, before 8B | about 920 | about 110 | about 13 hours |
   | Through the room, before 8B (20 positions and 10 head turns a second) | up to 5,400 | about 18 | about 2.3 hours |
   | All direct, after 8B | about 200 (slow way to the room: 470) | about 210 to 500 | about 27 to 60 hours |
   | Through the room, after 8B | about 3,600, past half of the day 1,800 | about 40 | about 5 hours |

   One friend whose network allows no direct connection puts everybody they cannot reach on the expensive way, in the worst case the whole room. So the truth lies between the rows. This is worked out from the code and Cloudflare's price page; the dashboard shows the real number.
2. **Running time is limited too:** 13,000 GB-s a day are about 28 hours of one room that is never idle. Whether a room with a few messages a second counts as idle in between is not said on Cloudflare's pages. The dashboard shows it after an evening of playing. If it counts as busy all the time, this is the tighter limit: 28 room-hours a day, whatever the number of players. Rows written have a limit as well (100,000 a day); the room saves rarely, but nobody has looked at the number.
3. **Cloudflare's own rate limiter** (`ratelimits`) is finished, but its pages do not say if the free plan has it, it counts for each location apart, and they advise against IP addresses as the key. So the count goes into our own gatekeeper.
4. **Players in one room can find out each other's IP address,** because they are connected directly. Among friends that is fine. With strangers it is not, so there should be no public list of rooms.
5. **Recorded engine sounds:** none with a licence that could be confirmed. OpenGameArt and Kenney do not let programs read their pages. BigSoundBank (CC0) has thunder, rain on a windscreen, glass and a tyre squeal, but its engines only start and stop.
6. **I cannot hear.** Checks can show that a sound plays, how loud it is and which tones are in it, not if it sounds good. That needs the owner's ears.

## Decisions proposed
| Question | Proposal | Why |
|---|---|---|
| Engine sound | Made in code, one character for each car | No download, no licence question. There is a free example to learn from (engine-sound-generator by Antonio-R1, MIT) |
| Thunder, rain, glass | In code first; BigSoundBank's CC0 recordings where that sounds poor, at most 1 MB together | Same reasons |
| Who can join | Only people with the link, as now | See 4 |
| Relay (TURN) | Stays off | Owner's rule: no card |
| Order | Sound first; then a round with friends and the real numbers; then protection; then telling people | Sound helps every player now; protection must be there before strangers |

## 8A: sound
1. **A page to listen to**, not part of the game: three engines with a slider for revs and throttle, tyre squeal, wind, rain. The owner picks and says what is wrong. Nothing goes into the game before that. Each engine in two ways: worked out while driving (AudioWorklet; the example's author had to move it to WebAssembly because it crackled), and loops the same code makes once at the start, which are then blended and pitched and cost almost nothing.
2. One audio system in place of horn and bang on their own: master, engine, effects, interface; a limiter so that nothing hurts the ears; quiet in a pause and in a hidden tab; starts with the first key or click.
3. Our car: engine (revs, throttle, gear changes), tyres (slide), wind and road (speed, wet road), rain on the roof, scraping along the rail. Muffled in the driver's seat, clearer outside.
4. Others: engines of the 3 nearest friends (revs from speed and throttle, which are sent already, so nothing new on the network), traffic rushing past, horns, crashes with glass, by distance and side.
5. Weather: thunder after the lightning, later the further away it struck; the same for everybody.
6. Interface: clicks, the countdown, ready. Hazard lights tick. The Audio section goes live.

**Done when:** the owner likes it; no allocation per frame; at most 1 ms a frame on the page; the sound itself (4 engines and all effects) worked out at least 20 times faster than it plays, measured with an `OfflineAudioContext`; no crackling on the AMD chip on Low with 7 friends; every slider works, also down to silence.

## Between 8A and 8B: the real numbers
Needs no new code, only the owner and friends: 30 minutes with friends on at least 3 networks, one on a phone's hotspot. The lobby shows green (direct) or yellow (through the room) for each. Afterwards the owner reads three numbers in the Cloudflare dashboard under Durable Objects: requests, duration, rows written. They decide how much of 8B is needed.

## 8B: safe to share
1. **Cheaper rooms.** Raises the protocol version.
   - Everybody direct: 5 positions in one message a second.
   - Through the room: the head's direction rides in the car's message, and two positions go together, 10 messages a second (about 50 ms more delay).
   - More than the crash check needs the room's positions: a hit traffic car must be near the last one (`CLAIM_MAX_OFFSET_M`, 60 m; at 50 m/s a position one second old is 50 m off), the distance kept when a driver drops out, what somebody who joins sees first, and the way back when a direct connection breaks. So what is held back goes out before every crash, claim and leave (`held` in `meshConnection.ts` does this for a part of it already).
2. **Gatekeeper:** one object that counts what the rooms used today and saves the count, or it would be lost when the object sleeps. New rooms stop at 85 % of the day, new players at 95 %, running games go on. Past 50 %, new runs are for friends who connect directly; nobody disappears in the middle of a run.
3. **Limits for each visitor** on making and joining rooms, counted by a scrambled form of the address with a key that changes daily, in memory only: never stored, logged or shown. In the Worker, before the gatekeeper: a refused request to an object costs as much as an accepted one.
4. **Clear messages:** full for today with a countdown to the reset (05:30 in India), busy, room full, old version. Asked for at most 3 times by itself, a minute or more apart.
5. `/api/status` for the menu, kept for 30 seconds.
6. One sentence in the lobby and the README: players in a room are connected directly, so share the link only with people you trust.

**Not possible for free:** stopping somebody who floods the site on purpose. It costs nothing, but the game can be closed until the reset.

**Done when:** tests push the count past 50, 85 and 95 % and see the right screens; a flood from one address does not lock out others; 7 bots drive with the new messages, direct and through the room, with crashes, hits, drop-outs and late joiners; the dashboard shows the lower number.

## 8C: before telling people
1. A check in the build that fails when files or models get too big.
2. Firefox and Safari: Firefox is not on the owner's PC, and no browser is downloaded for tests. A friend plays a round.
3. A weak laptop, and 8 people at once for 30 minutes.
4. Section 9 of the plan once, then the deploy when the owner says so.

## Left out
A public list of rooms, matchmaking, chat, accounts, music, phones.

## Risks
| If this is wrong | Then |
|---|---|
| Engines made in code sound good enough | Look for recorded loops together: the owner opens the pages that keep programs out and saves the files |
| Rooms count as idle between messages | 28 room-hours a day are the limit; send less often, or the busy screen comes earlier |
| Most pairs connect directly | More goes through the room, and the day is over sooner. Only a round with friends on other networks shows it |

Sources: Cloudflare [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [limits](https://developers.cloudflare.com/workers/platform/limits/), [rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/), [static files](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/); [BigSoundBank licence](https://bigsoundbank.com/licenses.html); [engine sound generator](https://github.com/SpudzzDev/en).
