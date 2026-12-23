// A crash as a strip of pictures in time. node temp/tools/p7crash.mjs name; VIEW=chase|cockpit|wide KMH=130 AT=900 TIMES=0,80,250,500,900,1500,2600,4000 SEED=n SKY= CAR= TIER=
import { pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'crash', out = 'temp/tools/out/p7'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = new Set(), at = Number(process.env.AT ?? 900), v = Number(process.env.KMH ?? 130) / 3.6, times = (process.env.TIMES ?? '0,80,250,500,900,1500,2600,4000').split(',').map(Number);
try {
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  p.on('pageerror', (e) => errors.add(e.message.slice(0, 400))); p.on('console', (e) => { if (e.type() === 'error') errors.add(e.text().slice(0, 900)); });
  await p.goto(`http://127.0.0.1:5173/?solo&traffic=${process.env.TRAFFIC ?? 'light'}&tier=${process.env.TIER ?? 'high'}&seed=1&sky=${process.env.SKY ?? 'clear-day'}`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 30000 });
  if (process.env.CAR) { await p.evaluate((car) => __store.update({ driving: { car } }), process.env.CAR); await p.keyboard.press('r'); await p.waitForTimeout(300); }
  const shots = [];
  for (const view of (process.env.VIEWS ?? 'chase,cockpit').split(',')) {
    await p.keyboard.press('r'); await p.waitForTimeout(300); await p.evaluate((view) => __game.rig.setMode(view), view);
    await p.evaluate(([z, v]) => { const g = __game, r = g.sim.road, turn = Math.atan(r.lateralSlope(z)) / 2, q = r.pointAt(z, -7.05); g.sim.restoreCar({ px: q.x, py: r.elevation(z) + 0.58, pz: q.z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: v * Math.sin(2 * turn), vy: 0, vz: v * Math.cos(2 * turn), wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset(); }, [at, v]);
    await p.keyboard.down('w'); await p.waitForTimeout(400); await p.keyboard.up('w');
    // Stop the game's clock at each moment, so a picture takes no time.
    const file = (i) => `${out}/${name}-${view}-${i}.jpg`;
    await p.evaluate(([seed, real]) => { const g = __game; if (seed !== null) { const b = g.rig.crash.begin.bind(g.rig.crash); g.rig.crash.begin = (c, _s, vel, inside) => b(c, seed, vel, inside); } if (!real) g.debugCrash(); }, [process.env.SEED ? Number(process.env.SEED) : null, !!process.env.REAL]);
    // A real one: full speed in the lane until something is in the way.
    if (process.env.REAL) { await p.keyboard.down('w'); await p.waitForFunction(() => __game.crash.flow.phase !== 'idle' && __game.crash.flow.phase !== 'none', null, { timeout: 15000, polling: 10 }).catch(() => errors.add('no crash')); await p.keyboard.up('w'); }
    const t0 = Date.now();
    for (const [i, t] of times.entries()) { const wait = t - (Date.now() - t0); if (wait > 0) await p.waitForTimeout(wait); const real = Date.now() - t0; await p.screenshot({ path: file(i), type: 'jpeg', quality: 85 }); shots.push([`${view} ${real} ms, shot ${await p.evaluate(() => __game.rig.crash.shot)}`, file(i)]); }
  }
  if (process.env.WRECK) for (const [i, [dx, dy, dz]] of [[2.6, 1.3, 4.2], [-3.2, 1.6, 2.2], [0.4, 2.6, 3.6], [-3.4, 1.4, -3.6]].entries()) {
    await p.evaluate(([dx, dy, dz]) => { const g = __game, o = g.rig.update.bind(g.rig); g.rig.__o = g.rig.__o ?? o; g.rig.update = (...a) => { g.rig.__o(...a); const c = g.rig.camera, q = c.position.clone().set(dx, dy, dz).applyQuaternion(g.rot).add(g.pos); c.position.copy(q); c.lookAt(g.pos.x, g.pos.y + 0.1, g.pos.z); c.fov = 50; c.updateProjectionMatrix(); }; }, [dx, dy, dz]);
    await p.waitForTimeout(250); const f = `${out}/${name}-wreck-${i}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 88 }); shots.push([`wreck ${i}`, f]);
  }
  const sheet = await p.context().newPage(), cols = Number(process.env.COLS ?? 4), cw = Math.round(1900 / cols); await sheet.setViewportSize({ width: 1920, height: 200 });
  await sheet.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(${cols},${cw - 4}px);gap:4px">${shots.map(([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}"><figcaption>${t}</figcaption></figure>`).join('')}</body>`);
  await sheet.screenshot({ path: `${out}/sheet-${name}.jpg`, type: 'jpeg', quality: 85, fullPage: true }); console.log(`${out}/sheet-${name}.jpg`);
} catch (e) { console.log('ERROR', String(e).slice(0, 500)); } finally { console.log(errors.size ? [...errors].join('\n').slice(0, 2000) : 'no errors'); await browser.close(); }
