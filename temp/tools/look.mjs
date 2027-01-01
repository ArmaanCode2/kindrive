// One moment after the other in the game itself, each frozen: SCENES='[["name","clear-evening",700,[150,1.6,6,0,0.6,0,40] or 0 (behind the car)],...]' ; every picture once as it is and once with OFF='js' done (its return value: what puts it back).
// BASE=http://127.0.0.1:5173 CAR=brz TIER=high node temp/tools/look.mjs <name>: temp/tools/out/effects/look-<name>.jpg, and the numbers of READ='js' for each
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:5173', out = 'temp/tools/out/effects', car = process.env.CAR ?? 'brz', tier = process.env.TIER ?? 'high'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, errors = new Set();
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
try {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); p.setDefaultTimeout(45000); p.on('pageerror', (e) => errors.add(e.message.slice(0, 300))); p.on('console', (e) => { if (e.type() === 'error' || /THREE/.test(e.text())) errors.add(e.text().slice(0, 1500)); });
  await p.goto(`${base}/?tier=${tier}&sky=clear-day&seed=1`); await p.waitForFunction(() => window.__game?.mode === 'menu'); await p.evaluate((car) => { __store.update({ driving: { car } }); __app.solo(); }, car);
  await p.waitForFunction(([car, l]) => __game.mode === 'solo' && __game.carView.carId === car && !/Getting the road ready/.test(document.body.innerText) && __game.toMake.length === 0 && __game.carView.level === l, [car, { high: 0, mid: 1, low: 2 }[tier]]);
  await p.addStyleTag({ content: '#hud, .settings-gear, #ui, .hud-panel, #run, #overlay { display: none !important }' });
  await p.evaluate(() => {
    const g = __game, r = g.rig, up = r.update.bind(r); r.update = (...a) => { const k = up(...a), s = window.__cam; if (s) { const c = r.camera, V = c.position.constructor, on = (x, y, z) => new V(x, y - 0.57, z).applyQuaternion(g.carView.bodyRot).add(g.carView.bodyPos), w = s[0] * Math.PI / 180; c.position.copy(on(s[3] + Math.sin(w) * s[2], s[1], s[5] + Math.cos(w) * s[2])); c.up.set(0, 1, 0); c.lookAt(on(s[3], s[4], s[5])); c.fov = s[6]; c.updateProjectionMatrix(); c.updateMatrixWorld(); } return k; };
    window.__put = (z) => { const r = g.sim.road, turn = Math.atan(r.lateralSlope(z)) / 2; g.sim.restoreCar({ px: r.pointAt(z, -7.05).x, py: r.elevation(z) + 0.6, pz: r.pointAt(z, -7.05).z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset(); };
    const real = window.requestAnimationFrame.bind(window);
    window.__hold = () => new Promise((done) => { window.requestAnimationFrame = (cb) => { window.__cb = cb; window.requestAnimationFrame = () => 0; done(); return 0; }; }); window.__go = () => { window.requestAnimationFrame = real; real(window.__cb); };
    window.__draw = () => { const r = g.renderer; g.drawReflection(); g.drawAir(); g.picture.beginWorld(); r.render(g.ctx.scene, g.rig.camera); g.air.end(); g.picture.endWorld(g.rig.camera); g.picture.finish(false); return r.domElement.toDataURL('image/png'); };
  });
  const shots = [];
  for (const [what, sky, z, cam] of JSON.parse(process.env.SCENES)) {
    const [weather, time] = sky.split('-');
    await p.evaluate(([weather, time, z, cam]) => { const g = __game; g.debugSky = { weather, time }; g.sim.sky = g.debugSky; __put(z); window.__cam = cam || null; if (g.rig.mode !== 'chase') g.rig.setMode('chase'); }, [weather, time, z, cam]); await p.waitForTimeout(2200);
    const { list, read } = await p.evaluate(async ([what, off, read]) => { await __hold(); const list = [[what, __draw()]], n = read ? await eval(`(async()=>{${read}})()`) : null; if (off) { const back = await eval(`(async()=>{${off}})()`); list.push([what + ', without', __draw()]); back?.(); } __go(); return { list, read: n }; }, [what, process.env.OFF ?? '', process.env.READ ?? '']);
    if (read !== null) console.log(what, JSON.stringify(read)); shots.push(...list);
  }
  const s = await p.context().newPage(); await s.setViewportSize({ width: 1920, height: 200 });
  await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:14px sans-serif;display:grid;grid-template-columns:repeat(${process.env.COLS ?? 2},1fr);gap:4px">${shots.map(([k, u]) => `<div><img style="width:100%;display:block" src="${u}">${k}</div>`).join('')}`);
  await s.screenshot({ path: `${out}/look-${process.argv[2] ?? 'now'}.jpg`, type: 'jpeg', quality: 92, fullPage: true });
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 700)); } finally { console.log(errors.size ? [...errors].join('\n') : 'no errors'); await b.close(); }
