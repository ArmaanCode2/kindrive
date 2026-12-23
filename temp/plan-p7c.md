# Phase 7C: from "works" to "fun to look at and to drive"

The owner played Phase 7 and said: a straight map, normal surroundings, cars like Roblox, a poor interior, too wide a road (8 lanes) so 100 km/h feels slow,
NPCs that never change lanes, poor car physics (slow and heavy, steering wrong, no weight or life), a ragdoll that is too wild, a crash camera that does
not follow, glass nobody notices. Go all out, look at 20+ browser racing games and at how big teams keep browser games fast, play and improve in rounds.

Decisions: CC BY models are allowed with a credit line in the game and the README. One deploy at the very end, when all checks pass. Everything of mine
runs at low priority (other programs share the PC). Sound stays in Phase 8. No new packages for players without asking.

| Step | What | Done when |
|---|---|---|
| 1 | Road: 3 lanes a side, 3.35 m wide, bends that really happen, regions, a strong first 3 km | bends: a fixed share of road under R 600, none under R 280; 8 cars start side by side and behind each other; rails and wheels stay clean in the tightest bend |
| 2 | NPCs change lanes, with indicators | never into each other; same on every screen; a merge into a player is a nudge |
| 3 | Driving: more power, steering, a body that leans and dives, speed you can see | measured 0-100, lap of bends, steering delay; the owner tries it |
| 4 | Cars and interior from real models, several levels of detail, near traffic too | Mid and High: nobody says Roblox; budgets hold |
| 5 | Crash: rounded people, stiffer ragdoll, close-up camera shots, glass that cracks and breaks | camera follows from every view without a cut; glass visible, cracks, hole |
| 6 | Railings, trees by distance, roadside | W-beam rail with posts and ends; near trees detailed, far ones cheap |
| 7 | Rounds: play, let a fresh eye judge against a reference game, improve | at least three rounds |
| 8 | Checks, one review, one recheck, one deploy | all green |

Limits that stay: protocol checks on every message, no innerHTML with player text, no per-frame allocation, nothing compiled during a drive, the same world
on every screen, budgets of Phase 7 (AMD Low 5 ms, AMD Mid 11 ms, RTX High 11 ms with 8 players, CPU 5 ms), download at most 20 MB.
