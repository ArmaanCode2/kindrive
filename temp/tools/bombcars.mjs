// The bomb on the roof of cars, two a round, each seen by its driver: outside, then inside. The second page is a small window with less movement asked for.
// TIER=high|mid|low SKY=clear-day|clear-night|... BASE=http://127.0.0.1:5173 node temp/tools/bombcars.mjs name alto,brz,ferrari,nano. Needs the page server and the room (8787) of the same commit. About 60 s for four cars.
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const name = process.argv[2] ?? 'a', tier = process.env.TIER ?? 'high', sky = process.env.SKY ?? 'clear-day', local = process.env.LOCALAPPDATA, out = 'temp/tools/out/bombcars', cars = (process.argv[3] ?? 'alto,ferrari').split(','), base = process.env.BASE ?? 'http://127.0.0.1:5173';
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m; mkdirSync(out, { recursive: true });
const args = ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args });
const errors = [], pics = []; let bad = 0; const ok = (n, y, x = '') => { if (!y) bad++; console.log(`${y ? 'ok  ' : 'BAD '} ${n}: ${x}`); };
const page = async (who, size) => { const p = await (await browser.newContext({ viewport: size, reducedMotion: who === 'Ben' ? 'reduce' : 'no-preference' })).newPage(); p.on('pageerror', (e) => errors.push(`${who}: ${e.stack?.slice(0, 400)}`)); p.on('console', (e) => { if (e.type() === 'error' || /THREE/.test(e.text())) errors.push(`${who}: ${e.text().slice(0, 200)}`); }); return p; };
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
  const both = await Promise.all([page('Ann', { width: 960, height: 540 }), page('Ben', { width: 560, height: 420 })]), [ann, ben] = both;
  await ann.goto(`${base}/?tier=${tier}&sky=${sky}`); await ann.getByPlaceholder('What friends call you').fill('Ann', { timeout: 60000 }); await ann.locator('[data-act=create]').click(); await ann.waitForURL(/\/r\//);
  await ben.goto(ann.url() + `?tier=low&sky=${sky}`); await ben.locator('[data-act=join]:visible').waitFor({ timeout: 40000 }); await ben.getByPlaceholder('What friends call you').fill('Ben'); await ben.locator('[data-act=join]').click(); await ben.locator('[data-act=ready]:visible').waitFor({ timeout: 40000 });
  await ann.locator('[data-act=mode]').selectOption('bomb'); await ann.locator('[data-act=traffic]').selectOption('light').catch(() => {}); await ann.waitForTimeout(300);
  for (let k = 0; k < cars.length; k += 2) {
    await Promise.all(both.map((p, i) => p.evaluate((c) => __app.currentSession.chooseCar(c), cars[k + i] ?? cars[0]))); await ann.waitForTimeout(400);
    const before = await ann.evaluate(() => __app.currentSession.state.room.run?.runId ?? -1);
    if (k === 0) await Promise.all(both.map((p) => p.locator('[data-act=ready]:visible').click({ timeout: 20000 }))); else await Promise.all(both.map((p) => p.evaluate(() => __app.currentSession.toggleRestart())));
    await Promise.all(both.map((p) => until(p, (id) => { const s = __app.currentSession; return s.state.room.run && s.state.room.run.runId !== id && s.runMs() > 200; }, before, 60000)));
    if (k === 0) await Promise.all([autopilot(ann, -2.9), autopilot(ben, -6.2)]); else await Promise.all(both.map((p) => p.evaluate(() => { window.__to = -1; })));
    await until(ann, () => __app.currentSession.holder >= 0); await ann.waitForTimeout(1200);
    const slots = await Promise.all(both.map((p) => p.evaluate(() => __app.currentSession.you)));
    let h = slots.indexOf(await ann.evaluate(() => __app.currentSession.holder));
    const look = async () => { await shot(both[h], `${cars[k + h]}-out`); await both[h].evaluate(() => __game.rig.setMode?.('cockpit')); await both[h].waitForTimeout(250); await shot(both[h], `${cars[k + h]}-in`); await both[h].evaluate(() => __game.rig.setMode?.('chase')); };
    await look();
    await both[h].evaluate((to) => { window.__to = to; }, slots[1 - h]); await until(ann, (you) => __app.currentSession.holder === you, slots[1 - h], 24000); await both[h].evaluate(() => { window.__to = -1; }); h = 1 - h; await both[h].waitForTimeout(1200); await look();
    ok(`${cars[k]} and ${cars[k + 1]}`, true);
  }
} catch (e) { bad++; console.log('ERROR', String(e?.stack ?? e).slice(0, 700)); } finally { console.log(errors.length ? [...new Set(errors)].slice(0, 8).join('\n') : 'no errors', bad ? `${bad} BAD` : 'all ok'); console.log(`${pics.length} pictures`); await browser.close(); }
