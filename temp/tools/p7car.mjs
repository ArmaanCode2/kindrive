// Phase 7: the three player cars from all sides, standing in the game's own light. node temp/tools/p7car.mjs [name]; SKY=clear-day TIER=high CARS=swift,fortuner,brz,porsche POLICE=1
// COLS: pictures in a row. Runs without a window; SHOW=1 shows it. AT_ONCE=3: so many cars side by side in the one browser.
import { pathToFileURL } from 'node:url';
import { readFileSync, mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'cars', out = 'temp/tools/out/p7'; mkdirSync(out, { recursive: true });
const cars = (process.env.CARS ?? 'swift,fortuner,brz,porsche,m8,scorpio,alto,wrangler,nano,ferrari,m4,amg').split(','), sky = process.env.SKY ?? 'clear-day';
const views = (process.env.ANGLES ?? '35,1.3,5.2;150,1.5,5.2;90,1.1,5.4;200,2.6,5').split(';').map((v) => v.split(',').map(Number)); // degrees around, height, distance
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: process.env.SHOW !== '1', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
const errors = new Set(), shots = [];
try {
  const one = async (car, shots) => { const p = await (await browser.newContext({ viewport: { width: 960, height: 600 } })).newPage();
  p.on('pageerror', (e) => errors.add(e.message.slice(0, 400))); p.on('console', (e) => { if (e.type() === 'error' || /THREE|shader/i.test(e.text())) errors.add(e.text().slice(0, 900)); });
    await p.goto(`${process.env.BASE ?? 'http://127.0.0.1:5173'}/?tier=${process.env.TIER ?? 'high'}&sky=${sky}`); await p.waitForFunction(() => window.__game?.mode === 'menu', null, { timeout: 40000 });
    await p.evaluate((car) => __store.update({ driving: { car } }), car); await p.getByRole('button', { name: 'Solo drive' }).click(); await p.waitForFunction(() => __game.mode === 'solo'); await p.waitForFunction(() => !/Getting the road ready/.test(document.body.innerText), null, { timeout: 40000 });
    await p.waitForFunction(([car, level]) => __game.carView.carId === car && __game.toMake.length === 0, [car], { timeout: 40000 }).catch(() => errors.add(`${car}: its model did not come`)); await p.waitForTimeout(500);
    // BRAKE=1: braking from speed, with all its brake lights.
    if (process.env.BRAKE === '1') { await p.keyboard.down('KeyW'); await p.waitForTimeout(3500); await p.keyboard.up('KeyW'); await p.keyboard.down('KeyS'); }
    // POLICE=1: as a police car with its lights on. DENT=0..1: as after a crash.
    if (process.env.POLICE === '1') { await p.evaluate(() => { for (const k of ['policeMask', 'policeLights']) Object.defineProperty(__game, k, { get: () => 255, set() {} }); __game.preparePolice(); }); await p.waitForTimeout(700); }
    await p.addStyleTag({ content: '#hud, .settings-gear, #ui { display: none !important }' });
    await p.evaluate(() => { const g = __game, c = g.rig.camera, V = c.position.constructor, up = g.rig.update.bind(g.rig); g.rig.update = (...a) => { const r = up(...a); if (window.__cam) { const [deg, h, d] = window.__cam, a2 = deg * Math.PI / 180, at = new V(...(window.__aim ?? [0, 0.1, 0])).applyQuaternion(g.rot).add(g.pos), o = new V(Math.sin(a2) * d, h - 0.5, Math.cos(a2) * d).applyQuaternion(g.rot).add(g.pos); c.position.copy(o); c.lookAt(at); c.fov = 38; c.updateProjectionMatrix(); c.updateMatrixWorld(); } return r; }; });
    for (const v of views) { await p.evaluate((v) => { window.__cam = v; }, v); await p.waitForTimeout(260); if (process.env.FAST) await p.evaluate((v) => { const g = __game.carView, up = g.update.bind(g), V = __game.rig.camera.position.constructor; let s = 0; g.update = (a, b, w, _v, dt) => { s += v * 3 * dt; for (const q of w) q.spin = s % 6.283; up(a, b, w, new V(0, 0, v), dt); }; }, Number(process.env.FAST)); if (process.env.AIM) await p.evaluate((a) => { window.__aim = a; }, process.env.AIM.split(",").map(Number)); await p.waitForTimeout(120); const f = `${out}/car-${name}-${car}-${v[0]}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 90 }); shots.push([`${car} ${v[0]}`, f]); }
    await p.context().close(); };
  const all = cars.map(() => []), queue = cars.map((c, i) => [c, all[i]]); await Promise.all(Array.from({ length: Number(process.env.AT_ONCE ?? 3) }, async () => { for (let q = queue.shift(); q; q = queue.shift()) await one(...q); })); shots.push(...all.flat());
  const s = await (await browser.newContext()).newPage(), cols = Number(process.env.COLS ?? views.length); await s.setViewportSize({ width: 1920, height: 200 });
  await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(${cols},${Math.round(1900 / cols) - 4}px);gap:4px">${shots.map(([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}"><figcaption>${t}</figcaption></figure>`).join('')}</body>`);
  await s.screenshot({ path: `${out}/sheet-car-${name}.jpg`, type: 'jpeg', quality: 88, fullPage: true }); console.log(`${out}/sheet-car-${name}.jpg`);
} catch (e) { console.log('ERROR', String(e).slice(0, 500)); } finally { console.log(errors.size ? [...errors].join('\n').slice(0, 2000) : 'no errors'); await browser.close(); }
