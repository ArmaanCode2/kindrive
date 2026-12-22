// Phase 6 in Brave: the car row in the menu and the lobby, the Driving settings, gears by hand, HUD and cockpit.
// Usage: node temp/tools/p6check.mjs [baseUrl] [outDir]
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = process.argv[2] ?? 'http://127.0.0.1:5173', out = process.argv[3] ?? 'temp/tools/out/p6'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: false, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = [];
const car = (p) => p.evaluate(() => { const s = __game.sim.snapshot, c = __game.sim.car; return { car: c.spec.id, kmh: Math.round(s.speed * 3.6), gear: s.gear, rpm: Math.round(s.rpm), hud: document.querySelector('.hud-engine b').textContent, bar: document.querySelector('.hud-engine i i').style.transform, aids: Object.entries(c.assists).filter(([, on]) => !on).map(([k]) => k).join() || 'all on', manual: c.drivetrain.manual }; });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (e) => { if (e.type() === 'error' || (e.type() === 'warning' && !/GPU stall|GL Driver/.test(e.text()))) errors.push(e.text()); });
  await p.goto(`${base}/?tier=mid`); await p.locator('[data-act=solo]').waitFor(); await p.waitForTimeout(800); await p.screenshot({ path: `${out}/menu.png` });
  await p.locator('.panel.menu [data-act=car-sports]').click(); console.log('chosen in the menu:', await p.evaluate(() => __store.get().driving.car));
  await p.locator('[data-act=solo]').click(); await p.waitForTimeout(700); console.log('before the start', JSON.stringify(await car(p)));
  await p.keyboard.down('w'); await p.waitForTimeout(3500); console.log('3.5 s full throttle', JSON.stringify(await car(p))); await p.screenshot({ path: `${out}/chase.png` });
  await p.keyboard.press('c'); await p.keyboard.press('c'); await p.waitForTimeout(400); if (await p.evaluate(() => __game.rig.mode) !== 'cockpit') await p.keyboard.press('c'); await p.waitForTimeout(900); await p.screenshot({ path: `${out}/cockpit.png` });
  await p.keyboard.up('w'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.evaluate(() => __store.update({ driving: { gearbox: 'manual', car: 'sedan', traction: false } })); await p.keyboard.press('Escape'); await p.waitForTimeout(200); await p.keyboard.press('r'); await p.waitForTimeout(500);
  await p.keyboard.down('w'); await p.waitForTimeout(3000); const a = await car(p); await p.keyboard.press('e'); await p.waitForTimeout(700); const b = await car(p); await p.keyboard.press('q'); await p.waitForTimeout(500); const c = await car(p); await p.keyboard.up('w');
  console.log('by hand, first gear 3 s', JSON.stringify(a)); console.log('  after E', JSON.stringify(b)); console.log('  after Q', JSON.stringify(c)); console.log('  hint:', await p.locator('.hud-hint').textContent());
  await p.locator('button[aria-label*="ettings"]').first().click(); await p.waitForTimeout(300); await p.getByRole('tab', { name: 'Driving' }).click(); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/settings.png` });
  const q = await ctx.newPage(); q.on('pageerror', (e) => errors.push(e.message)); await q.setViewportSize({ width: 390, height: 700 });
  await q.goto(`${base}/?tier=low`); await q.getByPlaceholder('What friends call you').fill('Ann'); await q.screenshot({ path: `${out}/menu-small.png` }); await q.getByRole('button', { name: 'Create room' }).click(); await q.waitForURL(/\/r\//); await q.locator('.panel.lobby [data-act=car-hatchback]').click(); await q.waitForTimeout(500); await q.screenshot({ path: `${out}/lobby.png` });
  await q.getByRole('button', { name: /ready/i }).first().click(); await q.waitForFunction(() => __app.currentSession?.driving && __app.currentSession.runMs() > 200, null, { timeout: 15000 }); console.log('in the room:', JSON.stringify(await car(q)));
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 700)); } finally { console.log('errors or warnings:', errors.length ? errors.slice(0, 5) : 'none'); await browser.close(); }
