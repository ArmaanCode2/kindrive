// Into a tunnel and out of it again in the rain, then the rain stops: the water on the car. SKY TIER
import { pathToFileURL } from 'node:url'; import { mkdirSync } from 'node:fs';
const env = process.env, local = env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, out = 'temp/tools/out/drops', name = process.argv[2] ?? 'tunnel'; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 300)));
  await p.goto(`http://127.0.0.1:5323/?solo&tier=${env.TIER ?? 'high'}&sky=${env.SKY ?? 'storm-day'}&seed=4`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 60000 }); await p.waitForFunction(() => !/Getting the road ready/.test(document.body.innerText), null, { timeout: 60000 }); await p.waitForTimeout(2000);
  await p.addStyleTag({ content: '#hud, .settings-gear, #ui { display: none !important }' });
  const t = await p.evaluate(async () => { const w = await import('/src/world/works.ts'), seed = __game.sim.road.seed, z = w.firstWorks(seed).tunnel, k = w.workNear(seed, z + 50, 0); return [k.from, k.to]; }); console.log('tunnel', t.map(Math.round));
  await p.evaluate(() => { window.__put = (z, v) => { const g = __game, r = g.sim.road, turn = Math.atan(r.lateralSlope(z)) / 2, at = r.pointAt(z, -6.2); g.sim.restoreCar({ px: at.x, py: r.elevation(z) + 0.6, pz: z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: v * Math.sin(2 * turn), vy: 0, vz: v * Math.cos(2 * turn), wx: 0, wy: 0, wz: 0 }); };
    const g = __game, c = g.rig.camera, V = c.position.constructor, up = g.rig.update.bind(g.rig); g.rig.update = (...a) => { const r = up(...a); c.position.copy(new V(-1.2, 0.95, -4).applyQuaternion(g.rot).add(g.pos)); c.lookAt(new V(0, 0.15, 0.4).applyQuaternion(g.rot).add(g.pos)); c.fov = 42; c.updateProjectionMatrix(); c.updateMatrixWorld(); return r; }; });
  let i = 0; const from = Date.now();
  const shot = async (what) => { const f = `${out}/${name}-${i++}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 90 }); console.log(f, what, ((Date.now() - from) / 1000).toFixed(1) + ' s', await p.evaluate(() => { const w = __game.paintWater; return `water ${w.water.toFixed(2)} runs ${w.runs.toFixed(2)} wind ${w.wind.toFixed(2)}`; })); };
  await p.evaluate(([z]) => __put(z, 30), [t[0] - 120]); await p.waitForTimeout(2500); await shot('before it');
  const long = t[1] - t[0];
  for (const share of [0.12, 0.35, 0.6, 0.85]) { await p.evaluate(([z]) => __put(z, 30), [t[0] + share * long]); await p.waitForTimeout(900); await shot(`${Math.round(share * long)} m in`); }
  await p.evaluate(([z]) => __put(z, 30), [t[1] + 20]); await p.waitForTimeout(600); await shot('out, at once'); await p.waitForTimeout(1500); await shot('out, a moment later');
  // The rain stops; the car stands.
  await p.evaluate(([z]) => { __put(z, 0); const g = __game, up = g.paintWater.update.bind(g.paintWater); g.paintWater.update = (dt, _r, v) => up(dt, 0, v); }, [t[1] + 150]);
  for (const wait of [1500, 2000, 2500, 3000]) { await p.waitForTimeout(wait); await shot('dries'); }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 500)); } finally { await b.close(); }
