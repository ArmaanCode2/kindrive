# Progress: Phase 5, direct connections between players

## Status
Resuming? Read the armaan-think skill's references/phase.md first, then this block.
- Updated: 2026-12-22, all 9 steps done and deployed
- Asked for: Phase 5 from start to finish (steps 1-9), then stop. Do not start Phase 6
- Plan: temp/handoff-phase-5.md (steps 1-9, traps, decisions) and temp/kindrive-plan.md section P5
- Done: Phase 5, all 9 steps (review and second deploy included; introductions; links; link light; first deploy; positions and heads over the links; crashes over the links; bots with real links; cost per frame). The user was told how to test with friends (room, wait 30 s, screenshots of the lights); no answer yet
- Next: the owner tests with friends on other networks and sends the `[links]` lines of the browser console (share of direct pairs, delay p95, clock difference). Phase 6 only when the owner asks
- Code: branch main, one commit per step; not committed: nothing
- Last checks, all on the final code: suite 1730 of 1730; typecheck ok; 7 bots on a quiet PC: LINKS=1 PASS (83 checks, largest jump 0.57 m at 15 fps, 0.26 m at 60 fps), LINKS=0 PASS (76 checks, 0.90 m and 0.51 m); Brave: lobby, relayed pair, a link that dies while driving (largest correction 0.46 m), a crash (friend 27 ms, passenger 116 ms, room 1020 ms), a crash taken back, cost with 7 linked bots 0.07 ms a frame (p99 0.66, one frame of 2.5 ms). An earlier bot run failed 21 checks while another program used 8 cores; it was repeated on a quiet PC. Review: 12 findings, 11 fixed, the viewers' half of finding 2 is a known limit in the README; recheck: 4 low points, all closed. Live now: build 1d449cc254, Cloudflare version 43d5c810-8a1b-445d-8a43-82596d1b4f8f (before it: 0feb083458, version 2c952d6c-35a4-44f3-928f-bac441d91037). Live check in Brave: 3 players direct after 0.12 s, again 0.3 s after a reload; a crash at a friend after 13 ms, room 157-213 ms; driving, then the link dies: 5 then 20 positions a second to the room, largest correction 0.43 m, no console errors; clock difference between two windows up to 27 ms (target 20)
- Subagents running: none
- Answers from the user (2026-12-22): commit after each step (handoff files in the first); two deploys approved: one after step 4 (USED 2026-12-22), one at the end, only when the checks pass; werift approved as a dev tool for the bots; never push; max 2 subagents; Brave only; nothing that costs money, no TURN; no new packages for players without asking. At step 4 tell the user in simple words what to test with friends, then go on without waiting. End with a short report with tables, then stop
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
