# Browser check scripts

These drive your Brave install with a fresh temporary profile (your own profile is untouched), using the
`playwright-core` library that is already in the npm cache. Nothing extra needs installing.

Start the dev server first (`npm run dev -- --port 5173 --host 127.0.0.1`), then run from this folder:

- `node browse.mjs "http://127.0.0.1:5173/?solo" - out 1 final-auto.json` - benchmark, drive in all cameras, restart.
- `node browse.mjs "http://127.0.0.1:5173/?solo&tier=low&traffic=dense&internal=720" - out 1 final-exit.json` - the P1 exit-check setup.
- `node gcprobe.mjs "http://127.0.0.1:5173/?solo&tier=low&traffic=dense" 60 out` - 60 s drive with a trace of garbage-collection pauses.
- `node browse.mjs "http://127.0.0.1:5173/bench.html?auto" "Done." out` - the Rapier vs Jolt benchmark.

Since Phase 2, `/` opens the start menu; `?solo` skips it and drives straight away (P1 checks need it).
`node mp.mjs` runs the two-player check (see the top of that file).
`node settings-check.mjs http://127.0.0.1:5182 out/settings` checks the settings dialog on its harness page
(`settings-harness.html`, the real dialog with a fake game) with `npm run dev -- --port 5182 --host 127.0.0.1 --strictPort`.

`lobby-harness.html` shows the menu, the lobby, the run menu and the results with made-up rooms, without the game; `node lobby/panels.mjs <folder>` measures
what fits in it and takes pictures. `lobby/play.mjs` plays a room with three pages through, `lobby/cars.mjs` shows the cars of up to eight players, `lobby/hold.mjs` clicks the folded groups with a real mouse, `lobby/door.mjs` blocks the file of the lobby.
`lobby/look.mjs` run once on the finished game (BASE, BUILD: its build-id.txt) and once on the development page, then `lobby/compare.mjs`: every style that differs.
`lobby/leader.mjs`: who leads a room when friends come as fast as they can, and where the time of the maker goes (PROFILE=1). `lobby/address.mjs`: the address of a new
room, Back, reload, a server that is not there. (The address has the code only when the maker is in: a script may send the friends off then.)

`node temp/tools/shaders.mjs` (from the root of the project): does every shader compile? High, Medium and Low, with shadows and without, every weather, the driver's seat, police, a crash,
Co-pilot's fog. Run it after any change to a shader: the tests and the build do not compile them. About two minutes; TIERS=low for one level.

Create the `out` folder first. Results land in `out/browse-result.json`, `out/gcprobe.json` and screenshots.
If the npx cache path in the scripts no longer exists, `npx playwright --version` repopulates it (that is a download, so only when you want to).
