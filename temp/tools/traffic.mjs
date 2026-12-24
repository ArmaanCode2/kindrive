// The levels of traffic in the real game: a driver who looks ahead (tools/traffictrial.ts) drives through them, with pictures and numbers on the way.
// PORT=5283 LEVELS=packed TIER=high KMH=150 SECONDS=25 SEED=5 SHOTS=4 VIEW=chase|low|cockpit|above SKY=clear-day CAR=brz node temp/tools/traffic.mjs name
import { pathToFileURL } from 'node:url'; import { mkdirSync } from 'node:fs';
const E = process.env, local = E.LOCALAPPDATA, name = process.argv[2] ?? 't', port = E.PORT ?? '5283', out = 'temp/tools/out/traffic', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const [W, H] = (E.SIZE ?? '1280x720').split('x').map(Number), seconds = Number(E.SECONDS ?? 25), shots = Number(E.SHOTS ?? 4);
try {
  for (const tier of (E.TIER ?? 'high').split(',')) for (const level of (E.LEVELS ?? 'packed').split(',')) for (const kmh of (E.KMH ?? '150').split(',').map(Number)) {
    const p = await (await b.newContext({ viewport: { width: W, height: H } })).newPage(); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 400))); p.on('console', (e) => { if (e.type() === 'error') console.log(e.text().slice(0, 500)); });
    await p.addInitScript(() => { window.WebSocket = function () { return { addEventListener() {}, send() {}, close() {} }; }; }); // (a file saved meanwhile must not reload the page)
    await p.goto(`http://127.0.0.1:${port}/?solo&tier=${tier}&sky=${E.SKY ?? 'clear-day'}&seed=${E.SEED ?? 5}`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 60000 });
    await p.evaluate(async ({ level, want, view, car, from, meet }) => {
      const g = __game, t = await import('/tools/traffictrial.ts'), restart = g.sim.restartRun.bind(g.sim);
      g.sim.restartRun = (seed, slot, own, sky, amount, tune) => restart(seed, slot, car ?? own, sky, amount, tune, level);
      g.restartRun(); g.rig.setMode(view === 'above' ? 'chase' : view);
      if (view === 'above') {
        const update = g.rig.update.bind(g.rig), at = { x: 0, y: 0, z: 0 };
        g.rig.update = (...a) => { update(...a); const z = g.sim.worldZ(), o = g.originZ, c = g.rig.camera; g.sim.road.pointAt(z - 34, -5, at); c.position.set(at.x, at.y + 30, at.z - o); g.sim.road.pointAt(z + 75, -5, at); c.lookAt(at.x, at.y, at.z - o); c.updateMatrixWorld(); };
      }
      const poll = g.input.poll.bind(g.input), d = new t.RealDriver(g.sim, want), s = (window.__t = { d, frames: 0, drawn: 0, mostDrawn: 0, bodies: 0, look: 0, blind: 0, cpu: [], v: 0, n: 0, missing: 0, left: 0 });
      g.input.poll = (dt) => { const o = poll(dt); if (d.drive(Math.max(dt, 1e-3), o) && !d.sees) s.blind++; if (g.sim.snapshot.crash) { o.throttle = 0; o.steer = 0; } return o; };
      const frame = g.frame.bind(g);
      g.frame = (now) => { const a = performance.now(); frame(now); s.cpu.push(performance.now() - a); s.frames++; const n = g.trafficView.drawn(); s.mostDrawn = Math.max(s.mostDrawn, n); s.drawn += n; s.bodies = Math.max(s.bodies, g.sim.traffic.activeCount()); s.v += g.sim.snapshot.speed; };
      window.__go = async () => {
        // Somewhere down the road, rolling in the middle lane where nobody is.
        const c = await import('/src/traffic/conveyor.ts'), list = []; let time = 8 + from / want, z = from;
        // meet: a little behind somebody who is about to overtake a lorry.
        if (meet) search: for (time = 40; time < 300; time += 1) for (let i = 0, n = c.carsInRange(g.sim.trafficSeed, time, 36 * time - 600, 48 * time + 600, list, [0]); i < n; i++) if (list[i].velocity - c.LANES[0].velocity > 4) { z = list[i].z - 85 - (want - 24) * 2; time -= 3; break search; }
        for (; ; z += 4) { let free = true; for (let s = 0; s < 1.5; s += 0.5) if (c.carsInRange(g.sim.trafficSeed, time + s, z + want * s - 14, z + want * s + 14, list, [1]) > 0) free = false; if (free) break; }
        g.sim.syncRunTime(time); g.sim.putOnRoad(z, -4.55, want); g.afterRestart(); d.next = 0; s.frames = s.v = s.drawn = 0; s.cpu.length = 0; s.blind = 0; d.changes = 0; s.z = z;
      };
    }, { level, want: kmh / 3.6, view: E.VIEW ?? 'chase', car: E.CAR, from: Number(E.FROM ?? 0), meet: E.MEET === '1' });
    await p.waitForFunction(() => __game.sim.runTime > 0.3, null, { timeout: 60000 }); if (Number(E.FROM ?? 0) > 0) { await p.evaluate(() => __go()); await p.waitForTimeout(1200); }
    for (let i = 0; i < shots; i++) {
      await p.waitForTimeout((seconds * 1000) / shots);
      const f = `${out}/${name}-${tier}-${level}-${kmh}-${i}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 86 }); console.log(f);
    }
    console.log(`${tier} ${level} ${kmh}:`, JSON.stringify(await p.evaluate(() => { const g = __game, s = __t, c = s.cpu.sort((a, b) => a - b), q = (x) => +c[Math.floor(c.length * x)].toFixed(1); return { frames: s.frames, km: +((g.sim.worldZ() - (s.z ?? 0)) / 1000).toFixed(2), kmh: Math.round((s.v / s.frames) * 3.6), changes: s.d.changes, points: g.passes.points, close: g.passes.count, hits: g.sim.traffic.hits, crashed: !!g.sim.snapshot.crash, noWay: s.blind, drawn: +(s.drawn / s.frames).toFixed(0), mostDrawn: s.mostDrawn, most: g.tier.maxTraffic, bodies: s.bodies, cpuMs: [q(0.5), q(0.9), q(0.99)] }; })));
    await p.context().close();
  }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 600)); } finally { await b.close(); }
