# Phase 8: sound, and safe to share with everybody

Prepared 2026-12-23. Nothing of it is built. It replaces the P8 part of `temp/kindrive-plan.md` where the two differ.

## What is there already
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

   | Per player and hour of driving | Billed requests | Player-hours in a day (100,000) |
   |---|---|---|
   | All connected directly, as it is now | about 920 | about 110 |
   | Through the room (20 positions, and head turns 10 times a second) | up to 5,400 | about 18 |
   | All direct, 5 positions in one message a second (8B, step 1) | about 200 | about 500 |

   This is worked out from the code and Cloudflare's price page. The dashboard shows the real number.
2. **Running time is limited too:** 13,000 GB-s a day are about 28 hours of one room that is never idle. Whether a room with a few messages a second counts as idle in between is not said on Cloudflare's pages. The dashboard shows it after an evening of playing. If it counts as busy all the time, this is the tighter limit: 28 room-hours a day, whatever the number of players.
3. **Cloudflare's own rate limiter** (`ratelimits`) is finished, but its pages do not say if the free plan has it, it counts for each location apart, and they advise against IP addresses as the key. So the count goes into our own gatekeeper.
4. **Players in one room can find out each other's IP address,** because they are connected directly. Among friends that is fine. With strangers it is not, so there should be no public list of rooms.
5. **Recorded engine sounds:** none with a licence that could be confirmed. OpenGameArt and Kenney do not let programs read their pages. BigSoundBank (CC0) has thunder, rain on a windscreen, glass and a tyre squeal, but its engines only start and stop.
6. **I cannot hear.** Checks can show that a sound plays, how loud it is and which tones are in it, not if it sounds good. That needs the owner's ears.

## Decisions proposed
| Question | Proposal | Why |
|---|---|---|
| Engine sound | Worked out in code, in an AudioWorklet, one character for each car | No download, no licence question, follows revs and throttle without steps. There is a free example to learn from (engine-sound-generator by Antonio-R1, MIT) |
| Thunder, rain, glass | In code first; BigSoundBank's CC0 recordings where that sounds poor, at most 1 MB together | Same reasons |
| Who can join | Only people with the link, as now | See 4 |
| Relay (TURN) | Stays off | Owner's rule: no card |
| Order | Sound first, then protection, then telling people | Sound helps every player now; protection must be there before strangers |

## 8A: sound
1. **A page to listen to**, not part of the game: three engines with a slider for revs and throttle, tyre squeal, wind, rain. The owner picks and says what is wrong. Nothing goes into the game before that.
2. One audio system in place of horn and bang on their own: master, engine, effects, interface; a limiter so that nothing hurts the ears; quiet in a pause and in a hidden tab; starts with the first key or click.
3. Our car: engine (revs, throttle, gear changes), tyres (slide), wind and road (speed, wet road), rain on the roof, scraping along the rail. Muffled in the driver's seat, clearer outside.
4. Others: engines of the 3 nearest friends (revs from speed and throttle, which are sent already, so nothing new on the network), traffic rushing past, horns, crashes with glass, by distance and side.
5. Weather: thunder after the lightning, later the further away it struck; the same for everybody.
6. Interface: clicks, the countdown, ready. Hazard lights tick. The Audio section goes live.

**Done when:** the owner likes it; no allocation per frame; at most 1 ms a frame on the page and no crackling on the AMD chip on Low with 7 friends; every slider works, also down to silence.

## 8B: safe to share
1. **Cheaper rooms:** 5 positions in one message a second while everybody is direct. The crash check needs the positions of the last half second: they come along with the crash report. Raises the protocol version.
2. **Gatekeeper:** one object that counts what the rooms used today. New rooms stop at 85 % of the day, new players at 95 %, running games go on. The way through the room (20 a second) stops past 50 %.
3. **Limits for each visitor** on making and joining rooms, counted by a scrambled form of the address with a key that changes daily, in memory only: never stored, logged or shown.
4. **Clear messages:** full for today with a countdown to the reset (05:30 in India), busy, room full, old version. Asked for at most 3 times by itself, a minute or more apart.
5. `/api/status` for the menu, kept for 30 seconds.
6. One sentence in the lobby and the README: players in a room are connected directly, so share the link only with people you trust.

**Not possible for free:** stopping somebody who floods the site on purpose. It costs nothing, but the game can be closed until the reset.

**Done when:** tests push the count past 50, 85 and 95 % and see the right screens; a flood from one address does not lock out others; 7 bots drive with the new messages; the dashboard shows the lower number.

## 8C: before telling people
1. A check in the build that fails when files or models get too big.
2. Firefox and Safari: Firefox is not on the owner's PC, and no browser is downloaded for tests. A friend plays a round.
3. Played for real: 8 people on at least 3 networks, one on a phone's hotspot; 30 minutes; a weak laptop.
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
