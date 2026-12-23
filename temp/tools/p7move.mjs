// How the car looks while it moves: put it on the road at a speed, press keys, take pictures.
// node temp/tools/p7move.mjs name; MOVES="cruise:100::0.4;left:130:wa:0.45" (label:km/h:keys:seconds) VIEW=chase AT=900 CAR=sedan SKY=clear-day TIER=high COLS=3
import { pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'move', out = 'temp/tools/out/p7'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = new Set(), sky = process.env.SKY ?? 'clear-day', at = Number(process.env.AT ?? 900);
const moves = (process.env.MOVES ?? 'cruise 60:60:w:0.6;cruise 130:130:w:0.6;cruise 220:220:w:0.6;left at 130:130:wa:0.5;right at 130:130:wd:0.5;brake at 130:130:s:0.45').split(';').map((x) => x.split(':'));
try {
  const p = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
  p.on('pageerror', (e) => errors.add(e.message.slice(0, 400))); p.on('console', (e) => { if (e.type() === 'error') errors.add(e.text().slice(0, 900)); });
  await p.goto(`http://127.0.0.1:5173/?solo&traffic=${process.env.TRAFFIC ?? 'light'}&tier=${process.env.TIER ?? 'high'}&seed=1&sky=${sky}`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 30000 });
  if (process.env.CAR) { await p.evaluate((car) => __store.update({ driving: { car } }), process.env.CAR); await p.keyboard.press('r'); await p.waitForTimeout(300); }
  if (!process.env.HUD) await p.addStyleTag({ content: '#hud, .settings-gear { display: none !important }' });
  if (process.env.EVAL) await p.evaluate(process.env.EVAL);
  const [weather, time] = sky.split('-'); await p.evaluate(([weather, time, view]) => { const g = __game; g.debugSky = { weather, time }; g.sim.sky = g.debugSky; g.rig.setMode(view); }, [weather, time, process.env.VIEW ?? 'chase']);
  const shots = [];
  for (const [label, kmh, keys, secs] of moves) {
    await p.evaluate(([z, v]) => { const g = __game, r = g.sim.road, turn = Math.atan(r.lateralSlope(z)) / 2, q = r.pointAt(z, -7.05); g.sim.restoreCar({ px: q.x, py: r.elevation(z) + 0.58, pz: q.z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: v * Math.sin(2 * turn), vy: r.elevationSlope ? 0 : 0, vz: v * Math.cos(2 * turn), wx: 0, wy: 0, wz: 0 }); }, [at, Number(kmh) / 3.6]);
    await p.keyboard.down('w'); await p.waitForTimeout(500); if (!keys.includes('w')) await p.keyboard.up('w');
    for (const k of keys) await p.keyboard.down(k);
    await p.waitForTimeout(Number(secs) * 1000);
    const file = `${out}/${name}-${shots.length}.jpg`; await p.screenshot({ path: file, type: 'jpeg', quality: 90 }); shots.push([label, file]);
    for (const k of 'wasd') await p.keyboard.up(k);
  }
  const sheet = await p.context().newPage(), cols = Number(process.env.COLS ?? 3), cw = Math.round(1900 / cols);
  await sheet.setViewportSize({ width: 1920, height: 200 });
  await sheet.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(${cols},${cw - 4}px);gap:4px">${shots.map(([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}"><figcaption>${t}</figcaption></figure>`).join('')}</body>`);
  await sheet.screenshot({ path: `${out}/sheet-${name}.jpg`, type: 'jpeg', quality: 88, fullPage: true }); console.log(`${out}/sheet-${name}.jpg`);
} catch (e) { console.log('ERROR', String(e).slice(0, 500)); } finally { console.log(errors.size ? [...errors].join('\n').slice(0, 3000) : 'no errors'); await browser.close(); }
