// Leans on a traffic car in the real game: is it drawn where its body is, also when we have pushed it off its place? PORT=5283 TIER=high node temp/tools/leaning.mjs
import { pathToFileURL } from 'node:url'; import { mkdirSync } from 'node:fs';
const E = process.env, local = E.LOCALAPPDATA, port = E.PORT ?? '5283', out = 'temp/tools/out/traffic', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
try {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 400)));
  await p.addInitScript(() => { window.WebSocket = function () { return { addEventListener() {}, send() {}, close() {} }; }; });
  await p.goto(`http://127.0.0.1:${port}/?solo&tier=${E.TIER ?? 'high'}&sky=clear-day&seed=5`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 60000 }); await p.evaluate(() => { __game.restartRun(); __game.rig.setMode('chase'); }); await p.keyboard.down('KeyW'); await p.waitForFunction(() => __game.sim.runTime > 0.3, null, { timeout: 60000 }); await p.keyboard.up('KeyW'); // (a run begins with the first key)
  await p.evaluate(async () => {
    const g = __game, c = await import('/src/traffic/conveyor.ts'), d = await import('/tools/driver.ts'), sim = g.sim, seed = sim.trafficSeed, road = sim.road, list = [], T = 60; let who = null;
    for (let z = 3000; !who && z < 90000; z += 500) for (let i = 0, n = c.carsInRange(seed, T, z, z + 500, list, [0]); i < n && !who; i++) {
      const k = list[i], later = c.scheduledCar(seed, k.id, T + 6);
      if (c.MODELS[k.model].length < 6 && k.blink === 0 && Math.abs(later.offset - k.offset) < 0.4 && Math.abs(road.lateralBend(k.z + 60)) < 0.0005 && c.carsInRange(seed, T, k.z - 25, k.z + 60, [], [1]) === 0) who = { ...k };
    }
    const s = (window.__l = { who: who && c.MODELS[who.model].name, frames: 0, offPlace: 0, offBody: 0, oldBody: 0, touches: 0, mode: '' }); let pos = null;
    const wide = (c.MODELS[who.model].width + 1.8) / 2, v = who.velocity;
    sim.syncRunTime(T); sim.putOnRoad(who.z, who.offset + wide + 0.15, v); g.afterRestart();
    const poll = g.input.poll.bind(g.input);
    g.input.poll = (dt) => { const o = poll(dt), q = sim.snapshot, w = q.carCurr, a = road.pointAt(w.z + q.originZ + 14, who.offset); s.touches += q.touchCount; o.brake = 0; o.throttle = Math.max(0, Math.min(1, (v - q.speed) * 0.4 + 0.12)); o.steer = Math.max(-0.12, Math.min(0.12, d.steerToward(w.x, w.z, w.qx, w.qy, w.qz, w.qw, a.x, a.z - q.originZ, 2))); return o; };
    const add = g.trafficView.add.bind(g.trafficView); g.trafficView.add = (...a) => { if (a[1] === who.id) pos = { x: a[3].x, z: a[3].z }; add(...a); };
    const frame = g.frame.bind(g);
    g.frame = (now) => {
      pos = null; frame(now); const e = sim.traffic.entries.get(who.id); if (!e || !pos) return;
      const at = c.scheduledCar(seed, who.id, sim.runTime), h = road.pointAt(at.z, at.offset), o = sim.snapshot.originZ, across = road.offsetAt(e.curr.x, e.curr.z + o) - at.offset, dx = e.curr.x - e.prev.x, dz = e.curr.z - e.prev.z, u = Math.max(0, Math.min(1, ((pos.x - e.prev.x) * dx + (pos.z - e.prev.z) * dz) / (dx * dx + dz * dz)));
      s.frames++; s.mode = e.mode; s.offPlace = Math.max(s.offPlace, Math.abs(across)); s.oldBody = Math.max(s.oldBody, Math.hypot(e.curr.x - h.x, e.curr.z + o - h.z)); if (e.mode !== 'hit') s.offBody = Math.max(s.offBody, Math.hypot(e.prev.x + dx * u - pos.x, e.prev.z + dz * u - pos.z));
    };
  });
  await p.waitForTimeout(3500); await p.screenshot({ path: `${out}/leaning.jpg`, type: 'jpeg', quality: 88 }); console.log('leaning:', JSON.stringify(await p.evaluate(() => __l)));
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 600)); } finally { await b.close(); }
