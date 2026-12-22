# Progress: Phase 5, direct connections between players

## Status
Resuming? Read the armaan-think skill's references/phase.md first, then this block.
- Updated: 2026-12-22, step 3 done
- Asked for: Phase 5 from start to finish (steps 1-9), then stop. Do not start Phase 6
- Plan: temp/handoff-phase-5.md (steps 1-9, traps, decisions) and temp/kindrive-plan.md section P5
- Done: Phase 5, step 3 of 9 (introductions; links between players; link light in the lobby)
- Next: step 4: bots against the local server, then the first approved deploy, live check, tell the user what to test; then step 5
- Code: branch main, one commit per step; not committed: nothing
- Last checks: step 3: full suite 1645 passed, 0 failed; typecheck ok; `node temp/tools/p5check.mjs` (3 Brave windows direct after 0.2 s, lights right, focus kept) and with RELAY=1 (a pair that cannot connect turns to relayed after 20 s). Before Phase 5 (e905bfd): 7 bots 71 of 71 checks, one jump limit exceeded (see Open)
- Subagents running: none
- Answers from the user (2026-12-22): commit after each step (handoff files in the first); two deploys approved: one after step 4, one at the end, only when the checks pass; werift approved as a dev tool for the bots; never push; max 2 subagents; Brave only; nothing that costs money, no TURN; no new packages for players without asking. At step 4 tell the user in simple words what to test with friends, then go on without waiting. End with a short report with tables, then stop
- Open: how many friends can connect directly is unknown (handoff, "What was measured"); at 15 fps a car on a faulty link can move about 1 m too far in one frame (bots: 1.03 m, limit 1 m; known since Phase 4); no Intel Iris Xe or UHD 620, Firefox, Safari or second network was ever tested
- Left for later: Phases 6-8

## Design decisions of Phase 5 (made before step 1)
| Topic | Decision |
|---|---|
| Where | One wrapper in src/net that is itself a RoomConnection (room socket plus links); the session and the bots get it through createConnection. Without RTCPeerConnection it passes everything through |
| Who is who | Each page has a random link id (u32), sent in the hello and shown in the player list. A signal names the target's slot and link id; the room drops it when they no longer match. New link id in a slot: new link. Same id after a room reconnect: the link stays |
| Who offers | The lower slot, always. Channels are `negotiated` with fixed ids. A failed or slow attempt (about 20 s) is replaced by a fresh connection, with growing pauses |
| Direct frames | Small header (type, run id, sequence) before the 38-byte frame. Slot from the link, never from the frame. Other run id: dropped. Sender not driving or paused in the room list, or already crashed: dropped |
| One arrival filter | Per slot, ahead of the session, for direct and relayed frames together: newer tick wins; same tick only if later run time or PAUSED appears; reset on a new link id or run. So trackers and the playback delay never see late copies (traps 2 and 3) |
| Trap 5 (differs from the handoff) | The room keeps copying every frame to everyone and receivers drop duplicates: messages the room sends are free (temp/research-hosting.md line 115), and copies are already on the way when a link dies. The receiver tells the driver "I hear you directly" in its link heartbeat; the driver sends 5 a second to the room only while every other connected player says so, else 20 |
| To the room at once | Any PAUSED or GHOST change; the newest frame right before crash and leaveCar. PAUSED also goes over the events channel |
| Riders | The latest car still sets the viewing delay for the whole world: if the watched car led, relayed cars would run past their newest position and freeze |
| Clocks | Measured over the link and logged. A correction only if the data shows it is needed, and then inside the session clock so traffic moves with it |
| Direct crash | Provisional. Receiver computes seed and occupants itself. Room copy equal: nothing. Different: cancel and play the room's. Never confirmed: cancel after a timeout |

## Before this
Phases 1-4 were reviewed (26 findings, temp/review-phases-1-4.md) and fixed on 2026-12-22, one commit per phase:
587e959 (1), b30af26 (2), 4af4280 (3), e905bfd (4). Live build e905bfdf3a; the one before was ba65b312b8.
