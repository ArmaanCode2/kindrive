# KinDrive

KinDrive is a co-op driving game that runs in the browser. You and up to seven friends join a room with a code or a link, everyone drives their own car, and you all share the same highway traffic. A run only restarts when every player in the room presses restart.

It is built to run on ordinary laptops without a dedicated graphics card. On an Intel UHD 620 class laptop it aims for 30 fps at 720p, and on faster machines for 60 fps.

## Status

The game is being built in phases. Each phase ends with something you can play.

| Phase | What it adds | State |
|---|---|---|
| 1 | Solo driving in traffic: car physics, highway, traffic, three cameras, quality tiers | Done |
| 2 | Friends online, each in their own car: rooms, lobby, shared start, restart rule | Done |
| 3 | Passenger seats, spectating, and a settings dialog (graphics, controls, camera, audio) | Done |
| 4 | Crashes: drivers and passengers thrown out as ragdolls, run rules | Done |
| 5 | Direct connections between players, for the lowest lag | Done |
| 6 | Realistic driving physics, three cars, driving aids, and better ragdolls | Done |
| 7 | Graphics and weather: day and night, rain, storms, fog, wet roads, real car models, a landscape | Done |
| 7C | A big step in looks and feel: detailed cars and cabin, a road with bends, five landscapes, traffic that changes lanes, livelier driving, crashes worth watching | Done |
| 8 | Sound for everything, rooms that cost far less of the free plan, and limits so that the link can be shared | Built, being tried out |

## Run it on your computer

You need Node.js 24 (it is tested on 24.16) and a browser with WebGL 2. The game is tested in Brave; Chrome and Edge use the same engine. Firefox and Safari have not been tested yet.

```
npm install
npm run dev
```

Open http://127.0.0.1:5173 and pick **Solo drive**. To skip the menu, open http://127.0.0.1:5173/?solo.

### Multiplayer on your computer

Multiplayer needs the room server as well. Start it in a second terminal:

```
npm run server:dev
```

This runs the Cloudflare server locally on port 8787 with `wrangler dev`. No Cloudflare account is needed for this. The game's dev server forwards `/api` and `/ws` to it.

Then open http://127.0.0.1:5173, enter a nickname and pick **Create room**. Copy the room link and open it in a new tab or another browser to join as a second player. Use a new tab, not "Duplicate tab": a duplicated tab copies the player id and takes over the first tab's seat.

## Controls

| Action | Keyboard and mouse | Gamepad |
|---|---|---|
| Throttle | W or Up | Right trigger |
| Brake and reverse | S or Down | Left trigger |
| Steer | A and D, or Left and Right | Left stick |
| Handbrake | Space | A |
| Shift down or up (manual gearbox) | Q or E | Left or right shoulder button |
| Change camera | C | Y |
| Police chase: boost or spikes | F | X |
| Co-pilot: wipe the glass (driver), taps (guide) | P, arrow keys | Y, cross |
| Restart (solo) or vote to restart (room); police: back to the chase; bomb car: back to the others | R | Back |
| Look around | Hold the right mouse button and move | Right stick |
| Performance stats | F3 | |
| Change quality tier | F4 | |

There are four cameras: low and close behind the car, chase, cockpit and wide. While you watch friends, C also goes to a fifth: it stands beside the road ahead of the car, turns with it as it comes past, and waits at the next place. When the car stands still it is shown from behind. A run started from the menu or the lobby begins with a move from the car on show into your view; steer or press the gas and you are there at once. **Camera movement** in the settings sets how much the camera shakes, leans and sways, down to none.

Outside the car a round dial shows the revs with a needle, the gear in its middle (the ring lights up when it is time for the next one), TCR and ABS (white while they hold a wheel, struck out when you have switched them off), the speed, and how far you have come. Inside, the car's own instruments do that.

While you drive, everything else you may want to read stands at the top: one line for what counts right now (place and way, or the bomb), and below it one line of news. The road stays free. Points for close passes appear over the dial. The most important keys are shown for ten seconds at the start of a drive; the settings (**Controls**) list them all.

## Points and records

Pass another car with less than a metre between you, at 60 km/h or more and faster than it, and you get points: more the closer and the faster. The next close pass within six seconds counts double, the one after it three times, up to five times. A hard hit ends the row.

Stay close behind another car, best a truck or a friend, and you are in its slipstream: the speed turns light blue, there is less drag, and you gain on it. Pull out and pass before it fades. The grooves beside the lanes tell you by sound (and through a gamepad that vibrates) that you leave your lane, and tyres start to sing before they slide.

Your furthest solo drive and your most points are kept in your browser, shown in the menu and after a crash. In a room everyone sees their own points; the results are ranked by distance.

## Race mode

In a room the leader can switch from **Cruise** to a **Race** of 5, 10 or 20 km. Everybody drives to the same finish gate; signs stand 1 km and 500 m before it.

- At the top you see your place, the way left and the time. The list at the side is in the order of places, with the gap to each friend.
- Whoever starts further back has a slightly longer way. The time that counts is worked out for the race's length, so the starting place does not matter.
- A crash puts you out, unless the leader switched on [endless respawns](#endless-respawns): then it costs you about ten seconds. In a **strict** race a touch of the traffic puts you out as well.
- The race ends when everybody is in or out, at the latest a minute after the winner. Those who came in rank by time, the others by how far they came.
- **Rematch** on the results gets you ready for the same race on another road.

## Last one out

A mode for 3 to 8 drivers (it works with 2). After a minute the car in last place goes out, then another one every 30 seconds, or every 45 with four or three cars left. The last car still driving wins.

- What you see on the road counts: whoever is furthest back is last. The clock at the top says when the next cut comes, and how much room you have.
- When you are last, the edges of the picture turn red and a sign tells you whom to pass.
- A crash puts you out too. A car that stands still, or whose driver lost the connection, is soon in last place. Of the last two, whoever is not connected at the cut loses.
- The traffic gets dense much sooner than in a cruise (with Rush hour it is as dense as it gets from the start), and the weather gets worse the longer it lasts, from a clear sky to rain and then a storm, unless the leader picked one.
- With two cars left there is a last half minute.

## Police chase

For 3 to 8 drivers (it works with 2). One of you is the police, two with five or more; the room picks, and everybody has their turn before anybody has a second one. The others start 10 seconds earlier and try to reach the gate, 5, 10 or 20 km away.

- A police car that stays right behind you for 8 seconds, within 30 m and about one lane, turns you into police too. The sign on your screen counts the seconds. Shake them off for a second and the clock starts over. Another police car may take over the clock. In heavy traffic and rush hour they count from 50 m behind you, and it takes three seconds to shake them off.
- Only a police car can make you police. Whoever joins them drives on from where they are, in a faster car, and can catch nobody for the first 3 seconds.
- A crash costs you time and nothing else: [endless respawns](#endless-respawns) are on here, for both sides. Runners stay runners. But a crash is no way out: the clock waits where it stood and goes on if police are behind you again within 15 seconds, and while all of them are ahead of you that time does not run out. Police who were right behind you when you crashed can come back with you, 20 m behind: their sign says so, and the key is R (gamepad: Back). With the switch off, a runner who crashes is out; the police always come back.
- Underneath all runners drive the same car, whatever it looks like, and the police a faster one: 275 instead of 239 km/h, nearly half as much engine again, and more grip and brakes. Bumping is on to begin with; the leader can switch it off.
- A police car that has overtaken everybody reads who is next behind it and how far away: let them pass. It sees the name and the distance over the runner it is after, hears on the radio when a colleague is right behind somebody, and may come back to the others with R when it is far behind (400 m; on full roads 200 m).
- **Boost** for runners: every close pass fills a third of a bar, passes in a row more. When it is full, F (gamepad: X) gives 4 seconds of a much stronger engine. Whoever slips away when more than half of the clock had run off gets a full bar at once.
- **Spikes** for the police: from 45 seconds after the start on, once a minute, F lays a strip 500 m ahead of the runner in front, on their lane. Everybody is told where it lies. Whoever drives over it, police too, has less grip and no pull over 150 km/h for 4 seconds.
- When half of the runners are caught, a **helicopter** follows whoever is in front (with two or more runners at the start).
- If all police leave the game, the runner furthest back takes over: there would be no chase without them.
- It ends when nobody is left to catch, or when the time is up (40 seconds per kilometre). Everybody who got away wins; if nobody did, the police who began win, and so does everybody who was caught and then caught somebody else.

## Co-pilot

For 2 to 8 people who can talk to each other. The driver sits behind fogged windows and mirrors and sees only the inside of the car; the friend in the front seat sees everything and says where to go. First team at the gate after 3, 5 or 10 km wins.

- **Make teams** in the lobby seats everybody, and whoever would drive alone gets a team at the start. A third one sits in the back. After each round the seats move on by one, so everybody drives.
- The guide has road notes (the next bends, how sharp, how far) and can look from any camera. The arrow keys (gamepad: the cross) tap the driver on the shoulder: left, right, faster, brake.
- A hard hit costs one of three hearts and 5 seconds. No car is faster than 200 km/h, and the traffic is light.
- P (gamepad: Y) wipes the glass for a moment, once in a run, and costs 5 seconds.
- With [endless respawns](#endless-respawns) hearts do not run out; a hit still costs its 5 seconds. The best time kept in your browser is one with fewer than three hits.
- If the guide leaves, whoever sits in the back moves up. With nobody left to guide the windows clear, and the run no longer counts.
- The leader can pick thin fog (blurred shapes) or thick fog (not even light and dark), and switch the taps off. With one team alone your best time for each length is kept in your browser.

## Pass the Bomb

For 2 to 8 drivers. Five seconds after the start one of you, picked at random, has a bomb on the roof. Hit another car and it is theirs. When the time is up it goes off, and whoever has it is out. The last one left wins.

- The timer starts at 30 seconds, at 20 with five or more players. Each pass starts it again, 3 seconds shorter, down to 10.
- Only a real hit by the bomb car passes it on; a light touch does not. Everybody sees it fly from roof to roof. Whoever gave it to you cannot be hit back for 3 seconds: the two of you drive through each other.
- The bomb car is the faster one, as the police are in a chase: 275 instead of 239 km/h, with more grip and brakes. Whatever they look like, all cars are the same underneath.
- The edges of the bomb car's picture glow, it ticks faster and faster, and a gamepad ticks along. Everybody else reads who has it, how far away, and whether ahead or behind.
- If nobody is within 200 m ahead of the bomb car, R (gamepad: Back) puts it 30 m behind the nearest player.
- A crash is no way out. The bomb car comes back with the bomb while the timer runs on, and whoever crashes or hides the page with the bomb car up to 30 m behind them gets it.
- After 10 minutes the round is over: the last bomb goes off then at the latest, and everybody still in wins.
- 5 seconds after a bang the next bomb goes to one of those who are left. Whoever is out can watch or ride along, in the bomb car too.
- Bumping and [endless respawns](#endless-respawns) are always on here. The leader picks the traffic; in rush hour with many players far fewer bombs are passed on in time.

## Two Drivers

One car, two drivers: one steers, the other one has gas and brake. For 2 to 8 people who can talk to each other, in teams as in Co-pilot; a third one sits in the back. First team at the gate after 3, 5 or 10 km wins.

- Before the start everybody reads which part is theirs, and a small sign shows both inputs to all in the car all the time. The gears change by themselves. After each round the seats move on by one.
- Everybody sees the road from inside the car, until the gate.
- A hard hit costs one of three hearts and 5 seconds. Afterwards a card says what the two of you did just before it. No car is faster than 200 km/h.
- If somebody loses the connection, or one of the two in front hides the page, everybody reads who is missing. After 10 seconds the game stops, for all teams, and nobody wins but a team that is through the gate already. Whoever leaves the car stops it at once.
- With [endless respawns](#endless-respawns) hearts do not run out. With one team alone your best time for each length is kept in your browser.

## Party night

All modes in turn: a race, Last one out, a police chase, Co-pilot, Pass the Bomb, Two Drivers, and again. The room goes on by itself after each round, the wins of the evening go on, and the leader can skip a mode. After every round, in every mode, there are awards: closest pass, most catches, longest escape (when nobody got away), best guide, most bombs passed on.

The lobby has two parts: the game on the left (mode, your car and driver, the road) and the players beside it, on the road under your cars. In a narrow window both stand in one column. **Your seat** and **Weather, traffic, bumping, respawns** are folded away; their line says what is set, and a click opens them. The amber button is always the next step.

In the lobby a short card explains the mode that is picked. The room counts who wins how often, in every mode, for as long as a player stays.

## Endless respawns

Whoever crashes is back on the road after 3.5 seconds (Co-pilot and Two Drivers: 5): 50 m behind the place, in the lane with the most room, at half the speed they had just before the crash (never slower than 82 km/h). What they hit is gone by then, for everybody, and for the first seconds they drive through the traffic.

- **In a room** the leader has a switch in the lobby. It is on in a **Police chase** and off in **Cruise**, **Race**, **Co-pilot** and **Two Drivers** until somebody turns it on. **Pass the Bomb** always has it. **Last one out** and a strict race never have it, and in a party night every round is as its mode usually is.
- **Solo:** a switch in the start menu. The way to your first crash is what counts for your record.
- Friends in your car stay in their seats.
- A car that nobody drives does not come back for ever: after three crashes in a row without a touch of the controls it is out, so that the run can end.
- In a room, whoever stands still for a minute and a half without touching keys, mouse or gamepad while somebody else is in the room, driving or watching, is asked **Still there?** Without an answer they leave the car 15 seconds later. A key or button now and then is enough to go on talking at the side of the road. Alone in the room it takes ten minutes.

## Bumping

By default friends' cars pass through each other. In the lobby the leader can tick **Bumping** (open the line with the weather), for every mode: from the next run on your cars can touch. (In **Pass the Bomb** they always do.) Everybody in the lobby sees the choice, and it stays until the leader changes it.

- You can push, lean on each other and scrape along side by side. A touch counts like one with the traffic: a gentle bump does nothing to your car, a hard one cracks the windshield, a very hard one ends your run. Only your own browser decides that about your car.
- Bump into people you trust: a friend with a changed game could still ram you, though not lift your car, or push it from afar.
- Some friends you still drive through: in the first 5 seconds of a run, while they are paused or have just come back, and when the two of you have no direct connection (yellow light in the lobby). Through the server their position comes too late to bump into.
- In a strict race a friend's car is no traffic: touching it does not put you out. Being pushed into the traffic does.

## Cars and driving aids

Pick your car in the start menu, in the lobby or in the settings (gear button, **Driving**). A new choice counts from the next run. Friends see which car you drive.

| Car | 0-100 km/h | Top speed | 100-0 km/h | Character |
|---|---|---|---|---|
| Hatchback | 5.9 s | 202 km/h | 32 m | Front-wheel drive, calm |
| Sedan (default) | 4.2 s | 237 km/h | 29 m | Rear-wheel drive, balanced |
| Sports car | 3.2 s | 268 km/h | 26 m | Rear-wheel drive, the most grip, quick to slide |

Measured in the game on a flat road with all aids on.

The gearbox is automatic unless you switch it to manual. Four driving aids are on by default, and each has its own switch:

| Aid | What it does |
|---|---|
| Steering help | Turns the front wheels only as far as the tyres can use, and steers against a slide |
| Stability control | Holds the car back when it starts to spin |
| Traction control | Keeps the engine from spinning the wheels |
| ABS | Keeps the wheels from locking under full braking, so you can still steer |

With the aids off, a fast lane change can spin the car.

**Steering sensitivity** (settings, **Controls**, 50 to 200 %) says how quickly you steer: how fast the wheel turns and how hard the car turns with it. At 100 % the next lane is about 0.8 s away at 150 km/h, at 200 % about 0.65 s, and at 50 % the car is at its calmest. It works for keys and gamepad, changes neither speed nor brakes, and the car does not slide more with it, not even in a storm. Everybody picks their own.

## Weather and time of day

Every run has its own weather and time of day. By default both are random: the weather changes every few minutes and the clock runs on, 20 minutes for every minute you drive. In the start menu you can pick both for solo runs; in a room the leader picks them in the lobby, and everyone gets the same.

| Weather | What changes |
|---|---|
| Clear, cloudy | Light and shadows only |
| Rain, thunderstorm | The road gets wet: up to a quarter less grip, so brake earlier. Spray, wipers, and lightning in a storm |
| Fog | You see a little over 200 m, on every graphics level equally far. Whatever stands on the road is seen in time to stop from 150 km/h |

At night the street lamps and all headlights are on; about one lamp post in seven is out, the same ones for everybody. Headlights throw a low beam: it reaches far down your lane, a little higher on the side of the verge. Rain and fog switch them on by day too.

## How much traffic

You pick how full the road is, right beside weather and time of day. The choice counts from the next run on, in solo also after R.

| Level | What it is like |
|---|---|
| Very light | A nearly empty road, good to learn |
| Light | Few cars, lots of room to pass |
| Normal (default) | Some cars at first, more the further you drive |
| Heavy | Full lanes from the start, with good gaps: you change lanes all the time |
| Rush hour | As many cars as possible, for experts. There is always a way through, one lane wide, and it winds from lane to lane |

Your best solo drive is kept for each level on its own, in your browser only; no server hears of it.

- Up to Normal the left lane is the fast one, cars drive in groups, and some pull out to overtake a lorry. With Heavy and Rush hour all three lanes go at about 86 km/h, as on a real full road.
- **Solo:** in the start menu. The game remembers it.
- **In a room:** the leader picks it in the lobby and everybody sees it. All players have the same cars on the road, also those who join late, watch or reload the page.
- It counts in Cruise, Race, Last one out, Police chase, Pass the Bomb, Two Drivers and in the rounds of a party night. **Co-pilot** always has light traffic of its own, so there is nothing to pick there.

## What your browser keeps

Your name, settings, cars and records are saved in your browser only. The first time you open the game it asks how long: 1 day, 3 days, 1 week, 2 weeks, 1 month or never (then nothing is deleted). It counts from the last time you had the game open; after that everything the game saved there is deleted when the page opens, and it asks again. Until you have chosen, nothing is deleted. The choice stands in the settings under **Display**.

## The road

Three lanes each way, with long bends and hills, a concrete barrier in the middle and steel guardrails outside. The road runs through meadows, forest, along a coast, through a red canyon, past towns and over the mountains; every run has a road of its own, with other bends, hills and another order of landscapes, and it is the same for everyone in a room. Traffic changes lanes by itself and signals first, so watch the indicators: a car may move over in front of you.

In the mountains the bends are tighter (the tightest have a radius of about 200 m; 150 km/h is still possible on a dry road), rock rises on one side while the land falls away on the other, and there is snow on the tops. Nearly every pass has a tunnel (200 to 500 m), and all have a high bridge (200 to 400 m), and some canyons have a short tunnel. A tunnel has lamps of its own, it is dry inside even in a storm, the sound echoes, and your eyes need a moment to get used to the dark. The mountains start 1.8 to 5.5 km after the start, so the first kilometres of every road stay easy.

## Graphics settings

Open the settings (gear button, **Graphics**). **Auto** checks your graphics card for a few seconds at the start and picks a level that also holds in a thunderstorm at night.

| Quality | For | Frame rate | What it draws |
|---|---|---|---|
| Low | Laptops without a graphics card | 30 fps at 720 lines | Weather, lights and wet roads in a simple form, no shadows |
| Mid | Most PCs | 60 fps at up to 1080 lines | Shadows, also on the cars, glow, shafts of sunlight and the flare of a low sun, lamps that light up fog and rain, banks of fog that drift over the road, raindrops on the cars, smooth edges, lights mirrored in wet roads, a soft background behind the car in the menu and after a crash |
| High | A PC with a graphics card | 60 fps, or your screen's rate, at up to 1440 lines | Everything: shadows of trees, houses and hills as far as one sees, cars that mirror what stands round them, cars and trees mirrored in wet roads, finer shade in corners, the farthest view, the most rain and trees |

You can also change the level with F4 while driving, and the choice is remembered. Reflections, glow, smooth edges, shadows, the amount of rain and the view distance have their own switches. The game also lowers its resolution by itself before it gets slow.

## How a multiplayer run works

- A room holds up to 8 players. Anyone with the 6-character code or the link can join. A ninth player sees "This lobby is full".
- When every player in the lobby has pressed **I'm ready**, the run starts for everyone 3 seconds later, from the same start time and the same traffic. Each player gets their own starting spot.
- To start a new run, every player still in the room has to press R. Until then nothing happens, and the screen shows how many have pressed, for example "3 of 4 pressed restart". Whoever crashes comes back into the same run only with [endless respawns](#endless-respawns).
- The leader can pick another mode for the next run without sending everybody back to the lobby: Esc, **Next run**. Everybody then reads at the side what comes next, and the vote starts it. The run menu also has a button for the vote.
- If you switch to another tab or window, your car brakes and turns into a ghost that traffic passes through. You can come back within 15 seconds and carry on. After 15 seconds you are out until the next run. A lost connection works the same way, and the game reconnects by itself.
- A player whose tab has been hidden for more than 60 seconds, in the lobby or in a run, or who has been out for that long without touching the controls, is marked "away" and no longer has to press ready or restart. Coming back or pressing anything undoes it.
- The first player in the room is the leader, marked with a star. In the lobby the leader can remove a player, for example a friend who sits there but never gets ready. A removed player can join again with the link. If the leader is the one who does nothing for 60 seconds while somebody else is ready, the next player becomes the leader.
- In the lobby, a light next to every other player shows how you two are connected: green "direct", yellow "relayed" (through the room server), or red "no connection", with the delay. The first try for a direct connection can take up to 20 seconds.
- Direct connections mean that players in a room can find out each other's internet (IP) address, as in most games and calls without a server in between. Only join rooms of people you trust. The game never shows or logs addresses.
- Players' cars pass through each other, unless the leader turns on [bumping](#bumping).
- You can ride in a friend's car instead of driving: pick a free seat in the lobby (**Your seat**) or from the run menu (Esc). You can also just watch.
- A hard crash, into a barrier or a traffic car, throws the driver and every passenger out of the car as ragdolls. A smaller hit only cracks the windshield, and a scrape along a barrier does nothing. A crashed player is out until the next run and can ride with another driver who has a free seat, or watch, unless the run has [endless respawns](#endless-respawns).
- A traffic car you hit becomes a wreck on every player's screen, also for someone who joins or reloads later in the run.
- When no car is left on the road, everyone sees the same results: distance, time, and whether each driver crashed or left the car.
- Everyone in a room must run the same version of the game. If a player's version differs from the room's, they see a message telling them to reload. After an update, the room moves to the new version as soon as nobody with the old one is connected.

## URL options for testing


| Option | Effect |
|---|---|
| `?solo` | Skip the menu and drive alone |
| `?tier=low`, `?tier=mid`, `?tier=high` | Force a quality tier |
| `?traffic=dense` | The densest stretch of normal traffic from the start on, whatever level is picked |
| `?sky=storm-night` | Weather and time of day, solo only: `clear`, `cloudy`, `rain`, `storm`, `fog` with `morning`, `day`, `evening`, `night` |
| `?seed=7` | The same traffic and random weather on every visit, solo only |
| `?internal=720` | Force the internal resolution in rows |

Options can be combined, for example `?solo&tier=low&traffic=dense`.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the game's dev server on port 5173 |
| `npm run server:dev` | Start the room server locally on port 8787 |
| `npm test` | Run all unit tests |
| `npm run typecheck` | Type-check the game, the server and the test bots |
| `npm run build` | Type-check and build the game into `dist/` |
| `npm run bots` | Run the headless bot scenario against a room server |
| `npm run deploy` | Build and deploy the game and the server to Cloudflare |

## Testing with bots

`npm run bots` joins headless players to a real room server, so you can test 8-player rooms without 8 people. The bots run the same network code and simulation as the game. Half of them get an artificially bad connection: 150 ms of delay, jitter and a 200 ms stall every 5 seconds. The bots connect to each other directly over real WebRTC (the `werift` package, used for testing only), and those connections lose 1 to 3% of their messages.

The scenario checks, among other things:

- every bot starts the same run with the same traffic;
- one bot hides its tab and comes back;
- one bot goes silent and is marked out after 15 seconds;
- one bot renders at 15 fps;
- a restart only happens once the last player presses;
- no other player's car ever jumps more than 1 m on screen beyond its own movement;
- bots crash on purpose into the median barrier and into traffic, every bot gets the same crash and throws the same ragdolls the same way, crashed bots ride with others, and every bot gets the same results;
- every pair of bots connects directly, and each crash reaches the others directly before the server tells of it and plays exactly once;
- in a room of their own with bumping on, two bots drive into each other and both feel it (only with `LINKS`);
- two and three bots play **Last one out** (eight with `PLAY=last8`): at each cut the car goes that was really last, and every page names the same ones (`tools/modes.bots.ts`). `PLAY=chase2`, `chase3` and `chase8` play the police chase: every catch is a true one, and whoever crashes is back where they belong. `PLAY=copilot2` and `PLAY=copilot5` play Co-pilot: drivers who only get late, rough orders, guides who tap. `PLAY=bomb2`, `bomb3` and `bomb8` play Pass the Bomb: every page sees the same bombs, and each pass happened where two cars really were close. `PLAY=duo2` and `duo5` play Two Drivers, the pedals pressed by another bot.

Start `npm run server:dev` first. Settings come from environment variables:

| Variable | Default | Meaning |
|---|---|---|
| `KINDRIVE_URL` | `http://127.0.0.1:8787` | Room server to test against |
| `BOTS` | `7` | Number of bots (at least 3) |
| `SECONDS` | `60` | How long the run lasts |
| `LINKS` | `1` | `0` switches the direct connections off, so everything goes through the room server |

## Deploying to Cloudflare

The game and the room server run on Cloudflare Workers with Durable Objects, on the free plan. The free plan does not need a credit card.

1. Log in once: `npx wrangler login`
2. If your account has never used Workers, register a free `workers.dev` subdomain once in the Cloudflare dashboard (Workers & Pages). Without it the deploy uploads the code but stops with "You need to register a workers.dev subdomain".
3. Deploy: `npm run deploy`

The game is then live at `https://kindrive.<your-subdomain>.workers.dev`, and room links look like `https://kindrive.<your-subdomain>.workers.dev/r/ABC234`.

To show a picture beside your room links in chats, put your address into `.env.production.local` before you deploy: `KINDRIVE_ORIGIN=https://kindrive.<your-subdomain>.workers.dev`. Without it only the text shows.

The tests do not compile shaders. Before a deploy, `temp/tools/shaders.mjs` does that for all of them in a real browser, on every quality level.

Each production build gets its own version id (the git commit), so players on an old version are told to reload. Deploy when nobody is playing, because open rooms restart on the new code.

On the free plan, going over a daily limit does not cost money. Extra requests fail until the limits reset at 00:00 UTC. When every position of a room has to go through the server, the free daily quota covers roughly 5 hours of one full 8-player room. When all players are connected directly, each driver sends the server one message a second with 5 positions in it, or one every 0.4 seconds if their way to the server is slow, which stretches the quota to roughly 27 to 60 hours. Both numbers are calculated from the published limits, not load-tested.

The game closes its door a little before the limit, so that whoever is driving can go on: from 85 % of the day no new rooms, from 95 % nobody new in the rooms there are. The menu and the lobby then say when it opens again. Driving alone always works. One visitor can only make and join so many rooms in a row; the server tells visitors apart by a scrambled form of their address, which it keeps in memory only and never stores or logs. Somebody who floods the site on purpose can still use up the day: that costs nothing, but the rooms are closed until midnight UTC.

## How it works

- **Driving.** Each player's own car is simulated in their browser with the Rapier physics engine at a fixed 60 steps a second. The renderer, three.js, only reads a plain snapshot of the simulation, never the physics objects. Rapier carries the car on its suspension; the forces of the tyres, the engine, the gearbox and the brakes are the game's own. Each tyre has a limit that braking and steering share, and it grips less once it slides.
- **Traffic.** Traffic is not sent over the network. Every car's position is a function of the run's seed and the time since the run started, so every player computes the same traffic. Only the cars near you get physics bodies.
- **Weather.** Rain, fog, lightning and the time of day are a function of the run's seed and time as well, so nothing is sent and everyone gets the same storm.
- **Sound.** Every sound is worked out by the game's own code when you first press a key, beside the page, so there is nothing to download. Each engine is worked out at eight different revs, with the gas on and off, blended while you drive; the air it draws in, gears, turbo and the bangs in the exhaust are sounds of their own. `/sounds.html` plays all of them outside the game.
- **Light.** Street lamps are a formula in the shaders and not light objects, so a road full of them costs no more than one. Every shader a drive can need is compiled while the game loads.
- **Loading.** The first visit downloads about 2.3 MB. The finest version of the cars, another megabyte, comes after the menu and only on High. After an update of the game most of it is still in the browser.
- **Shared clock.** Each player's clock is synced to the server's clock, NTP-style, so everyone's run time matches.
- **Direct connections.** The room server introduces the players' browsers to each other, then they connect directly with WebRTC. Two free public STUN servers (Cloudflare and Google) help them find a way through home routers. Connected directly means that players in one room can find out each other's IP address, so share a room's link only with people you trust. There is no paid relay (TURN): two players who cannot connect directly use the room server for each other, and everyone else stays direct.
- **Other players' cars.** Each player sends their car's position 20 times a second in a 44-byte message, straight to every player they have a direct connection to. The room server gets a copy, passes it on to everyone, and judges the run by it. Several positions go to it in one message, because every message counts the same however long it is. Whichever copy arrives first counts, so players without a direct connection still see every car. Other cars are drawn where they should be now, predicted from their last known speed. When a new position arrives, the difference is corrected over several frames instead of all at once.
- **Bumping.** Every browser moves its own car only. A friend's car nearby becomes a solid body with the real weight, held where the friend's last position, speed and pedals say it is right now. When the two touch, each browser works out the push on its own car. As both know nearly the same places and speeds, the two halves fit together. If only one side felt a graze, it tells the other over the direct connection, and that car gets the small push it missed.
- **Riding and watching.** Passengers and spectators have no controls, so they see the world slightly late, between real positions instead of predicted ones. The delay is 0.1 to 0.2 seconds on a good connection and grows up to 3 seconds on a bad one. If the car you watch stops sending for a moment, the view waits for it.
- **Room server.** One Cloudflare Durable Object per room keeps the lobby, the ready and restart state and the timers. It uses the WebSocket Hibernation API, so an idle room uses almost no server time. The server checks every message from players: a malformed message closes that player's connection, and a player who sends too often has the extra messages dropped. One more object counts for all rooms together how much of the day's free quota is used.
- **Crashes.** Your browser watches how fast your car's speed changes on impact. A change of 9 m/s or more within 0.1 s is a crash; 4 to 9 m/s is a hard hit. Players with a direct connection hear of it at once and see it happen. The room server checks the crash against the car's last positions, then sends it to everyone with a seed, so every player throws the same ragdolls in the same directions. If the server changes the crash or never confirms it, the version already on screen is taken back. When someone hits a traffic car, the first report to reach the server wins and everyone else turns that car into a wreck.
- **Long drives.** The world recenters every 1000 m so positions stay precise however far you drive.

## Known limits

- Firefox and Safari have not been tested yet, and neither has an Intel UHD 620 laptop or a room of friends on different networks.
- A square-on hit at about 30 km/h comes close to the crash threshold, so a slightly harder hit at that speed can throw you out.
- If your connection drops at the very moment you crash, traffic cars you hit just before may stay normal on other players' screens.
- Other players see a crashed car stop close to where it really stopped, not in the exact same spot: usually within about 10 m, in rare crashes 30 m or more.
- If the room server restarts in the middle of a run, it forgets which traffic cars were already hit. Someone who joins or reloads after that sees those cars driving normally.
- In bot tests on a bad connection, another player's car can very rarely jump just over 1 m in one frame. In one of the older test runs, passengers briefly saw their own car up to 18 m out of place. The most likely cause, a short stall in the connection, is fixed, but it was never caught in the act.
- With bumping on, the two sides of a bump differ a little, more so the longer the delay between the two. Up to about 100 ms you hardly see it; above that, cars that brake bumper to bumper can press into each other for a moment, and right after a hit a friend can be drawn a metre or more from where the car really is.
- Some networks, often mobile ones, do not allow direct connections. Such a pair of players sees each other through the room server (yellow light). From some Indian internet providers, Cloudflare's free plan routes the server through Europe, so these two see each other's cars about a second late, faded or sliding into place.
- If a direct connection breaks in the middle of a run, or a friend reloads the page, the positions sent through the server are still on their way at that moment. Drivers see that car fade and drive on at its last speed for up to a second; for a passenger or spectator of that car, the picture stands still for about as long as the way through the server takes.

## Project layout

```
src/
  core/       fixed-step timing, random numbers, helpers
  game/       the game loop, simulation, multiplayer session, app routing
  input/      keyboard, mouse and gamepad
  net/        network protocol, clock sync, connection, car-state encoding, remote car smoothing
  physics/    Rapier setup and collision groups
  render/     three.js scene, cars, cockpit, cameras, quality tiers
  traffic/    traffic schedule and traffic physics
  ui/         menu, lobby, in-run display
  vehicle/    the player's car and its handling
  world/      the road, terrain, weather, landmarks and collision streaming
server/       room server: Worker and Durable Object (room.ts holds the rules)
tools/        headless bots and the bot scenario; models/ turns the car models into game data
assets-src/   the original car models and where they come from
tests/        unit tests (vitest)
temp/         the project plan, research notes and browser-check scripts
```

## Built with

- [three.js](https://threejs.org/) 0.187 for rendering (WebGL 2)
- [Rapier](https://rapier.rs/) 0.21 for physics
- [Vite](https://vite.dev/) 8 and TypeScript 7
- [Vitest](https://vitest.dev/) 5 for tests
- [Cloudflare Workers and Durable Objects](https://developers.cloudflare.com/durable-objects/) with Wrangler 4 for the room server

## License

MIT. See [LICENSE](LICENSE). Two things are not under it: the Swift, the BRZ, the M8, the Wrangler and the AMG GT (`src/render/models/swift*.ts`, `brz*.ts`, `m8*.ts`, `wrangler*.ts` and `amg*.ts`, and the pictures in `src/render/skins/amg`), which are changed versions of models under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) and stay under that licence (not for commercial use, and versions of them under the same licence), and the looks of the characters (`src/render/people`), see below.

## Credits

The cars are made from these models, changed for the game: size, proportions, materials, fewer triangles, names and logos left out (`assets-src/cars/SOURCE.md` has the details). The first twelve are the cars players drive, the others the traffic. The M4 and the AMG GT are the exception: they look as their models do, with paint, signs and lettering.

| Model | By | Licence |
|---|---|---|
| [2020 Toyota Fortuner Legender](https://sketchfab.com/3d-models/3d9701bc2610466198f2cea996bd0fdc) (Fortuner; its inside is our own) | David_Holiday | CC BY 4.0 |
| [2024 Porsche 992 GT3 R](https://sketchfab.com/3d-models/b76c9b2ae2d548c3869426eac4ab8a19) (Porsche) | Dave Love SketchFab | CC BY 4.0 |
| [2024 Suzuki Swift Hybrid Plus](https://sketchfab.com/3d-models/e044b2bf74c34dbbba73be7abfdd9593) (Swift) | Ddiaz Design | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) |
| [2024 Subaru BRZ tS](https://sketchfab.com/3d-models/7bccb635920343d9b03823bf09cb0f43) (BRZ) | Ddiaz Design | CC BY-NC-SA 4.0 |
| [2020 BMW M8 Competition Coupé](https://sketchfab.com/3d-models/f68a25584899494391c8f2ae28c03b2f) (M8) | Ddiaz Design | CC BY-NC-SA 4.0 |
| [2022 Mahindra Scorpio-N](https://sketchfab.com/3d-models/538b10f2860f44e694dc3e9d3e223bf8) (Scorpio) | BHP3D | CC BY 4.0 |
| [2020 Maruti Suzuki Alto 800](https://sketchfab.com/3d-models/2020-maruti-suzuki-alto-800-dad66ee4a05a4f51bd0b9bf64ba6d4ef) (Alto) | BHP3D | CC BY 4.0 |
| [2007 Jeep Wrangler Rubicon](https://sketchfab.com/3d-models/2007-jeep-wrangler-rubicon-693abb51754b46e28edd06c2c9b6b861) (Wrangler) | Ddiaz Design | CC BY-NC-SA 4.0 |
| [Tata Nano](https://sketchfab.com/3d-models/tata-nano-b40695a12723449dbdc5976700c8f1b6) (Nano) | BumpkinCZ | CC BY 4.0 |
| [Ferrari Daytona SP3](https://sketchfab.com/3d-models/ferrari-daytona-sp3-wwwvecarzcom-0e2db7979f52452f8705e3ae2068e99d) (Ferrari) | vecarz | CC BY 4.0 |
| [BMW M4 Widebody Modified](https://sketchfab.com/3d-models/bmw-m4-widebody-modified-4738e45152e144abac79da2a2b9a4c49) (M4) | VTDAT23 | CC BY 4.0 |
| [Mercedes-AMG GT3 Red Bull Racing](https://sketchfab.com/3d-models/mercedes-amg-gt3-red-bull-racing-035f061cb6624effbc483d5f9b5ecaba) (AMG GT) | VTX | CC BY-NC-SA 4.0 |
| [Afsona - Modern Electric Vehicle - Hyper Car](https://sketchfab.com/3d-models/9fa46080fb204b3ba0c4de40255c57e1) (sports car: body and rims) | gbarzu | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Fictional supercar - V12 Goblin](https://sketchfab.com/3d-models/0a20e49ad5774d778567cb5c3f345786) (sports car: door mirrors) | ollitei | CC BY 4.0 |
| [Concept Car 002](https://sketchfab.com/3d-models/090898c41395478d9dc4dea261944581) (sedan) | Unity Fan | CC BY 4.0 |
| [Concept Car 040](https://sketchfab.com/3d-models/9363e93183274ea1bad403ea6fe3ee79) (hatchback) | Unity Fan | CC BY 4.0 |

The letters of the menus and of the road signs are [National Park](https://github.com/benhoepner/National-Park) by The National Park Project Authors, under the [SIL Open Font License 1.1](src/fonts/OFL.txt), with only the letters the game needs.

The characters are a fan's own models of people from Valorant, built from nothing for a game among friends (`tools/models/people`). KinDrive is not made, approved or paid for by Riot Games, which owns Valorant and its characters. One switch in `src/game/characters.ts` takes them out.

Everything else in the picture, from the sky and the trees to the people, vans, trucks and buses, is made by the game's own code.
