// The camera frame by frame through a crash: where it is, seen from the car (right, up, ahead, metres), and how far it moved and turned. node temp/tools/p7cut.mjs; VIEWS=cockpit,chase KMH=170 AT=900. The car goes into the median at 20 degrees; HIT=2: into the back of the second traffic car from there on.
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
    await p.evaluate(() => { const g = __game, u = g.rig.update.bind(g.rig), c = g.rig.camera, log = (window.__cut = []), last = c.position.clone(), lq = c.quaternion.clone(), v = c.position.clone(), q = c.quaternion.clone(); let after = -1, was = [];
      g.rig.update = (...a) => { const oz = g.sim.snapshot.originZ; u(...a); const on = g.ragdollCamOn; if (on && after < 0) { after = 0; log.push(...was.slice(-3)); }
        v.copy(c.position).sub(g.pos).applyQuaternion(q.copy(g.rot).invert()); const row = `${on ? 'crash' : 'drive'} ${String(after < 0 ? 0 : Math.round(g.rig.crash.seconds * 1000)).padStart(4)} ms  in the car ${v.x.toFixed(2)} ${v.y.toFixed(2)} ${v.z.toFixed(2)}  moved ${c.position.distanceTo(last).toFixed(2)}  turned ${(lq.angleTo(c.quaternion) * 57.3).toFixed(1)}  fov ${c.fov.toFixed(0)}`;
        last.copy(c.position); lq.copy(c.quaternion); if (after < 0) was.push(row); else if (after++ < 34) log.push(row); }; });
    // Stop the game's clock at each moment, so a picture takes no time.
    const file = (i) => `${out}/${name}-${view}-${i}.jpg`;
    await p.evaluate(([seed, real]) => { const g = __game; if (seed !== null) { const b = g.rig.crash.begin.bind(g.rig.crash); g.rig.crash.begin = (c, _s, vel, inside) => b(c, seed, vel, inside); } if (!real) g.debugCrash(); }, [process.env.SEED ? Number(process.env.SEED) : null, true]);
    // A real one: full speed in the lane until something is in the way.
    { await p.evaluate(async ([z, v, hit]) => { const g = __game, r = g.sim.road; let yaw = Math.atan(r.lateralSlope(z)) + 0.35, q = r.pointAt(z, -7.05);
        if (hit) { // right behind a traffic car of our lanes
          const { carsInRange, OUR_LANE_INDEXES, MODELS } = await import('/src/traffic/conveyor.ts'), cars = [], n = carsInRange(g.sim.trafficSeed, g.sim.runTime, z, z + 900, cars, OUR_LANE_INDEXES); const c = cars.slice(0, n).filter((c) => !g.sim.traffic.removedIds.has(c.id) && Math.abs(c.offsetSpeed) < 0.3).sort((a, b) => a.z - b.z)[hit];
          const at = c.z - 13; q = r.pointAt(at, c.offset); yaw = Math.atan(r.lateralSlope(at)); }
        const cz = q.z; g.sim.restoreCar({ px: q.x, py: q.y + 0.58, pz: cz, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: v * Math.sin(yaw), vy: 0, vz: v * Math.cos(yaw), wx: 0, wy: 0, wz: 0 }); }, [at, v, Number(process.env.HIT ?? 0)]); await p.keyboard.down('w'); await p.waitForFunction(() => __game.crash.flow.phase !== 'idle' && __game.crash.flow.phase !== 'none', null, { timeout: 15000, polling: 10 }).catch(() => errors.add('no crash')); await p.keyboard.up('w'); }
    await p.waitForTimeout(1200);
    const log = await p.evaluate(() => window.__cut); console.log(view + '\n' + log.join('\n'));
  }
} catch (e) { console.log('ERROR', String(e).slice(0, 500)); } finally { console.log(errors.size ? [...errors].join('\n').slice(0, 2000) : 'no errors'); await browser.close(); }
