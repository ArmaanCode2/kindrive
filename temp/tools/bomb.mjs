// Pass the Bomb with three players in Brave: the wait, the drop, the sign, inside and outside, a pass in the air, R, the bang near and far, the last bomb, the results.
// TIER=high|mid|low SKY=clear-day|clear-night|... BASE=http://127.0.0.1:5173 node temp/tools/bomb.mjs name. Needs the page server and the room (8787) of the same commit. About 90 s.
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const name = process.argv[2] ?? 'a', tier = process.env.TIER ?? 'high', sky = process.env.SKY ?? 'clear-day', local = process.env.LOCALAPPDATA, out = 'temp/tools/out/bomb', base = process.env.BASE ?? 'http://127.0.0.1:5173';
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m; mkdirSync(out, { recursive: true });
const args = ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args });
const errors = [], pics = []; let bad = 0; const ok = (n, y, x = '') => { if (!y) bad++; console.log(`${y ? 'ok  ' : 'BAD '} ${n}: ${x}`); };
const page = async (who, size) => { const p = await (await browser.newContext({ viewport: size, reducedMotion: process.env.CALM ? 'reduce' : 'no-preference' })).newPage(); p.on('pageerror', (e) => errors.push(`${who}: ${e.stack?.slice(0, 400)}`)); p.on('console', (e) => { if (e.type() === 'error' || /THREE/.test(e.text())) errors.push(`${who}: ${e.text().slice(0, 200)}`); }); return p; };
const shot = async (p, n) => { const f = `${out}/${name}-${n}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 88 }); pics.push(f); };
/** Drives along `lane` (metres beside the middle) at __v; with __to, after that car and into it. */
const autopilot = (p, lane) => p.evaluate((lane) => { const g = __game, s = g.sim, r = s.road, step = s.step.bind(s); window.__v = 28; window.__lane = lane; window.__to = -1;
  s.step = (input) => { const c = s.car.body.translation(), q = s.car.body.rotation(), z = c.z + s.physics.originZ, l = s.car.body.linvel(), sp = Math.hypot(l.x, l.z), t = window.__to >= 0 ? __app.currentSession.remotes[window.__to] : null; let off = window.__lane, v = window.__v;
    if (t?.visible) { off = r.offsetAt(t.pose.px, t.pose.pz); v = Math.hypot(t.pose.vx, t.pose.vz) + 3 + 0.3 * Math.max(0, t.pose.pz - z - 5); }
    const to = r.pointAt(z + 12 + 0.6 * sp, off), h = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); let e = Math.atan2(to.x - c.x, to.z - z) - h; if (e > Math.PI) e -= 2 * Math.PI; if (e < -Math.PI) e += 2 * Math.PI;
    const d = v - sp; step({ ...input, steer: Math.max(-1, Math.min(1, e * 3)), throttle: Math.max(0, Math.min(1, 0.25 + 0.4 * d)), brake: d < -2 ? 0.4 : 0, analog: true }); }; }, lane);
const bomb = (p) => p.evaluate(() => { const s = __app.currentSession, b = s.bomb; return { t: Math.round(s.runMs()), you: s.you, holder: s.holder, left: __game.bombKit ? Math.round(__game.bombKit.show.left) : null, passes: b?.passes, n: b?.n, holds: b?.holds.length, sign: document.querySelector('.bomb-words')?.parentElement.innerText.replace(/\s+/g, ' '), toast: document.querySelector('.hud-toast').hidden ? '' : document.querySelector('.hud-toast').innerText.replace(/\s+/g, ' ') }; });
const until = (p, f, arg, ms = 40000) => p.waitForFunction(f, arg, { timeout: ms, polling: 30 });
try {
  const size = { width: 960, height: 540 }, all = await Promise.all([page('Ann', size), page('Ben', size), page('Cid', size)]), [ann, ben, cid] = all;
  await ann.goto(`${base}/?tier=${tier}&sky=${sky}`); await ann.getByPlaceholder('What friends call you').fill('Ann', { timeout: 60000 }); await ann.locator('[data-act=create]').click(); await ann.waitForURL(/\/r\//);
  const link = ann.url() + `?tier=low&sky=${sky}`; await Promise.all([[ben, 'Ben'], [cid, 'Cid']].map(async ([p, who]) => { await p.goto(link); await p.locator('[data-act=join]:visible').waitFor({ timeout: 40000 }); await p.getByPlaceholder('What friends call you').fill(who); await p.locator('[data-act=join]').click(); await p.locator('[data-act=ready]').waitFor({ timeout: 20000 }); }));
  await ann.locator('[data-act=mode]').selectOption('bomb'); await ann.locator('[data-act=traffic]').selectOption('light').catch(() => {}); await ann.waitForTimeout(400); await shot(ann, 'lobby');
  await Promise.all(all.map((p) => p.locator('[data-act=ready]:visible').click({ timeout: 20000 }))); await until(ann, () => __app.currentSession?.runMs() > 200, null, 60000);
  await Promise.all([autopilot(ann, -2.9), autopilot(ben, -6.2), autopilot(cid, -9.5)]);
  await until(ann, () => __app.currentSession.runMs() > 2500); await shot(ann, 'wait');
  await until(ann, () => __app.currentSession.holder >= 0); await ann.waitForTimeout(300); await Promise.all(all.map((p, i) => shot(p, `drop-${i}`))); await ann.waitForTimeout(900);
  const slots = await Promise.all(all.map((p) => p.evaluate(() => __app.currentSession.you))), who = async () => slots.indexOf(await ann.evaluate(() => __app.currentSession.holder));
  let h = await who(); console.log('first', h, JSON.stringify(await bomb(all[h])), JSON.stringify(await bomb(all[(h + 1) % 3])));
  await Promise.all([shot(all[h], 'holder'), shot(all[(h + 1) % 3], 'other')]);
  await all[h].keyboard.press('c'); await all[h].waitForTimeout(250); await shot(all[h], 'holder-view2'); await all[h].keyboard.press('c'); await all[h].waitForTimeout(250); await shot(all[h], 'holder-view3'); for (let i = 0; i < 4 && (await all[h].evaluate(() => __game.rig.mode)) !== 'chase'; i++) { await all[h].keyboard.press('c'); await all[h].waitForTimeout(80); }
  // Rams the next one.
  const target = h === 1 ? 2 : 1, third = 3 - h - target; // (the one in the next lane)
   await all[h].evaluate((to) => { window.__to = to; }, slots[target]); await until(all[target], (you) => __app.currentSession.holder === you, slots[target], 25000);
  await Promise.all([shot(all[h], 'flies-giver'), shot(all[target], 'flies-getter'), shot(all[third], 'flies-third')]); await all[h].evaluate(() => { window.__to = -1; }); await all[target].waitForTimeout(700);
  await Promise.all([shot(all[h], 'passed-giver'), shot(all[target], 'passed-getter')]); console.log('passed', JSON.stringify(await Promise.all(all.map(bomb))));
  h = target; await all[h].evaluate(() => { window.__v = 24; });
  await until(all[h], () => __game.bombKit.show.left < 3000 && __game.bombKit.show.left > 0, null, 32000); await Promise.all([shot(all[h], 'hurry-holder'), shot(all[third], 'hurry-other')]);
  await until(all[third], () => __game.bombKit.show.banged >= 0, null, 8000); await Promise.all(all.map((p, i) => shot(p, `bang-a${i}`))); await all[h].waitForTimeout(350); await Promise.all(all.map((p, i) => shot(p, `bang-b${i}`))); await all[h].waitForTimeout(1500); await Promise.all(all.map((p, i) => shot(p, `bang-c${i}`)));
  console.log('banged', JSON.stringify(await Promise.all(all.map(bomb)))); ok('whoever had it is out', await ann.evaluate((s) => !['driving', 'paused'].includes(__app.currentSession.state.room.players.find((p) => p.id === s).status), slots[h]));
  await until(ann, () => __app.currentSession.holder >= 0, null, 9000); await ann.waitForTimeout(500); await shot(all[h], 'out-watches');
  await until(ann, () => __app.currentSession.state.room.phase === 'lobby', null, 60000); await ann.locator('.panel.results:visible').waitFor({ timeout: 15000 }); await Promise.all(all.map((p, i) => shot(p, `results-${i}`))); console.log('results', JSON.stringify(await ann.evaluate(() => document.querySelector('.panel.results')?.innerText.replace(/\s+/g, ' ').slice(0, 300))));
  ok('nothing of the bomb is left', await ann.evaluate(() => !__game.bombKit.on));
} catch (e) { bad++; console.log('ERROR', String(e?.stack ?? e).slice(0, 900)); } finally { console.log(errors.length ? [...new Set(errors)].slice(0, 8).join('\n') : 'no errors', bad ? `${bad} BAD` : 'all ok'); console.log(`${pics.length} pictures`); await browser.close(); }
