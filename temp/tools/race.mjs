// Race mode with two players in Brave: the leader picks a strict or an open race of 5 km, both drive, both go through the gate, results, rematch.
// The cars are put before the gate once the run is old enough for the room to believe it (100 m/s). Needs 5173 and 8787. node temp/tools/race.mjs
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, out = 'temp/tools/out/p8', base = 'http://127.0.0.1:5173', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m; mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = []; let bad = 0; const ok = (n, y, x = '') => { if (!y) bad++; console.log(`${y ? 'ok  ' : 'BAD '} ${n}: ${x}`); };
const page = async (who) => { const p = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage(); p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); p.on('console', (e) => { if (e.type() === 'error' || /THREE/.test(e.text())) errors.push(`${who}: ${e.text().slice(0, 200)}`); }); return p; };
const join = async (p, url, name) => { await p.goto(url); await p.locator('[data-act=join]:visible').waitFor({ timeout: 40000 }); await p.getByPlaceholder('What friends call you').fill(name); await p.locator('[data-act=join]').click(); await p.locator('[data-act=ready]').waitFor({ timeout: 20000 }); };
const pics = [], shot = async (p, name) => { const f = `${out}/race-${name}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 85 }); pics.push(f); };
const put = (p, before, v, lane) => p.evaluate(([before, v, lane]) => { const s = __game.sim, z = 5020 - before, r = s.road, a = Math.atan(r.lateralSlope(z)), pt = { x: 0, y: 0, z: 0 }; r.pointAt(z, -(1.2 + (2 - lane + 0.5) * 3.35), pt); s.restoreCar({ px: pt.x, py: pt.y + 0.62, pz: pt.z, qx: 0, qy: Math.sin(a / 2), qz: 0, qw: Math.cos(a / 2), vx: Math.sin(a) * v, vy: 0, vz: Math.cos(a) * v, wx: 0, wy: 0, wz: 0 }); __game.afterRestart(); }, [before, v, lane]);
const at = (p, ms) => p.waitForFunction((ms) => __app.currentSession.runMs() > ms, ms, { timeout: 90000 });
const text = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); return e && !e.hidden && !e.closest('[hidden]') ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, s);
try {
  const [ann, ben] = await Promise.all(['Ann', 'Ben'].map(page));
  await ann.goto(`${base}/?tier=mid&sky=clear-day`); await ann.getByPlaceholder('What friends call you').fill('Ann', { timeout: 40000 }); await ann.locator('[data-act=create]').click(); await ann.waitForURL(/\/r\//); const link = ann.url() + '?tier=mid&sky=clear-day';
  await join(ben, link, 'Ben');
  await ann.locator('[data-act=race-length]').selectOption('5'); await ben.waitForFunction(() => document.querySelector('[data-act=race-length]')?.value === '5', null, { timeout: 8000 });
  ok('only the leader can choose', await ben.locator('[data-act=race-length]').isDisabled() && !(await ann.locator('[data-act=race-length]').isDisabled())); await shot(ann, 'lobby');
  for (const p of [ann, ben]) await p.locator('[data-act=ready]').click(); await Promise.all([ann, ben].map((p) => at(p, 200)));
  await Promise.all([ann.keyboard.down('w'), ben.waitForTimeout(700).then(() => ben.keyboard.down('w'))]); await at(ann, 5000);
  const early = [await text(ann, '.run-race'), await text(ben, '.run-race')]; ok('places while driving', /1st of 2/.test(early[0]) && /2nd of 2/.test(early[1]), early.join(' | ')); await shot(ben, 'driving');
  await Promise.all([ann.keyboard.up('w'), ben.keyboard.up('w')]); await at(ann, 50500);
  await put(ann, 260, 30, 1); await ann.waitForTimeout(500); await shot(ann, 'gate-far'); await put(ann, 70, 32, 1); await ann.waitForTimeout(700); await shot(ann, 'gate'); await ann.waitForFunction(() => __app.currentSession.state.room.players[0].finish > 0, null, { timeout: 12000 });
  await ann.waitForTimeout(350); const won = await text(ann, '.hud-toast'), top = await text(ann, '.run-race'); ok('the winner is told', /You win/.test(won) && /1st/.test(top) && /finished/.test(top), `${won} | ${top}`); await shot(ann, 'won');
  const wait = await text(ben, '.run-race'); ok('the other sees when it ends', /race ends in (6|5)\d s/.test(wait), wait); await shot(ben, 'waiting');
  await put(ben, 60, 32, 0); await ben.waitForFunction(() => __app.currentSession.state.room.players[1].finish > 0, null, { timeout: 12000 }); await ben.waitForTimeout(300); const second = await text(ben, '.hud-toast'); ok('second place', /2nd place/.test(second), second);
  const t0 = Date.now(); await Promise.all([ann, ben].map((p) => p.locator('.panel.results:visible').waitFor({ timeout: 25000 }))); ok('results soon after the last one is in', Date.now() - t0 < 15000, `${Date.now() - t0} ms`);
  const table = [await text(ann, '.panel.results'), await text(ben, '.panel.results')]; ok('results of a race, the same order for both', table.every((t) => /Race results/.test(t) && t.indexOf('Ann') < t.indexOf('Ben') && /Rematch/.test(t)), table[0]); await shot(ben, 'results');
  for (const p of [ann, ben]) await p.locator('[data-act=results-ready]').click(); await Promise.all([ann, ben].map((p) => at(p, 200))); ok('rematch is a race again', await ann.evaluate(() => __app.currentSession.timelineRace.km) === 5);
} catch (e) { bad++; console.log('ERROR', String(e?.stack ?? e).slice(0, 700)); } finally { console.log(errors.length ? [...new Set(errors)].slice(0, 6).join('\n') : 'no errors', bad ? `${bad} BAD` : 'all ok'); console.log(pics.join(' ')); await browser.close(); }
