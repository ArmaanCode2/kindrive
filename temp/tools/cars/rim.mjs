// Is the steering wheel's axis right? The rim, in its own space, must lie flat (lean near 0). node temp/tools/cars/rim.mjs ; BASE
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true });
try {
  const p = await (await b.newContext()).newPage(); await p.goto(`${process.env.BASE ?? 'http://127.0.0.1:5173'}/temp/tools/people/studio.html`); await p.waitForFunction(() => window.studio, null, { timeout: 30000 });
  console.log(await p.evaluate(async (ids) => { const M = await import('/src/render/playerModels.ts'), out = [];
    for (const id of ids) { await M.loadCar(id, 2); await M.loadCar(id, 0); const { rim } = M.cabinParts(id, 0); if (!rim) continue; const t = M.steeringOf(id).tilt, q = rim.getAttribute('position'), P = [];
      for (let i = 0; i < q.count; i++) { const v = [q.getX(i), q.getY(i), q.getZ(i)], d = Math.hypot(...v); if (d > 0.86 && d < 1.16) P.push(v); }
      // The direction in which the ring is thinnest is its axis; it leans in the plane of y and z alone: try angles.
      let best = [9, 0]; for (let a = -1.2; a <= 1.2; a += 0.005) { const c = Math.cos(a), s = Math.sin(a), h = P.map(([, y, z]) => z * c - y * s), mid = h.reduce((x, y) => x + y, 0) / h.length, sp = Math.sqrt(h.reduce((x, y) => x + (y - mid) ** 2, 0) / h.length); if (sp < best[0]) best = [sp, a, mid]; }
      out.push(`${id}: tilt now ${t}, right tilt ${(t + best[1]).toFixed(3)} (rim ${(best[0]).toFixed(3)} thick, middle ${best[2].toFixed(3)}, ${P.length} points)`); }
    return out.join('\n'); }, (process.env.CARS ?? 'swift,fortuner,brz,porsche,m8,scorpio,alto,wrangler,nano,ferrari,m4,amg').split(',')));
} catch (e) { console.log('ERROR', String(e).slice(0, 500)); } finally { await b.close(); }
