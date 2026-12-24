// Throwaway (agent check): switches one thing off at a time, runs the tests that could notice, puts it back. Only on a cloud machine.
import { spawnSync } from 'node:child_process'; import { readFileSync, writeFileSync } from 'node:fs';
const T = 'src/traffic/trafficPhysics.ts', S = 'src/game/simulation.ts', G = 'src/game/game.ts', C = 'src/render/cameras.ts', M = 'src/render/mist.ts', W = 'src/world/chunkGeometry.ts', L = 'src/ui/lobbyState.ts';
const PHYS = 'tests/traffic*.test.ts tests/simulation*.test.ts tests/closePass.test.ts tests/game/race*.test.ts tests/game/sessionRace.test.ts tests/game/comeBack.test.ts tests/tools', UI = 'tests/ui tests/settings tests/game/settings.test.ts';
const list = [
  ['brush 0 (every touch is a hit, as before)', T, 'const BRUSH = 1;', 'const BRUSH = 0;', PHYS],
  ['brush huge (nothing is ever a hit)', T, 'const BRUSH = 1;', 'const BRUSH = 1e9;', PHYS],
  ['no touches reported', T, 'this.newTouches[this.newTouchCount++] = e.id;', 'void e.id;', PHYS],
  ['the box of a wreck is not lowered', T, 'this.sv.y = -RIDE_HEIGHT;', 'this.sv.y = 0;', PHYS],
  ['wrecks vanish after 6 s as before', T, 'const DESPAWN_RESTING_BEHIND = 40;', 'const DESPAWN_RESTING_BEHIND = -1e9;', PHYS],
  ['no ghost after a jump of the clock', S, 'if (!this.crashed && !this.ghost) {', 'if (false) {', PHYS],
  ['ghost after a jump keeps its margins', S, 'this.ghostJumped ? 0 : GHOST_MARGIN_LONG', 'GHOST_MARGIN_LONG', PHYS],
  ['strict race looks at hits only', G, 'race.strict && snap.touchCount > 0', 'race.strict && snap.newHitCount > 0', 'tests/game tests/closePass.test.ts'],
  ['close passes never hear of a touch', G, 'this.passes.touch(sim.snapshot.touches[i])', 'void 0', 'tests/game tests/closePass.test.ts'],
  ['blind teams come back in their own lane', G, 'this.session?.blind ? 0 : you % ROAD.lanes', 'you % ROAD.lanes', 'tests/game'],
  ['the low camera takes no notice of the car', C, 'follow(length: number, height: number): void { closeBehind(length, height, this.close); }', 'follow(_l: number, _h: number): void {}', 'tests/render'],
  ['the frame never tells the camera which car', G, 'this.rig.follow(SHAPES[seenCar].length, SHAPES[seenCar].height);', '', 'tests/render tests/game'],
  ['the fog is clear', M, 'gl_FragColor.a = there;', 'gl_FragColor.a = 0.0;', 'tests/render tests/game'],
  ['the fog lets all light through', M, 'mix( gl_FragColor.rgb, min(', 'mix( min( texture2D( tSoft, at ).rgb, vec3( 9.0 ) ), min(', 'tests/render tests/game'],
  ['the mirrors stay clear', M, 'm.material = on ? this.mirror : this.cockpit.mirrorMat', 'm.material = this.cockpit.mirrorMat', 'tests/render tests/game'],
  ['the game never switches the fog on', G, 'this.mist?.update(blind && ', 'this.mist?.update(false && ', 'tests/render tests/game'],
  ['the game never lays the fog', G, 'this.mist?.lay(this.renderer, this.picture, this.rig.camera, this.seenRot);', '', 'tests/render tests/game'],
  ['no cover while the fog loads', G, "document.body.classList.toggle('sightless', (this.sightless = blind && !this.mist))", 'void 0', 'tests/render tests/game'],
  ['the wall blocks narrow no more', W, 'export const WALL_NARROWS = 0.14;', 'export const WALL_NARROWS = 0;', 'tests/physics tests/chunk*.test.ts'],
  ['the wall blocks narrow too much', W, 'export const WALL_NARROWS = 0.14;', 'export const WALL_NARROWS = 0.3;', 'tests/physics tests/chunk*.test.ts'],
  ['nobody is told who the start waits for', 'src/ui/lobbyScreen.ts', "wait = inRoom ? waitLine(v.ready, v.me, here) : ''", "wait = ''", UI],
  ['the lit button is always the same', 'src/ui/lobbyScreen.ts', "this.readyBtn.classList.toggle('primary', !v.me.ready && !alone);", '', UI],
  ['results do not say who is missing', 'src/game/app.ts', "MODE_NAMES[modeOf(session.race)] : '', this.resultsWait(view))", "MODE_NAMES[modeOf(session.race)] : '')", `${UI} tests/game`],
  ['Press W is never shown', 'src/ui/hud.ts', 'const hide = !on || !this.hintsShown;', 'const hide = true;', `${UI} tests/game`],
  ['the view Chase is not kept', 'src/game/settings.ts', "['cockpit', 'chase', 'behind', 'wide'] as const", "['cockpit', 'chase', 'wide'] as const", UI],
  ['leaving the room asks nothing', 'src/ui/rolePanel.ts', "button('Leave room', 'btn', () => this.askLeave('room'))", "button('Leave room', 'btn', () => this.actions.leaveRoom())", UI],
];
const from = Number(process.argv[2] ?? 0), to = Number(process.argv[3] ?? list.length);
for (let i = from; i < Math.min(to, list.length); i++) {
  const [what, file, a, b, tests] = list[i], text = readFileSync(file, 'utf8');
  if (text.split(a).length !== 2) { console.log(`#${i} ${what}: THE TEXT IS NOT THERE ONCE`); continue; }
  writeFileSync(file, text.replace(a, () => b)); let r;
  try { r = spawnSync(`npx vitest run ${tests} --reporter=json --outputFile=/tmp/zz-${i}.json`, { shell: true, encoding: 'utf8', timeout: 900_000, maxBuffer: 1 << 28 }); } finally { writeFileSync(file, text); }
  try { const j = JSON.parse(readFileSync(`/tmp/zz-${i}.json`, 'utf8')), bad = j.testResults.flatMap((f) => f.assertionResults.filter((t) => t.status === 'failed').map((t) => `${f.name.split('/').slice(-1)[0]}: ${t.title}`)); console.log(`#${i} ${what}: ${bad.length === 0 ? 'NOBODY NOTICES' : `${bad.length} notice`} of ${j.numTotalTests}${bad.length ? `\n   ${bad.slice(0, 4).join('\n   ')}` : ''}`); }
  catch (e) { console.log(`#${i} ${what}: no result ${String(e).slice(0, 200)} ${(r?.stderr ?? '').slice(-400)}`); }
}
