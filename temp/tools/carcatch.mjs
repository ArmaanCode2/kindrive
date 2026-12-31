// Cars in the shadow of a bridge and in the sun: as they are, and if they caught shadows (with several values of the bias). And the wet road close up. BASE=... node temp/tools/carcatch.mjs
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:5173', out = 'temp/tools/out/effects'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, errors = new Set();
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
const CASES = [['sun', 'clear-day', 330, [35, 1.5, 4.6, 0, 0.6, 0, 38]], ['bridge', 'clear-day', 2900, [150, 1.6, 6, 0, 0.6, 0, 40]], ['low', 'clear-morning', 330, [215, 1.4, 5, 0, 0.6, 0, 40]]];
try {
  const p = await (await b.newContext({ viewport: { width: 1100, height: 640 } })).newPage(); p.setDefaultTimeout(60000); p.on('pageerror', (e) => errors.add(e.message.slice(0, 300)));
  await p.goto(`${base}/?tier=high&sky=clear-day&seed=1`); await p.waitForFunction(() => window.__game?.mode === 'menu'); await p.evaluate(() => { __store.update({ driving: { car: 'brz' } }); __app.solo(); });
  await p.waitForFunction(() => __game.mode === 'solo' && __game.carView.carId === 'brz' && !/Getting the road ready/.test(document.body.innerText) && __game.toMake.length === 0 && __game.carView.level === 0);
  await p.addStyleTag({ content: '#hud, .settings-gear, #ui, .hud-panel, #run, #overlay { display: none !important }' });
  await p.evaluate(() => {
    const g = __game, r = g.rig, up = r.update.bind(r); r.update = (...a) => { const k = up(...a), s = window.__cam; if (s) { const c = r.camera, V = c.position.constructor, on = (x, y, z) => new V(x, y - 0.57, z).applyQuaternion(g.carView.bodyRot).add(g.carView.bodyPos), w = s[0] * Math.PI / 180; c.position.copy(on(s[3] + Math.sin(w) * s[2], s[1], s[5] + Math.cos(w) * s[2])); c.up.set(0, 1, 0); c.lookAt(on(s[3], s[4], s[5])); c.fov = s[6]; c.updateProjectionMatrix(); c.updateMatrixWorld(); } return k; };
    window.__put = (z) => { const r = g.sim.road, turn = Math.atan(r.lateralSlope(z)) / 2; g.sim.restoreCar({ px: r.pointAt(z, -7.05).x, py: r.elevation(z) + 0.6, pz: r.pointAt(z, -7.05).z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset(); };
    const real = window.requestAnimationFrame.bind(window);
    window.__hold = () => new Promise((done) => { window.requestAnimationFrame = (cb) => { window.__cb = cb; window.requestAnimationFrame = () => 0; done(); return 0; }; }); window.__go = () => { window.requestAnimationFrame = real; real(window.__cb); };
    window.__draw = () => { const r = g.renderer; g.drawReflection(); g.drawAir(); g.picture.beginWorld(); r.render(g.ctx.scene, g.rig.camera); g.air.end(); g.picture.endWorld(g.rig.camera); g.picture.finish(false); return r.domElement.toDataURL('image/png'); };
  });
  const shots = [];
  for (const [what, sky, z, cam] of CASES) {
    const [weather, time] = sky.split('-');
    await p.evaluate(([weather, time, z, cam]) => { const g = __game; g.debugSky = { weather, time }; g.sim.sky = g.debugSky; __put(z); window.__cam = cam; }, [weather, time, z, cam]); await p.waitForTimeout(3000);
    shots.push(...await p.evaluate(async (what) => {
      await __hold(); const g = __game, all = [g.carView.body, g.carView.wheels], s = g.ctx.sun.shadow, list = [[`${what}: as it is`, __draw()]];
      all.forEach((o) => { o.receiveShadow = true; });
      for (const bias of [0, -0.0002, -0.0005]) { s.bias = bias; list.push([`${what}: caught, bias ${bias}`, __draw()]); }
      s.bias = 0; all.forEach((o) => { o.receiveShadow = false; }); __go(); return list;
    }, what));
  }
  await p.evaluate(() => { window.__cam = null; const g = __game; g.debugSky = { weather: 'rain', time: 'night' }; g.sim.sky = g.debugSky; __put(4750); if (g.rig.mode !== 'chase') g.rig.setMode('chase'); }); await p.waitForTimeout(3000);
  const wet = await p.evaluate(async () => { await __hold(); const u = __draw(); __go(); return u; }); writeFileSync(`${out}/wet.png`, Buffer.from(wet.split(',')[1], 'base64'));
  const s = await p.context().newPage(); await s.setViewportSize({ width: 1920, height: 200 });
  await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:14px sans-serif;display:grid;grid-template-columns:repeat(4,1fr);gap:4px">${shots.map(([k, u]) => `<div><img style="width:100%;display:block" src="${u}">${k}</div>`).join('')}`);
  await s.screenshot({ path: `${out}/carcatch.jpg`, type: 'jpeg', quality: 92, fullPage: true }); shots.forEach(([k, u]) => writeFileSync(`${out}/catch-${k.replace(/[^a-z0-9]+/gi, '-')}.png`, Buffer.from(u.split(',')[1], 'base64')));
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 700)); } finally { console.log(errors.size ? [...errors].join('\n') : 'no errors'); await b.close(); }
