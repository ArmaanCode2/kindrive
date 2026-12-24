// The fog over a world that stands still, with and without the traffic: node leak.mjs name; TIERS SKIES CARS KINDS
import { pathToFileURL } from 'node:url'; import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'leak', out = process.env.OUT, base = 'http://127.0.0.1:5343', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m; mkdirSync(out, { recursive: true });
const list = (k, d) => (process.env[k] ?? d).split(',');
for (let i = 0; i < 60; i++) { try { if ((await fetch('http://127.0.0.1:5343/')).ok && (await fetch('http://127.0.0.1:8847/api/status')).status < 500) break; } catch {} await new Promise((r) => setTimeout(r, 2000)); } // (until my page server and my room server are up)
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
try {
  for (const tier of list('TIERS', 'high')) for (const sky of list('SKIES', 'clear-day')) for (const car of list('CARS', 'brz')) {
    const c = await b.newContext({ viewport: { width: 1280, height: 720 } }), p = await c.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 400))); p.on('console', (e) => { if (e.type() === 'error' || /THREE|GL_/.test(e.text())) console.log(e.text().slice(0, 500)); });
    await p.goto(`${base}/?solo&tier=${tier}&sky=${sky}`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 60000 });
    if (await p.evaluate((x) => __game.sim.car.id !== x, car)) { await p.evaluate((x) => __store.update({ driving: { car: x } }), car); await p.waitForTimeout(300); await p.reload(); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 60000 }); }
    const at = await p.evaluate(async () => {
      const g = __game, s = g.sim; g.rig.setMode('cockpit'); const m = await import('/src/render/mist.ts'); const mist = new m.Mist(g.cockpit), up = mist.update.bind(mist); window.__kind = 'normal'; window.__on = true; mist.update = (on, kind, now) => up(window.__on, window.__kind, now); g.mist = mist;
      document.querySelectorAll('#hud,#run,#overlay,#ui').forEach((e) => { e.style.visibility = 'hidden'; });
      s.setClockFrozen(false); s.syncRunTime(140); const step = s.step.bind(s); step({ throttle: 0.2, brake: 0, steer: 0, handbrake: false });
      // Behind a car of the traffic, on its lane, 14 m between: what a driver would most like to see.
      const c = await import('/src/traffic/conveyor.ts'), cars = []; const n = c.carsInRange(s.trafficSeed, s.runTime, 5200, 5800, cars, c.OUR_LANE_INDEXES); const t = cars.slice(0, n).find((x) => x.laneIndex === 1 && x.model <= 3) ?? cars[0];
      const z = t.z - 15, r = s.road, a = Math.atan(r.lateralSlope(z)), pt = { x: 0, y: 0, z: 0 }; r.pointAt(z, t.offset, pt);
      s.setClockFrozen(true); s.restoreCar({ px: pt.x, py: pt.y + 0.6, pz: pt.z, qx: 0, qy: Math.sin(a / 2), qz: 0, qw: Math.cos(a / 2), vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 }); g.afterRestart(); return [t.model, t.z, s.runTime, g.tier.name, s.car.id];
    });
    console.log(tier, sky, car, JSON.stringify(at)); await p.waitForTimeout(3500);
    const shot = async (n) => { const f = `${out}/${name}-${tier}-${sky}-${car}-${n}.png`; await p.screenshot({ path: f }); console.log(f); };
    const see = async (on) => { await p.evaluate((on) => { const g = __game; for (const k of ['trafficView']) { const v = g[k]; if (!v.__add) { v.__add = v.add.bind(v); } v.add = on ? v.__add : () => {}; } g.roadLights.__car ??= g.roadLights.car.bind(g.roadLights); g.roadLights.car = on ? g.roadLights.__car : () => {}; }, on); await p.waitForTimeout(500); };
    await p.evaluate(() => { window.__on = false; }); await p.waitForTimeout(1300); await shot('clear'); await p.evaluate(() => { window.__on = true; }); await p.waitForTimeout(900);
    for (const kind of list('KINDS', 'normal')) { await p.evaluate((k) => { window.__kind = k; }, kind); await p.waitForTimeout(250); await shot(kind); await see(false); await shot(kind + '-none'); await see(true); }
    if (process.env.LOOK) for (const at of process.env.LOOK.split(';')) { const [y, x] = at.split(':').map(Number); await p.evaluate(([y, x]) => { const g = __game; g.rig.look = () => { g.rig.lookYaw = y; g.rig.lookPitch = x; }; }, [y, x]); await p.waitForTimeout(300); await shot(`look${y}_${x}`); }
    await c.close();
  }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 700)); } finally { await b.close(); }
