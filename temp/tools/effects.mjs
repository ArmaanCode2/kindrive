// Is every effect really in the picture? One moment is frozen and drawn again with one effect at a time switched off; how much of the picture changes is printed, and the pictures go side by side.
// BASE=http://127.0.0.1:5173 node temp/tools/effects.mjs [name]; TIER=high ONLY=1,3 (which scenes)
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'now', tier = process.env.TIER ?? 'high', base = process.env.BASE ?? 'http://127.0.0.1:5173', out = 'temp/tools/out/effects'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, errors = new Set();
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
// [what, sky, where, effects to switch off]
const SCENES = [
  ['sun ahead', 'clear-evening', 'open', ['bloom', 'shafts', 'shadows', 'corners', 'vignette', 'edge']],
  ['noon, bridge', 'clear-day', 'bridge', ['shadows', 'corners', 'carCatch', 'edge']],
  ['clouds, forest', 'cloudy-day', 'forest', ['corners', 'bloom', 'fog']],
  ['fog at night', 'fog-night', 'open', ['air', 'fog', 'bloom', 'beam']],
  ['rain at night, town', 'rain-night', 'town', ['mirror', 'bloom', 'beam', 'air']],
  ['night', 'clear-night', 'open', ['beam', 'edge', 'bloom', 'shadows']],
];
const only = process.env.ONLY?.split(',').map(Number);
try {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); p.setDefaultTimeout(90000);
  p.on('pageerror', (e) => errors.add(e.message.slice(0, 300))); p.on('console', (e) => { if (e.type() === 'error') errors.add(e.text().slice(0, 300)); });
  await p.goto(`${base}/?solo&traffic=dense&tier=${tier}&seed=1&sky=clear-day`); await p.waitForFunction(() => window.__game?.mode === 'solo' && !/Getting the road ready/.test(document.body.innerText));
  await p.addStyleTag({ content: '#hud, .settings-gear { display: none !important }' }); await p.waitForTimeout(2500);
  await p.evaluate(async (car) => {
    const { WORLD } = await import('/src/render/worldShading.ts'), land = await import('/src/world/landmarks.ts'), reg = await import('/src/world/regions.ts');
    window.__W = WORLD; const g = __game, seed = g.sim.road.seed;
    window.__at = { open: 420 };
    for (let n = 1; n < 14; n++) { const l = land.landmarkAt(seed, n); if (l?.kind === 'bridge' && !__at.bridge) __at.bridge = l.z; }
    for (let n = 0; n < 9; n++) { const k = reg.kindOf(seed, n), z = reg.regionStart(n) + 500; if (k === reg.TOWN) __at.town ??= z; if (k === reg.FOREST && n > 0) __at.forest ??= z; }
    window.__put = (z) => { const r = g.sim.road, turn = Math.atan(r.lateralSlope(z)) / 2; g.sim.restoreCar({ px: r.pointAt(z, -7.05).x, py: r.elevation(z) + 0.6, pz: r.pointAt(z, -7.05).z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset(); };
    const real = window.requestAnimationFrame.bind(window);
    window.__hold = () => new Promise((done) => { window.requestAnimationFrame = (cb) => { window.__cb = cb; window.requestAnimationFrame = () => 0; done(); return 0; }; });
    window.__go = () => { window.requestAnimationFrame = real; real(window.__cb); };
    window.__draw = () => { const g = __game, r = g.renderer; g.drawReflection(); if (window.__noMirror) WORLD.kdMirrorOn.value = 0; g.drawAir(); if (window.__noAir) WORLD.kdVolumeDeep.value = 0; g.picture.beginWorld(); r.render(g.ctx.scene, g.rig.camera); g.air.end(); g.picture.endWorld(g.rig.camera); g.picture.finish(false); return r.domElement.toDataURL('image/jpeg', 0.92); };
    const uniform = (u, v = 0) => { const was = u.value; u.value = v; return () => { u.value = was; }; }, field = (o, k, v = 0) => { const was = o[k]; o[k] = v; return () => { o[k] = was; }; };
    window.__off = {
      bloom: () => field(g.picture, 'bloomStrength'), shafts: () => field(g.picture.sun, 'z'), corners: () => field(g.picture, 'shade'), vignette: () => field(g.picture, 'vignette'),
      shadows: () => field(g.ctx.sun.shadow, 'intensity'), edge: () => uniform(WORLD.kdEdgeOn), beam: () => uniform(WORLD.kdHead), mirror: () => field(window, '__noMirror', true),
      air: () => { const a = uniform(WORLD.kdAirLit), c = field(window, '__noAir', true); return () => { a(); c(); }; },
      fog: () => { const f = g.ctx.scene.fog, x = field(f, 'near', 1e5), y = field(f, 'far', 2e5), z = field(WORLD.kdMist.value, 'x'); return () => { x(); y(); z(); }; },
      // (The other way round: what it would be like if cars caught shadows.)
      carCatch: () => { const all = [g.carView.body, g.carView.wheels, ...g.trafficView.bodies], was = all.map((o) => o.receiveShadow); console.log('catches', was[0], was[2]); window.__was = was.slice(0, 3); all.forEach((o) => { o.receiveShadow = true; }); return () => all.forEach((o, i) => { o.receiveShadow = was[i]; }); },
    };
    window.__pixels = async (url) => { const im = await createImageBitmap(await (await fetch(url)).blob()), c = new OffscreenCanvas(im.width, im.height), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); return x.getImageData(0, 0, im.width, im.height).data; };
  });
  console.log(tier, await p.evaluate(() => JSON.stringify({ at: __at, gl: __game.renderer.capabilities.isWebGL2, tone: __game.renderer.toneMapping })));
  for (const [i, [what, sky, where, offs]] of SCENES.entries()) {
    if (only && !only.includes(i)) continue;
    const [weather, time] = sky.split('-');
    await p.evaluate(([weather, time, where]) => { const g = __game; g.debugSky = { weather, time }; g.sim.sky = g.debugSky; __put(__at[where] ?? 420); if (g.rig.mode !== 'chase') g.rig.setMode('chase'); }, [weather, time, where]);
    await p.waitForTimeout(3500); // (what is built and fetched for the place)
    const shots = await p.evaluate(async (offs) => {
      await __hold(); const list = [['as it is', __draw(), 0, 0]], first = await __pixels(list[0][1]);
      for (const k of offs) {
        const back = __off[k](), url = __draw(); back(); const q = await __pixels(url); let sum = 0, n = 0;
        for (let i = 0; i < q.length; i += 4) { const d = (Math.abs(q[i] - first[i]) + Math.abs(q[i + 1] - first[i + 1]) + Math.abs(q[i + 2] - first[i + 2])) / 3; sum += d; if (d > 6) n++; }
        list.push([k, url, sum / (q.length / 4), n / (q.length / 4)]);
      }
      const l = __game.light; __go();
      return { list, light: { sunPower: l.sunPower, disc: l.disc, lamps: l.lamps, bloom: l.bloom, sun: __game.picture.sun.toArray(), shade: __game.picture.shade, shadow: __game.ctx.sun.shadow.intensity, bias: [__game.ctx.sun.shadow.bias, __game.ctx.sun.shadow.normalBias], map: __game.ctx.sun.shadow.mapSize.x, tierNow: __game.tier.name, samples: __game.tier.samples, catches: window.__was } };
    }, offs);
    console.log(`\n${what} (${sky})`, JSON.stringify(shots.light, (_, v) => typeof v === 'number' ? Math.round(v * 1000) / 1000 : v));
    for (const [k, , mean, part] of shots.list.slice(1)) console.log(`  ${k === 'carCatch' ? 'with shadows caught by cars' : 'without ' + k}: ${(part * 100).toFixed(1)} % of the picture changes, on average by ${mean.toFixed(2)} of 255`);
    const s = await p.context().newPage(); await s.setViewportSize({ width: 1920, height: 200 });
    await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:14px sans-serif;display:grid;grid-template-columns:repeat(${shots.list.length > 5 ? 3 : 2},1fr);gap:4px">${shots.list.map(([k, u, , part]) => `<div><img style="width:100%;display:block" src="${u}">${k === 'as it is' ? what + ', as it is' : k === 'carCatch' ? 'cars catch shadows' : 'without ' + k} ${(part * 100).toFixed(1)} %</div>`).join('')}`);
    await s.screenshot({ path: `${out}/${name}-${tier}-${i}.jpg`, type: 'jpeg', quality: 90, fullPage: true }); await s.close();
  }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 700)); } finally { console.log(errors.size ? [...errors].join('\n') : 'no errors'); await b.close(); }
