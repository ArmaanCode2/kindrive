// Phase 6 in Brave, in a room: the car of a run survives a reload, and the steering wheel in the cockpit moves smoothly
// in a handbrake turn, for the driver and for a passenger. Usage: node temp/tools/p6room.mjs [baseUrl] [outDir]
// Nobody steers after the turn, so now and then the car rolls into the barrier (reported): SLIDE=0 checks the reload alone.
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = process.argv[2] ?? 'http://127.0.0.1:5173', out = process.argv[3] ?? 'temp/tools/out/p6'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: false, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = [];
const page = async (name) => { const p = await (await browser.newContext({ viewport: { width: 900, height: 560 } })).newPage(); p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); p.on('console', (e) => { if (e.type() === 'error') errors.push(`${name}: ${e.text()}`); }); return p; };
const car = (p) => p.evaluate(() => ({ car: __game.sim.car.spec.id, chosen: __store.get().driving.car, kmh: Math.round(__game.sim.snapshot.speed * 3.6), run: __app.currentSession.state.room.run?.runId, status: __app.currentSession.state.room.players.map((q) => q.status).join() }));
const crashes = (p) => p.evaluate(() => { window.__crash = ''; const sim = __game.sim, step = sim.step.bind(sim); sim.step = (i) => { const had = !!sim.snapshot.crash, v = sim.snapshot.speed; step(i); if (!had && sim.snapshot.crash) __crash += `crash at run time ${sim.snapshot.runTime.toFixed(1)} s from ${(v * 3.6).toFixed(0)} km/h `; }; });
const driving = (p) => p.waitForFunction(() => __app.currentSession?.driving && __app.currentSession.runMs() > 300, null, { timeout: 20000 });
/** The steering wheel as drawn (rad), frame by frame, beside the driver's real front wheels. */
const watch = (p) => p.evaluate(() => { window.__w = []; const f = () => { __w.push([performance.now(), __game.focusSteer, __game.focusSpeed]); window.__raf = requestAnimationFrame(f); }; f(); });
const judge = (p, who) => p.evaluate((who) => { cancelAnimationFrame(__raf); let most = 0, flips = 0, last = 0, hi = -9, lo = 9; for (let i = 1; i < __w.length; i++) { const d = (__w[i][1] - __w[i - 1][1]) * 2.5 * 57.3; most = Math.max(most, Math.abs(d)); if (Math.abs(d) > 2) { if (last && Math.sign(d) !== last) flips++; last = Math.sign(d); } hi = Math.max(hi, __w[i][1]); lo = Math.min(lo, __w[i][1]); } return `${who}: ${__w.length} frames, wheel between ${(lo * 143).toFixed(0)} and ${(hi * 143).toFixed(0)} deg, largest step ${most.toFixed(1)} deg in a frame, ${flips} changes of direction`; }, who);
try {
  const ann = await page('Ann'), ben = await page('Ben');
  await ann.goto(`${base}/?tier=low`); await ann.getByPlaceholder('What friends call you').fill('Ann'); await ann.getByRole('button', { name: 'Create room' }).click(); await ann.waitForURL(/\/r\//);
  await ben.goto(ann.url() + '?tier=low'); await ben.getByPlaceholder('What friends call you').fill('Ben'); await ben.locator('[data-act=join]').click();
  await ben.locator('button[data-car="0"][data-seat="1"]').click({ timeout: 20000 }); await ben.waitForTimeout(400);
  for (const p of [ann, ben]) await p.locator('[data-act=ready]').click();
  await driving(ann); await crashes(ann); await ann.keyboard.down('w'); await ann.waitForTimeout(2600);
  for (const p of [ann, ben]) for (let i = 0; i < 3 && await p.evaluate(() => __game.rig.mode) !== 'cockpit'; i++) { await p.keyboard.press('c'); await p.waitForTimeout(200); }
  if (process.env.SLIDE === '0') await ann.keyboard.up('w'); else {
  await ann.waitForTimeout(600); await watch(ann); await watch(ben);
  // Towards the middle of the road, where there is room: the guard rail is close on the other side.
  // Towards the middle of the road, where there is room. The keys are timed inside the page: a screenshot takes longer
  // than the whole turn, and with the handbrake held that long any car spins into the barrier.
  await ann.keyboard.up('w');
  const turn = ann.evaluate(async () => { const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true })), wait = (ms) => new Promise((r) => setTimeout(r, ms)); key('keydown', 'KeyA'); await wait(100); key('keydown', 'Space'); await wait(250); key('keyup', 'Space'); key('keyup', 'KeyA'); key('keydown', 'KeyD'); await wait(300); key('keyup', 'KeyD'); });
  await ann.waitForTimeout(350); await Promise.all([ann.screenshot({ path: `${out}/slide-driver.png` }), ben.screenshot({ path: `${out}/slide-passenger.png` })]); await turn; await ann.waitForTimeout(700);
  console.log(await judge(ann, 'driver')); console.log(await judge(ben, 'passenger'));
  }
  await ann.keyboard.down('s'); await ann.waitForFunction(() => Math.abs(__game.sim.snapshot.speed) < 1, null, { timeout: 8000 }).catch(() => {}); await ann.keyboard.up('s');
  console.log('before the reload', JSON.stringify(await car(ann)), await ann.evaluate(() => __crash) || 'no crash');
  await ann.evaluate(() => __store.update({ driving: { car: 'sports' } })); await ann.waitForTimeout(300); await ann.reload(); await driving(ann).catch(() => console.log('NOT driving after the reload')); await crashes(ann); await ann.waitForTimeout(700);
  console.log('after the reload ', JSON.stringify(await car(ann)));
  const first = (await car(ann)).run;
  for (const p of [ann, ben]) { await p.bringToFront(); await p.keyboard.press('r'); await p.waitForTimeout(300); }
  await ann.waitForFunction((r) => __app.currentSession.state.room.run?.runId !== r && __app.currentSession.driving, first, { timeout: 15000 }).catch(async () => console.log('no new run seen', await ann.evaluate(() => __crash))); await ann.waitForTimeout(800);
  console.log('the next run     ', JSON.stringify(await car(ann)));
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 700)); } finally { console.log('errors:', errors.length ? errors.slice(0, 5) : 'none'); await browser.close(); }
