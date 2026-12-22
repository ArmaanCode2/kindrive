// Phase 6 in Brave with a pretend gamepad and with keys: driving, gears on LB/RB, aids switched while driving.
// Usage: node temp/tools/p6pad.mjs [baseUrl]
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, base = process.argv[2] ?? 'http://127.0.0.1:5173';
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: false, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = [];
try {
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (e) => { if (e.type() === 'error') errors.push(e.text()); });
  await p.addInitScript(() => { window.__pad = { connected: true, mapping: 'standard', id: 'test', index: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; navigator.getGamepads = () => [window.__pad]; });
  await p.goto(`${base}/?solo&tier=mid`); await p.waitForFunction(() => window.__game, null, { timeout: 20000 }); await p.waitForTimeout(1000);
  const see = (what) => p.evaluate((w) => { const g = __game.sim, s = g.snapshot, c = g.car, z = s.carCurr.z + s.originZ, q = s.carCurr, t = g.road.tangent(z); let a = 2 * Math.atan2(q.qy, q.qw) - Math.atan2(t.x, t.z); a = Math.atan2(Math.sin(a), Math.cos(a)); return `${w}: ${Math.round(s.speed * 3.6)} km/h, gear ${s.gear}, ${Math.round(s.rpm)} rpm, nose ${(a * 57.3).toFixed(1)} deg off the road, wheels ${(s.wheels[0].steer * 57.3).toFixed(1)} deg, up ${(1 - 2 * (q.qx * q.qx + q.qz * q.qz)).toFixed(2)}`; }, what);
  const btn = (i, v) => p.evaluate(([i, v]) => { __pad.buttons[i] = { pressed: v > 0.5, value: v }; }, [i, v]); const stick = (x) => p.evaluate((x) => { __pad.axes[0] = x; }, x);
  await btn(7, 1); await p.waitForTimeout(3000); console.log(await see('pad, full throttle 3 s'));
  await btn(7, 0.4); await stick(0.35); await p.waitForTimeout(400); console.log(await see('stick a third right')); await stick(-0.35); await p.waitForTimeout(400); await stick(0); await p.waitForTimeout(700); console.log(await see('back to the middle'));
  await p.evaluate(() => __store.update({ driving: { gearbox: 'manual' } })); await p.waitForTimeout(200); console.log(await see('switched to manual'));
  await btn(5, 1); await p.waitForTimeout(400); await btn(5, 0); console.log(await see('RB')); await btn(4, 1); await p.waitForTimeout(400); await btn(4, 0); console.log(await see('LB'));
  await p.evaluate(() => __store.update({ driving: { gearbox: 'auto', abs: false, traction: false, stability: false, steering: false } })); await p.waitForTimeout(300); console.log(await see('automatic, all aids off'));
  await p.evaluate(() => __store.update({ driving: { abs: true, traction: true, stability: true, steering: true } })); await btn(7, 0); await btn(6, 1); await p.waitForTimeout(900); console.log(await see('braking 0.9 s'));
  await p.waitForTimeout(3500); console.log(await see('brake held on')); await btn(6, 0); await btn(7, 1); await p.waitForTimeout(1500); console.log(await see('forward again'));
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 600)); } finally { console.log('errors:', errors.length ? errors.slice(0, 5) : 'none'); await browser.close(); }
