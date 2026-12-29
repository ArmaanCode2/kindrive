# Two next modes: Pass the Bomb and the shared car (plan, 2026-12-26)

**Start at `temp/handoff-two-modes.md`: it has the rules as they are decided now, the map of the code and the order of the work.** This file holds the reviewer's findings. Nothing is built yet; the owner gave the go for building on 2026-12-29. Numbers marked "estimate" are arithmetic, no trial has measured them.

## Pass the Bomb: the owner's rules
- Starts like a cruise. After 5 s a random driver gets the bomb; a small dialog on top shows the timer.
- The bomb car has the police's limits (`POLICE` in `cars.ts`), all others the runners' (`RUNNER`).
- Only a real hit passes it. The bomb is small, on the roof, does not block the view, and is seen flying over to the other car.
- No hitting back for 3 s. The timer starts anew with each pass, 3 s shorter each time: 30, 27, 24 ... never under 10. The next bomb starts at 30 again (with five or more players at 20).
- A bomb car that crashes comes back with the bomb; the timer runs on.
- At zero it explodes and that driver is out. 5 s later a random one of those left gets the next bomb. The last one left wins.
- Whoever is out watches or rides along, as in the other modes.

### Decided by the owner on 2026-12-26: R yes, 20 s yes, spikes no
- **R for the bomb car:** if no runner is within 200 m ahead, it is put 60 m behind the nearest one. On a one-way road the safest place is behind it, and with two players everybody else is behind it after nearly every pass. The police have the leap forward (`catchUp` in `server/room.ts`); backwards is new.
- **Five or more drivers:** each bomb starts at 20 s (estimate: eight need 4 to 4.5 minutes then, else 6.5 to 8).
- **Spikes for whoever is out: refused.** Do not offer them again.

### How it can work
- One field in the room's `play`: holder, giver, time of the pass, deadline. Only the room writes it: never two bombs, never none.
- Touches are worked out by each page for its own car; the room hears nothing of them today, so a hit needs a message.

| Who reports | Result |
|---|---|
| The one who was hit | passes at once (it is against their own interest) |
| Only the holder | wait 0.4 s; passes if the push was 1 m/s or more and the room's places put the cars within 1.5 m |
| A graze only the holder felt | nothing |
| Two victims at once | the earlier run time wins |
| Touch before zero, report after it | counts; the room waits 0.7 s, as for a cut |
| Friends without a direct link | they drive through each other: less than 1 m apart for 0.3 s counts |

- Only a new touch counts: the cars were apart for a second before.
- Changing the engine (`Simulation.retune`) makes a car a ghost for 3 s and holds it for up to 8 if somebody is close: here it must end after exactly 3 s.
- The bang goes the way of a crash (a wreck, everybody thrown out), not of a cut (the car is simply gone), and the room must tell it from a crash one comes back from. If the holder's page is gone, the room uses the last place it knows.
- Riders in the car that explodes become watchers and may take another seat. Only drivers still in the round can be drawn or win; never one whose tab is hidden.
- The timer and the holder's name are on every screen, with a ticking sound: from inside nobody sees a roof.

### Trials before building
- A trial after `tools/chasetrial.ts`. Good: 50 to 85 % of 30 s bombs are passed in time, four players are done within 5 minutes, hanging back or crashing on purpose saves nobody.
- Grazes in `tools/bumptrial.ts` with the clocks 10 ms apart. The room agrees with the truth in 95 of 100 pushes above 1 m/s.

## The shared car: the owner's rules
Teams of two as in Co-pilot, a third player sits in the back, everybody is locked to the inside view. One front seat has gas and brake, the other one steers.

- The page of whoever steers simulates the car. The pedals travel: about 40 ms to the car at a ping of 40 ms, seen by the pedal player after 150 to 180 ms (estimate); through the room up to 450.
- Pedals need a small message of their own, about 20 a second. If they stop: hold 0.25 s, then no gas and light braking.
- Teams by `teamsFor`; roles change after each round; 3, 5 or 10 km; three hearts; alone against the best time.
- **Try first:** two people at one keyboard, solo, inside view (A and D; arrows up and down). Stop if nobody wants another go after two changes. Then a trial after `tools/copilottrial.ts`: stop if no setting brings 60 % of pairs to the gate while always full gas is at least 15 % worse.
- Biggest risk: the pedal player just holds the gas. The traffic must be dense enough that this loses.

## Ideas for later (reviewer's, none asked for)
Last Car Home (whoever crashes lands in a friend's car, a gate every 2 km gives the cars back), Runaway (the shared car with a bomb that goes off below 100 km/h), Loser picks a twist for the next round, Quick start (the next round after 20 s), Musical Lorries, Unmarked police, Crash of the night in slow motion.

Left out: seat swaps in the middle of a drive (a car belongs to its driver's slot), the bomb truck and everything else that moves traffic (it is a fixed timetable), modes with a secret traitor (four players or more).
