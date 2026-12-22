# Progress: fixing the Phase 1-4 review findings

## Status
Resuming? Read the armaan-think skill's references/phase.md first, then this block.
- Updated: 2026-12-22, Phase 4 done
- Asked for: fix all 26 findings of the Phase 1-4 review, phase by phase, one commit per phase, then deploy once, then STOP before Phase 5
- Plan: temp/review-phases-1-4.md (findings 1.1-1.12, 2.1-2.5, 3.1-3.2, 4.1-4.7, plus README line 22)
- Done: Phase 1 (1.1-1.12, README line 22), Phase 2 (2.1-2.5), Phase 3 (3.1-3.2) and Phase 4 (4.1-4.7), each reviewed and rechecked
- Next: deploy once, check the live site, then STOP before Phase 5 and wait for the user
- Code: branch main, one commit per phase
- Last checks: full suite 1547 passed, 0 failed; typecheck and build ok; Brave crash check all ok; 7 bots 71 of 71 checks (one jump limit exceeded, see Open)
- Subagents running: none
- Answers from the user: deploy at the end = yes (2026-12-22); max 2 subagents; never push; Brave only; free Cloudflare plan only; no new packages without asking
- Open: 1.8 measured on an AMD integrated GPU only, not on an Intel Iris Xe
- Open: at 15 fps a car on a faulty link can move about 1 m too far in one frame (bots: 1.03 m, limit 1 m; known since Phase 4)
- Left for later: Phase 5 and on
