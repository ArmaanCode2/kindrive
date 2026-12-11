# Browser check scripts

These drive your Brave install with a fresh temporary profile (your own profile is untouched), using the
`playwright-core` library that is already in the npm cache. Nothing extra needs installing.

Start the dev server first (`npm run dev -- --port 5173 --host 127.0.0.1`), then run from this folder:

- `node browse.mjs "http://127.0.0.1:5173/" - out 1 final-auto.json` - benchmark, drive in all cameras, restart.
- `node browse.mjs "http://127.0.0.1:5173/?tier=low&traffic=dense&internal=720" - out 1 final-exit.json` - the P1 exit-check setup.
- `node gcprobe.mjs "http://127.0.0.1:5173/?tier=low&traffic=dense" 60 out` - 60 s drive with a trace of garbage-collection pauses.
- `node browse.mjs "http://127.0.0.1:5173/bench.html?auto" "Done." out` - the Rapier vs Jolt benchmark.

Create the `out` folder first. Results land in `out/browse-result.json`, `out/gcprobe.json` and screenshots.
If the npx cache path in the scripts no longer exists, `npx playwright --version` repopulates it (that is a download, so only when you want to).
