// Free pictures of a place: the camera stands where you say. node temp/tools/look.mjs name "z,off,up,toZ,toOff,toUp;..." ; RUN=1 SKY=clear-day BASE= TIER= (offsets: + is left of the road's middle; metres over the road)
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'look', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] }), seen = new Set(), files = [];
try {
  const [w, h] = (process.env.SIZE ?? '1280x720').split('x').map(Number), p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage();
  p.on('pageerror', (e) => seen.add(e.message.slice(0, 500))); p.on('console', (e) => { if (e.type() === 'error' || /THREE|shader/i.test(e.text())) seen.add(e.text().slice(0, 900)); });
  await p.goto(`${process.env.BASE ?? 'http://127.0.0.1:5174'}/?solo&traffic=${process.env.TRAFFIC ?? 'dense'}&tier=${process.env.TIER ?? 'high'}&seed=1&sky=${process.env.SKY ?? 'clear-day'}`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 30000 });
  await p.addStyleTag({ content: '#hud, .settings-gear { display: none !important }' }); await p.evaluate((run) => { if (__game.sim.takeRoad(run)) __game.newRoad(); }, Number(process.env.RUN ?? 1)); await p.waitForTimeout(800);
  for (const [i, spot] of process.argv[3].split(';').entries()) {
    const n = spot.split(',').map(Number);
    await p.evaluate(([z, off, up, toZ, toOff, toUp, carZ]) => {
      const g = __game, r = g.sim.road, at = carZ ?? (z + toZ) / 2, turn = Math.atan(r.lateralSlope(at)) / 2, c = r.pointAt(at, -10.75);
      g.sim.restoreCar({ px: c.x, py: r.elevation(at) + 0.6, pz: c.z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset();
      if (!g.__update) { g.__update = g.rig.update.bind(g.rig); g.rig.update = (...a) => { g.__update(...a); if (g.__eye) { const [z, off, up, toZ, toOff, toUp] = g.__eye, L = (q) => g.physics?.localZ?.(q) ?? g.sim.physics.localZ(q), a1 = r.pointAt(z, off), x = a1.x, zz = L(a1.z), y = r.elevation(z) + up, b1 = r.pointAt(toZ, toOff); g.rig.camera.position.set(x, y, zz); g.rig.camera.lookAt(b1.x, r.elevation(toZ) + toUp, L(b1.z)); g.rig.camera.fov = 55; g.rig.camera.updateProjectionMatrix(); } }; }
      g.__eye = [z, off, up, toZ, toOff, toUp];
    }, n);
    await p.waitForTimeout(900); const f = `temp/tools/out/p8/${name}-${i}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 88 }); files.push([spot, f]);
  }
  const cols = Number(process.env.COLS ?? 2), cw = Math.floor(1900 / cols), sheet = await p.context().newPage(); await sheet.setViewportSize({ width: 1920, height: 200 });
  await sheet.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(${cols},${cw}px);gap:4px">${files.map(([t, f]) => `<div><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}">${t}</div>`).join('')}</body>`); await sheet.screenshot({ path: `temp/tools/out/p8/look-${name}.jpg`, type: 'jpeg', quality: 86, fullPage: true });
} catch (e) { console.log('ERROR', String(e).slice(0, 700)); } finally { console.log(seen.size ? [...seen].join('\n').slice(0, 2500) : 'no errors'); await b.close(); }
