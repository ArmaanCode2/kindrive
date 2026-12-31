// How much room every character has over the head in every seat of every car (m; negative: through it). node temp/tools/people/fit.mjs ; CARS=swift,brz
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const p = await (await browser.newContext()).newPage(); await p.goto(`${process.env.BASE ?? 'http://127.0.0.1:5173'}/temp/tools/people/studio.html`); await p.waitForFunction(() => window.studio, null, { timeout: 30000 });
  const r = await p.evaluate(async (cars) => {
    const [people, models, shapes, body, looks] = await Promise.all(['/src/render/people/index.ts', '/src/render/playerModels.ts', '/src/vehicle/shapes.ts', '/src/game/body.ts', '/src/game/characters.ts'].map((f) => import(f)));
    const who = looks.LOOK_IDS.filter((l) => l !== 'driver'); await Promise.all(who.map((w) => people.loadPerson(w))); await Promise.all(cars.map(async (c) => { await models.loadCar(c, 2); models.showCar(c); }));
    // The lowest thing over each place, as heights on a grid: the inside of the roof (shell, body, glass), looked at from the seat upward.
    const G = 0.012, out = [];
    for (const car of cars) {
      const c = models.playerCar(car, 2), parts = models.cabinParts(car, 2), list = [c.body, c.glass];
      for (const [s, hip] of shapes.SHAPES[car].seats.entries()) {
        const roof = new Map(), x0 = hip[0] - 0.35, z0 = hip[2] - 0.35, from = hip[1] + shapes.ORIGIN + 0.6, N = Math.ceil(0.8 / G);
        for (const g of list) { const q = g.getAttribute('position'), ix = g.index; const at = (k) => [q.getX(k), q.getY(k), q.getZ(k)]; const n = ix ? ix.count : q.count;
          for (let t = 0; t < n; t += 3) { const [A, B, C] = [0, 1, 2].map((k) => at(ix ? ix.getX(t + k) : t + k)); if (Math.max(A[1], B[1], C[1]) < from) continue; const lo = [0, 2].map((k) => Math.min(A[k], B[k], C[k])), hi = [0, 2].map((k) => Math.max(A[k], B[k], C[k])); if (hi[0] < x0 || lo[0] > x0 + 0.7 || hi[1] < z0 || lo[1] > z0 + 0.8) continue;
            const d = (B[2] - C[2]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[2] - C[2]); if (Math.abs(d) < 1e-9) continue;
            for (let i = Math.max(0, Math.ceil((lo[0] - x0) / G)); i <= Math.min(N, Math.floor((hi[0] - x0) / G)); i++) for (let j = Math.max(0, Math.ceil((lo[1] - z0) / G)); j <= Math.min(N, Math.floor((hi[1] - z0) / G)); j++) { const x = x0 + i * G, z = z0 + j * G, u = ((B[2] - C[2]) * (x - C[0]) + (C[0] - B[0]) * (z - C[2])) / d, v = ((C[2] - A[2]) * (x - C[0]) + (A[0] - C[0]) * (z - C[2])) / d; if (u < -0.01 || v < -0.01 || u + v > 1.01) continue; const y = u * A[1] + v * B[1] + (1 - u - v) * C[1]; if (y < from + 0.05) continue; const key = i * 1000 + j; if (!(roof.get(key) > y)) roof.set(key, y); } } }
        for (const w of who) { const h = people.personShapes(w, 1).head, q = h.getAttribute('position'), used = new Set(h.index.array), J = body.NECK_J; let best = 9, y9 = 0;
          for (const yaw of [0, 0.7, -0.7]) for (const k of used) { const y = q.getY(k); if (y < 0.64) continue; const dx = q.getX(k) - J[0], dz = q.getZ(k) - J[2], x = J[0] + dx * Math.cos(yaw) + dz * Math.sin(yaw) + hip[0], z = J[2] - dx * Math.sin(yaw) + dz * Math.cos(yaw) + hip[2], r2 = roof.get(Math.round((x - x0) / G) * 1000 + Math.round((z - z0) / G)); if (r2 === undefined) continue; const room = r2 - (y + hip[1] + shapes.ORIGIN); if (room < best) { best = room; y9 = yaw; } }
          out.push([car, s, w, best, y9, roof.size]); }
      }
    }
    return out;
  }, (process.env.CARS ?? 'swift,fortuner,brz,porsche,m8,scorpio,alto,wrangler,nano,ferrari,m4,amg').split(','));
  const who = [...new Set(r.map((x) => x[2]))]; console.log('car seat'.padEnd(12), who.map((w) => w.padStart(14)).join(''));
  for (const k of new Set(r.map((x) => `${x[0]} ${x[1]}`))) console.log(k.padEnd(12), r.filter((x) => `${x[0]} ${x[1]}` === k).map((x) => `${(x[3] * 1000).toFixed(0)} mm @${x[4]}`.padStart(14)).join(''));
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 500)); } finally { await browser.close(); }
