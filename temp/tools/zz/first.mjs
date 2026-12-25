// How long until the first car is within 100 m of somebody who starts with full pedal and holds a speed, on 300 roads for each level. The way is that of the real car (stepped, not drawn), the traffic that of the real schedule.
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, base = 'http://127.0.0.1:5343', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
for (let i = 0; i < 60; i++) { try { if ((await fetch(base + '/')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 2000)); }
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  const p = await b.newPage({ viewport: { width: 400, height: 240 } }); p.setDefaultTimeout(90000); p.on('pageerror', (e) => console.log('ERR', e.stack?.slice(0, 300)));
  for (const car of ['brz', 'swift']) {
    await p.goto(`${base}/?tier=low`); await p.waitForFunction(() => window.__store); await p.evaluate((c) => __store.update({ driving: { car: c } }), car); await p.waitForTimeout(200); await p.goto(`${base}/?solo&tier=low&sky=clear-day`); await p.waitForFunction(() => window.__game?.mode === 'solo'); await p.waitForTimeout(1500);
    console.log(car, await p.evaluate(async () => {
      const c = await import('/src/traffic/conveyor.ts'), g = __game, s = g.sim, out = []; g.renderer.setAnimationLoop(null); g.frame = () => {};
      for (const kmh of [108, 130, 160, 200]) {
        s.restart(false); s.setClockFrozen(false); s.setPaused(false); const zs = [], r = s.road, v = kmh / 3.6; let full = 0;
        for (let i = 0; i < 60 * 60; i++) { for (const id of [...s.traffic.entries.keys()]) s.traffic.claim(id); const t = s.car.body.translation(), q = s.car.body.rotation(), z = t.z + s.physics.originZ, l = s.car.body.linvel(), sp = Math.hypot(l.x, l.z), to = r.pointAt(z + 12 + 0.6 * sp, -6.2), h = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); let e = Math.atan2(to.x - t.x, to.z - z) - h; if (e > Math.PI) e -= 2 * Math.PI; if (e < -Math.PI) e += 2 * Math.PI; s.step({ throttle: Math.max(0, Math.min(1, 0.25 + (v - sp) * 0.8)), brake: 0, steer: Math.max(-1, Math.min(1, e * 3)), handbrake: false, analog: true }); if (!full && sp > v - 0.6) full = i / 60; if (i % 6 === 0) zs.push(s.worldZ()); if (s.crashed) { out.push(`${kmh}: crashed at ${i / 60} s`); break; } }
        if (zs[zs.length - 1] < 500) { out.push(`${kmh}: DID NOT DRIVE, at ${zs[zs.length - 1].toFixed(0)} m`); continue; }
        for (const level of ['normal', 'busy', 'packed']) { c.setTrafficAmount('normal', level); const again = [], empty = [], first = []; for (let seed = 1; seed <= 200; seed++) { const cars = [], near = zs.map((z, i) => c.carsInRange(seed * 7919, i / 10, z + 2, z + 102, cars, c.OUR_LANE_INDEXES) > 0), gone = near.indexOf(false), back = gone < 0 ? 0 : near.indexOf(true, gone); again.push(gone < 0 ? 0 : back < 0 ? 99 : back / 10); first.push(near[0] ? 1 : 0); let n = 0; for (let i = 0; i < 400; i++) if (!near[i]) n++; empty.push(n / 10); } again.sort((a, b) => a - b); empty.sort((a, b) => a - b); out.push(`${kmh} km/h (there after ${full.toFixed(0)} s), ${level}: somebody within 100 m at the start on ${(first.reduce((a, b) => a + b, 0) / 2).toFixed(0)} % of the roads, they drive off; again within 100 m after ${again[100]} s (a tenth before ${again[20]}, a tenth after ${again[180]}); of the first 40 s nobody within 100 m for ${empty[100]} s`); }
      }
      return '\n  ' + out.join('\n  ');
    }));
  }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 500)); } finally { console.log('no more'); await b.close(); }
