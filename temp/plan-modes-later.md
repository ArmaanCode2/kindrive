# KinDrive: two new cars and the next modes (updated plan)

**Done on 2026-12-24: every phase is built, tested, reviewed and in `main`. Not live, not pushed.** Lines marked **(new)** were my ideas.

## What did not fit together, and what I do about it
- **Police paint has room for only four cars.** No note said so. In a police chase the Scorpio would wear the Swift's paint, too low, and the M8 the Fortuner's. The test for it would not notice. I make room for eight cars before a new car goes in.
- **Two speed targets.** The handoff allowed 10 % fewer pictures a second on High, you say nothing may get slower. Yours counts.
- **Size of the first visit.** Once car files load later, the build no longer counts the car you chose, so its number would look too good. I make it count the biggest one. Honest result: about 2.3 MB instead of 2.76.
- **Stand-in car.** The notes say a car of the same category stands in until a file has come. The Swift is alone in its category, so there any car that is already loaded stands in.
- **Phase 1** had no time limit in the plan. It is now 8 seconds.
- Both models match the notes: size, triangles, licence, steering wheel of the Scorpio on the right.

## Phase 1: Small repair (new)
- After a lost connection you stay untouchable until no fast car is close behind, 8 seconds at most. The same goes for a car that comes back after a crash.

## Phase 1B: Finish screen (your idea)
- **Whenever you cross a finish line** the picture goes like the "Wasted" screen in GTA: super slow, but still moving, and more and more blurred and pale, with a big text over it.
- **In every mode with a finish line:** Race, a runner who escapes in Police chase, and later Co-pilot (the whole car sees it).
- **The text is a good one:** "FINISHED" with your place and time, "WINNER" for the first, "ESCAPED" in the chase. Own letters, own sound, nothing taken from GTA.
- **Only your picture is slow.** The room's clock, the traffic and your friends' cars go on, so nobody else sees your car jump, and nobody loses time.
- **After it** the picture becomes clear again and everything goes on as today: rolling out, watching friends, results. Any key skips it.
- **On Low** without the costly blur, with the same feeling. With "Camera movement" at 0 % or reduced motion on your computer it is calmer.

## Phase 2: Scorpio (heavy car) and M8 (sports car)
1. **Groundwork with today's four cars.** The simple version of your car loads with the menu, the others after it. Police paint gets its room. Tested with a failed download, joining late and a police chase.
2. **M8**, on a branch of its own: logos off, own dashboard, four seats, police version, dents, High, Medium and Low, a deep V8. It comes first because it is close to the BRZ.
3. **Scorpio** the same way, only when the M8 is finished. Its inside is mirrored, and it gets its own diesel.
4. **Each car joins the game** only after all tests and test players pass in the cloud, a review has nothing open, and I compared it with its model from eight sides and from the seat.
- **Same category, same driving:** Scorpio like Fortuner, M8 like BRZ and Porsche, held by a test to the millimetre. Only its size differs, so a longer or wider car touches others sooner, as with BRZ and Porsche today.
- **Not slower:** today's cars run as fast as in the live game, and a new car costs no more than the heaviest of today's four.
- **On your computer:** making the cars from the models (they are not in git, so the cloud can't), pictures, and frame rate on your graphics cards. At most 40 % of the processor.
- **Going live:** I suggest once, with both cars and phase 1, so everybody reloads only once. If we must go back, whoever picked a new car gets the BRZ. I test that.

## Phase 3: Co-pilot (your idea)
- **Trial first:** a test driver gets its orders 0.5 to 1.5 seconds late. If it is no fun at any speed (130 km/h to begin with) or traffic, I stop and tell you.
- **Driver:** first person only, a cloth over the eyes with a thin strip free at the top and bottom. **Guide** in front: sees everything, all views. **Third player:** in the back, first person, no cloth. You talk on Discord.
- **(new)** "Make teams" button, nobody drives alone, and seats move on after each round. If the guide leaves, the passenger moves up.
- **(new)** Finish after 3, 5 or 10 km with several teams. A team alone gets its best time saved.
- **(new)** Three hearts: a hard hit costs one heart and 5 seconds.
- **(new)** Road notes and shoulder taps from the guide. Cloth thin, normal or thick. One peek of 1.5 seconds that costs 5 seconds.

## Phase 4: Police chase extras (new)
- **Boost** for runners from close passes, 4 seconds. **Spike strip** for police from 45 seconds on, once a minute: 4 seconds of less grip and speed.
- **Helicopter** once half the runners are caught. **Last runner:** all police see where they are. Both only with two or more runners at the start, or a chase of two players would begin with them.
- **Goal was:** runners win about half of the chases. **Result in the trials:** 28 % get away, 33 % without boost and spikes (as live today). Test drivers are no people: tell me how it goes with friends.

## Phase 5: Party night (new)
- All modes in turn with one score, awards after each round, and repairs of what you notice. If Co-pilot fails its trial, party night goes without it and without "best guide".

## Good to know
- The M8 may never be used to earn money, like the Swift and the BRZ. The Scorpio is free with a credit.
- Every rule in full stays in `temp/plan-modes.md`.

## How I check it
- After each phase: tests and test players in the cloud, a review by Claude, two players in Brave, and a check on Low.
- No costs, no new packages, no push. Going live needs your yes each time.
