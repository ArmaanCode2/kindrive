// Phase 7: a friend's car crashes right in front of you. Two players in Brave in one room; Ann crashes, Ben drives behind and watches.
// Nothing may be compiled on Ben's screen, and the wreck, the glass and the ragdoll have to look right by day and by night.
// Runs without a window; SHOW=1 shows it. Needs the page and the room server. Usage: node temp/tools/p7wreck.mjs [baseUrl]; SKIES=storm-night,clear-day TIER=high CAR=sports
import { pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = process.argv[2] ?? 'http://127.0.0.1:5173', out = 'temp/tools/out/p7/wreck', tier = process.env.TIER ?? 'high'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: process.env.SHOW !== '1', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = [], shots = []; let bad = 0;
const page = async (name) => { const p = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); p.on('console', (e) => { if (e.type() === 'error') errors.push(`${name}: ${e.text()}`); }); return p; };
try {
  for (const sky of (process.env.SKIES ?? 'storm-night,clear-day').split(',')) {
    const [weather, time] = sky.split('-'), ann = await page('Ann'), ben = await page('Ben');
    await ann.goto(`${base}/?tier=low`); await ann.waitForFunction(() => window.__store && window.__game, null, { timeout: 30000 }); await ann.evaluate((car) => __store.update({ driving: { car } }), process.env.CAR ?? 'sports');
    await ann.getByPlaceholder('What friends call you').fill('Ann'); await ann.getByRole('button', { name: 'Create room' }).click(); await ann.waitForURL(/\/r\//);
    await ann.locator('[data-act=fold-road]').click(); await ann.locator('[data-act=sky-weather]:visible').selectOption(weather); await ann.locator('[data-act=sky-time]:visible').selectOption(time);
    await ben.goto(`${ann.url()}?tier=${tier}`); await ben.getByPlaceholder('What friends call you').fill('Ben'); await ben.locator('[data-act=join]').click(); await ben.locator('[data-act=ready]').waitFor({ timeout: 20000 });
    for (const p of [ann, ben]) await p.locator('[data-act=ready]').click();
    for (const p of [ann, ben]) await p.waitForFunction(() => __app.currentSession?.driving && __app.currentSession.runMs() > 300, null, { timeout: 20000 });
    // Both in the same lane at 90 km/h, Ben 22 m behind.
    const put = (p, ahead) => p.evaluate((ahead) => { const g = __game, r = g.sim.road, z = 400 + ahead, turn = Math.atan(r.lateralSlope(z)) / 2; g.sim.restoreCar({ px: r.pointAt(z, -6.2).x, py: r.elevation(z) + 0.6, pz: r.pointAt(z, -6.2).z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: 25 * Math.sin(2 * turn), vy: 0, vz: 25 * Math.cos(2 * turn), wx: 0, wy: 0, wz: 0 }); }, ahead);
    await Promise.all([put(ann, 22), put(ben, 0)]); for (const p of [ann, ben]) await p.keyboard.down('w'); await ann.waitForTimeout(1500);
    await ben.evaluate(() => { const g = __game; window.__before = new Set(g.renderer.info.programs.map((x) => x.cacheKey)); window.__long = 0; let last = performance.now(); const tick = (t) => { window.__long = Math.max(window.__long, t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
    await ann.evaluate(() => __game.debugCrash()); await ben.waitForFunction(() => __game.crash.wrecks.hasPlayer(0), null, { timeout: 6000 }); await ben.keyboard.up('w');
    // Ben right behind the wreck, as fast as it is; later standing there.
    const behind = (metres, speed) => ben.evaluate(([metres, speed]) => { const g = __game, r = g.sim.road, w = { ...g.wreckPose }, s = __app.currentSession; g.crash.wrecks.playerPose(0, s.timelineMs(), performance.now(), g.wreckModel, w); const z = w.pz - metres, turn = Math.atan(r.lateralSlope(z)) / 2; g.sim.restoreCar({ px: w.px - 1.5, py: r.elevation(z) + 0.6, pz: z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: 0, vy: 0, vz: speed, wx: 0, wy: 0, wz: 0 }); }, [metres, speed]);
    await behind(8, 24);
    for (const [i, wait] of [60, 350, 2600].entries()) { if (i === 2) { await ben.waitForTimeout(2600); await behind(5, 0); await ben.keyboard.down(' '); } await ben.waitForTimeout(i === 2 ? 500 : wait); const file = `${out}/${sky}-${i}.jpg`; await ben.screenshot({ path: file, type: 'jpeg', quality: 88 }); shots.push([`${sky}, picture ${i + 1} after the crash`, file]); }
    const r = await ben.evaluate(() => ({ fresh: __game.renderer.info.programs.filter((x) => !window.__before.has(x.cacheKey)).map((x) => x.name + '/' + x.cacheKey.slice(0, 60)), long: Math.round(window.__long), dolls: __game.crashSim.ragdollCount() }));
    if (r.fresh.length) bad++; console.log(`${sky} ${tier}: new programs ${r.fresh.length ? r.fresh.join(' | ') : 'none'}, longest frame ${r.long} ms (pictures included), ragdolls ${r.dolls}`);
    await ann.context().close(); await ben.context().close();
  }
  const sheet = await (await browser.newContext({ viewport: { width: 1920, height: 200 } })).newPage();
  await sheet.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(3,632px);gap:4px">${shots.map(([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}"><figcaption>${t}</figcaption></figure>`).join('')}</body>`);
  await sheet.screenshot({ path: `${out}/sheet.jpg`, type: 'jpeg', quality: 88, fullPage: true });
} catch (e) { bad++; console.log('ERROR', String(e?.stack ?? e).slice(0, 700)); } finally { console.log('errors:', errors.length ? errors.slice(0, 4) : 'none', bad ? `${bad} BAD` : 'all ok'); await browser.close(); }
