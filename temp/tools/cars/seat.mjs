// Each car from the driver's seat, in the game. node temp/tools/cars/seat.mjs [name]; CARS=swift,brz TIER=high SKY=clear-day LOOK="0,0;0.6,-0.1" (degrees do not matter: radians left, up)
import { pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'seat', out = 'temp/tools/out/cars'; mkdirSync(out, { recursive: true });
const cars = (process.env.CARS ?? 'swift,fortuner,brz,porsche,m8,scorpio,alto,wrangler,nano,ferrari,m4,amg').split(','), looks = (process.env.LOOK ?? '0,0;0,-0.35;0.75,-0.15').split(';').map((v) => v.split(',').map(Number)), [W, H] = (process.env.SIZE ?? '960x540').split('x').map(Number);
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = new Set(), shots = [];
try {
  const p = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage();
  p.on('pageerror', (e) => errors.add(String(e.stack).slice(0, 600))); p.on('console', (e) => { if (e.type() === 'error' && !/50[24]|Failed to load/.test(e.text())) errors.add(e.text().slice(0, 900)); });
  for (const car of cars) {
    await p.goto(`${process.env.BASE ?? 'http://127.0.0.1:5173'}/?tier=${process.env.TIER ?? 'high'}&sky=${process.env.SKY ?? 'clear-day'}${process.env.SEED ? '&seed=' + process.env.SEED : ''}`); await p.waitForFunction(() => window.__game?.mode === 'menu', null, { timeout: 90000 });
    await p.evaluate((car) => __store.update({ driving: { car } }), car); await p.getByRole('button', { name: 'Solo drive' }).click(); await p.waitForFunction(() => __game.mode === 'solo'); await p.waitForFunction(() => !/Getting the road ready/.test(document.body.innerText), null, { timeout: 90000 });
    await p.addStyleTag({ content: '#hud, .settings-gear, #ui, .hud-panel { display: none !important }' }); await p.evaluate(() => { __game.rig.setMode?.('cockpit'); __game.rig.mode = 'cockpit'; });
    await p.waitForFunction(([car, level]) => __game.carView.carId === car && __game.cockpit.car === car && __game.cockpit.shown === level && __game.toMake.length === 0, [car, { high: 0, mid: 1, low: 2 }[process.env.TIER ?? 'high']], { timeout: 90000 }).catch(() => errors.add(`${car}: it or its detail did not come, this is the car that stands in for it`)); // (until a car is here another one stands in for it, with all its detail)
    if (process.env.EVAL) await p.evaluate(process.env.EVAL); // EVAL='js': run in the page before the pictures
    await p.waitForTimeout(500);
    for (const [yaw, pitch] of looks) { await p.evaluate(([y, q]) => { const r = __game.rig; r.look = () => {}; r.lookYaw = y; r.lookPitch = q; }, [yaw, pitch]); await p.waitForTimeout(250); const f = `${out}/tmp-${name}-${car}-${shots.length}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 90 }); shots.push([`${car} ${yaw},${pitch}`, f]); }
  }
  const s = await p.context().newPage(), cols = Number(process.env.COLS ?? looks.length), w = Math.round(1900 / cols) - 4; await s.setViewportSize({ width: 1920, height: 200 });
  await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(${cols},${w}px);gap:4px">${shots.map(([t, f]) => `<div><img style="width:${w}px;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}">${t}</div>`).join('')}`);
  await s.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 86, fullPage: true }); console.log(`${out}/${name}.jpg`);
} catch (e) { console.log('ERROR', String(e).slice(0, 500)); } finally { console.log(errors.size ? [...errors].join('\n').slice(0, 2000) : 'no errors'); await browser.close(); }
