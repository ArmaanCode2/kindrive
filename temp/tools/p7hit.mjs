// Does a car crack its windscreen without hitting anything? node temp/tools/p7hit.mjs
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-renderer-backgrounding'] });
try { const p = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage();
  for (const car of ['sports', 'sedan', 'hatchback']) {
    await p.goto('http://127.0.0.1:5173/?tier=low&seed=1'); await p.waitForFunction(() => window.__game?.mode === 'menu', null, { timeout: 40000 });
    await p.evaluate((car) => __store.update({ driving: { car }, traffic: { density: 'off' } }), car); await p.getByRole('button', { name: 'Solo drive' }).click(); await p.waitForFunction(() => __game.mode === 'solo');
    const log = await p.evaluate(async () => { const g = __game, seen = [], f = g.onHardHit.bind(g); g.onHardHit = (dv) => { seen.push(`${g.sim.snapshot.runTime.toFixed(1)} s, dv ${dv.toFixed(1)}, z ${g.sim.worldZ().toFixed(0)}, ${(g.vel.length() * 3.6).toFixed(0)} km/h`); f(dv); }; for (const t of [0, 1, 2, 3, 4]) await new Promise((r) => setTimeout(r, 400)); return seen; });
    await p.keyboard.down('w'); await p.waitForTimeout(6500); await p.keyboard.up('w'); const more = await p.evaluate(() => `${__game.windshield} at ${(__game.vel.length() * 3.6).toFixed(0)} km/h, z ${__game.sim.worldZ().toFixed(0)}`);
    console.log(car, 'hits:', log.join(' | ') || 'none', '-> windscreen', more);
    // As the picture tool sets it down
    const drop = await p.evaluate(async () => { const g = __game, r = g.sim.road, z = 600, turn = Math.atan(r.lateralSlope(z)) / 2, q = r.pointAt(z, -7.05), v = 27; const out = []; const f = g.onHardHit.bind(g); g.onHardHit = (dv) => { out.push(dv.toFixed(1)); f(dv); }; g.sim.restoreCar({ px: q.x, py: r.elevation(z) + 0.6, pz: q.z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: v * Math.sin(2 * turn), vy: 0, vz: v * Math.cos(2 * turn), wx: 0, wy: 0, wz: 0 }); await new Promise((r) => setTimeout(r, 900)); return out; });
    console.log('  set down by a tool: hits', drop.join(' ') || 'none');
  } } catch (e) { console.log('ERROR', String(e).slice(0, 300)); } finally { await browser.close(); }
