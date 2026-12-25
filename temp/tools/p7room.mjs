// Phase 7 in Brave, two players in a room: the menu, settings and lobby with the weather choice, and whether both browsers show the same
// sky, wetness and the right car for each other. Usage: node temp/tools/p7room.mjs [baseUrl] [outDir]; SKY=storm-night
// Runs without a window; SHOW=1 shows it.
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = process.argv[2] ?? 'http://127.0.0.1:5173', out = process.argv[3] ?? 'temp/tools/out/p7/room'; mkdirSync(out, { recursive: true });
const [weather, time] = (process.env.SKY ?? 'storm-night').split('-');
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: process.env.SHOW !== '1', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = []; let bad = 0;
const ok = (name, yes, extra = '') => { if (!yes) bad++; console.log(`${yes ? 'ok  ' : 'BAD '} ${name}${extra ? ': ' + extra : ''}`); };
const page = async (name, w, h) => { const p = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage(); p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); p.on('console', (e) => { if (e.type() === 'error') errors.push(`${name}: ${e.text()}`); }); return p; };
const shot = (p, n) => p.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 88 });
try {
  const ann = await page('Ann', 1280, 720), ben = await page('Ben', 1280, 720);
  await ann.goto(`${base}/?tier=mid`); await ann.locator('[data-act=sky-weather]:visible').waitFor({ timeout: 20000 }); await ann.waitForTimeout(900); await shot(ann, 'menu');
  await ann.locator('.settings-gear').click(); await ann.waitForTimeout(500); await shot(ann, 'settings');
  await ann.evaluate(() => { const d = [...document.querySelectorAll('*')].find((e) => e.scrollHeight > e.clientHeight + 40 && getComputedStyle(e).overflowY.match(/auto|scroll/) && e.offsetParent); if (d) d.scrollTop = 330; }); await ann.waitForTimeout(200); await shot(ann, 'settings-lower');
  await ann.keyboard.press('Escape'); await ann.waitForTimeout(300);
  await ann.getByPlaceholder('What friends call you').fill('Ann'); await ann.getByRole('button', { name: 'Create room' }).click(); await ann.waitForURL(/\/r\//);
  await ben.goto(ann.url() + '?tier=mid'); await ben.getByPlaceholder('What friends call you').fill('Ben'); await ben.locator('[data-act=join]').click();
  await ben.locator('[data-act=ready]').waitFor({ timeout: 20000 });
  for (const p of [ann, ben]) await p.locator('[data-act=fold-road]').click();
  ok('only the leader can pick the weather', await ann.locator('[data-act=sky-weather]:visible').isEnabled() && !(await ben.locator('[data-act=sky-weather]:visible').isEnabled().catch(() => false)));
  await ann.locator('[data-act=sky-weather]:visible').selectOption(weather); await ann.locator('[data-act=sky-time]:visible').selectOption(time);
  await ben.evaluate(() => __store.update({ driving: { car: 'sports' } })); await ann.waitForTimeout(900);
  await shot(ann, 'lobby-leader'); await shot(ben, 'lobby-friend');
  for (const p of [ann, ben]) await p.locator('[data-act=ready]').click();
  for (const p of [ann, ben]) await p.waitForFunction(() => __app.currentSession?.driving && __app.currentSession.runMs() > 300, null, { timeout: 20000 });
  for (const p of [ann, ben]) await p.keyboard.down('w');
  await ann.waitForTimeout(4500);
  const state = (p) => p.evaluate(() => { const g = __game, s = __app.currentSession; return { sky: g.sim.sky, seed: g.sim.trafficSeed, road: [g.sim.road.seed, ...[500, 1500, 4000].map((z) => +g.sim.road.lateral(z).toFixed(4))], ms: s.runMs(), c: { ...g.conditions }, car: g.sim.car.spec.id, others: [0, 1, 2, 3].map((i) => s.carOf(i)) }; });
  const [a, b] = await Promise.all([state(ann), state(ben)]); await Promise.all([shot(ann, 'drive-leader'), shot(ben, 'drive-friend')]);
  ok('both have the sky the leader picked', JSON.stringify(a.sky) === JSON.stringify(b.sky) && a.sky.weather === weather && a.sky.time === time, JSON.stringify([a.sky, b.sky]));
  ok('same seed', a.seed === b.seed); ok('the same road, and the run\'s own', JSON.stringify(a.road) === JSON.stringify(b.road), JSON.stringify(a.road)); ok('same rain and wetness', Math.abs(a.c.rain - b.c.rain) < 0.02 && Math.abs(a.c.wet - b.c.wet) < 0.02, `${a.c.rain.toFixed(3)} ${b.c.rain.toFixed(3)}, wet ${a.c.wet.toFixed(3)} ${b.c.wet.toFixed(3)}`);
  ok('each knows the other\'s car', a.others.includes('sports') && b.car === 'sports' && JSON.stringify(a.others) === JSON.stringify(b.others), JSON.stringify([a.car, b.car, a.others]));
} catch (e) { bad++; console.log('ERROR', String(e?.stack ?? e).slice(0, 700)); } finally { console.log('errors:', errors.length ? errors.slice(0, 5) : 'none', bad ? `${bad} BAD` : 'all ok'); await browser.close(); }
