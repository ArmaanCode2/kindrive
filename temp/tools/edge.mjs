// How far the land right beside the road is above or below it on 40 roads, and a picture where it is worst. Needs the page on 5173.
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const p = await (await browser.newContext({ viewport: { width: 1200, height: 675 } })).newPage(); p.on('pageerror', (e) => console.log('error', e.message));
  await p.goto('http://127.0.0.1:5173/?tier=high&sky=clear-day'); await p.locator('[data-act=solo]:visible').waitFor({ timeout: 40000 }); await p.waitForFunction(() => __game.lastFrame > 0);
  const worst = await p.evaluate(async () => {
    const { Road, ROAD, roadSeedOf } = await import('/src/world/road.ts'), t = await import('/src/world/chunkGeometry.ts'), g = await import('/src/world/regions.ts'), terr = t.terrainHeight ? t : await import('/src/world/terrain.ts');
    const out = []; for (let run = 1; run <= 40; run++) { const seed = run * 7717, r = new Road(roadSeedOf(seed)); let w = { d: 0 };
      for (let z = -200; z < 6000; z += 20) for (const side of [-1, 1]) { const d = terr.terrainHeight(r, z, side * (ROAD.outerEdge + 3.2)) - r.elevation(z); if (Math.abs(d) > Math.abs(w.d)) w = { d, z, side, kind: g.kindOf(r.seed, g.regionAt(z)), profile: [0.2, 1, 2, 3, 4, 6, 10].map((x) => +(terr.terrainHeight(r, z, side * (ROAD.outerEdge + 0.2 + x)) - r.elevation(z)).toFixed(2)) }; }
      out.push({ run, seed, ...w }); } return out.sort((a, b) => Math.abs(b.d) - Math.abs(a.d)); });
  for (const w of worst.slice(0, 5)) console.log(JSON.stringify(w)); console.log('median', worst[20].d.toFixed(2), 'kinds', JSON.stringify(worst.reduce((a, w) => ((a[w.kind] = (a[w.kind] ?? 0) + 1), a), {})));
  const w = worst[0]; await p.locator('[data-act=solo]').click(); await p.waitForTimeout(300);
  await p.evaluate((w) => { const g = __game; g.startRun(w.seed, 0, { weather: 'clear', time: 'day' }); const r = g.sim.road, z = w.z - 14, at = r.levelAt(z, -9.5), yaw = Math.atan(r.lateralSlope(z)); g.sim.restoreCar({ px: at.x, py: at.y + 0.6, pz: z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 }); g.afterRestart(); g.rig.setMode('wide'); g.sim.setClockFrozen(true); }, w); await p.waitForTimeout(1500);
  await p.screenshot({ path: 'temp/tools/out/ui/edge.jpg', type: 'jpeg', quality: 88 });
} catch (e) { console.log('ERROR', String(e).slice(0, 400)); } finally { await browser.close(); }
