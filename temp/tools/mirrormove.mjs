// Does what a car mirrors move as it should (liveMirror.ts)? One drive, step by step (1/60 s each), every picture of it drawn once for each way in WAYS: '5' all faces fresh in every picture (what it should look
// like), '2' or '1' that many, '0' without. They come side by side, under them how far each is from the first way (8 times brighter), and the numbers for it: a face that jumps when it is drawn shows as a number
// that goes up and down. Several drives in one go: CASES='[["name", kmh, metres along the road, [camera as in look.mjs], [x, y, w, h of 960 x 540 shown], "clear-day", [dx, dz] of a car that drives along beside ours]]'
// BASE=http://127.0.0.1:5173 CAR=m4 CASES='[["coast",200,1500,[250,1.2,5,-0.8,0.75,-0.6,22],[0,0,960,540],"clear-day"]]' WAYS=5,2,1 SHOW=6 node temp/tools/mirrormove.mjs
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const E = process.env, local = E.LOCALAPPDATA, base = E.BASE ?? 'http://127.0.0.1:5173', out = 'temp/tools/out/effects', car = E.CAR ?? 'm4', show = Number(E.SHOW ?? 6), ways = (E.WAYS ?? '5,2,1').split(','); mkdirSync(out, { recursive: true });
const cases = JSON.parse(E.CASES ?? '[["coast",200,1500,[250,1.2,5,-0.8,0.75,-0.6,22],[0,0,960,540],"clear-day"]]');
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, errors = new Set();
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
try {
  const p = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage(); p.setDefaultTimeout(90000); p.on('pageerror', (e) => errors.add(e.message.slice(0, 300))); p.on('console', (e) => { if (e.type() === 'error' || /THREE/.test(e.text())) errors.add(e.text().slice(0, 600)); });
  await p.goto(`${base}/?tier=high&sky=clear-day&seed=1`); await p.waitForFunction(() => window.__game?.mode === 'menu'); await p.evaluate((car) => { __store.update({ driving: { car } }); __app.solo(); }, car);
  await p.waitForFunction((car) => __game.mode === 'solo' && __game.carView.carId === car && !/Getting the road ready/.test(document.body.innerText) && __game.toMake.length === 0 && __game.carView.level === 0 && __game.live, car);
  await p.addStyleTag({ content: '#hud, .settings-gear, #ui, .hud-panel, #run, #overlay { display: none !important }' });
  await p.keyboard.down('w');
  await p.evaluate(async () => {
    const g = __game, r = g.rig, up = r.update.bind(r);
    g.pacer.shouldRender = () => true; g.governor.sample = () => false; g.governor.spared = 0;
    r.update = (...a) => { const k = up(...a), s = window.__cam, c = r.camera; if (!s) return k; const V = c.position.constructor, on = (x, y, z) => new V(x, y - 0.57, z).applyQuaternion(g.carView.bodyRot).add(g.carView.bodyPos), w = s[0] * Math.PI / 180; c.position.copy(on(s[3] + Math.sin(w) * s[2], s[1], s[5] + Math.cos(w) * s[2])); c.up.set(0, 1, 0); c.lookAt(on(s[3], s[4], s[5])); c.fov = s[6]; c.updateProjectionMatrix(); c.updateMatrixWorld(); return k; };
    (await import('/src/traffic/conveyor.ts')).setTrafficDensityOverride(1); // (an empty road)
    // (A picture of its own for each way; where its faces were drawn from is kept beside it.)
    const u = g.ctx.sky.mesh.material.uniforms, Live = g.live.constructor, around = g.live.around, all = new Map(), from = u.kdLiveFrom.value;
    window.__way = '5'; window.__before = () => {};
    g.live.setOn(false); g.live = { setOn() {}, update(...a) {
      __before(); const w = window.__way; if (w === '0') { u.kdLiveMid.value.w = 0; return; }
      let l = all.get(w); if (!l) { l = { live: new Live(g.renderer, around), from: from.map((v) => v.clone()) }; l.live.setOn(true); all.set(w, l); }
      from.forEach((v, i) => v.copy(l.from[i])); l.live.perPicture = Number(w); l.live.update(...a); l.from.forEach((v, i) => v.copy(from[i]));
    } };
    window.__again = () => { g.drawReflection(); g.drawAir(); g.picture.beginWorld(); g.renderer.render(g.ctx.scene, g.rig.camera); g.air.end(); g.picture.endWorld(g.rig.camera); g.picture.finish(false); };
    let cb = null; await new Promise((done) => { window.requestAnimationFrame = (f) => { cb = f; window.requestAnimationFrame = (f) => { cb = f; return 0; }; done(); return 0; }; });
    let t = performance.now() + 50; window.__step = () => { t += 1000 / 60; const f = cb; f(t); };
  });
  for (const [name, kmh, at, cam, crop, sky, beside] of cases) {
    const shots = await p.evaluate(async ([ways, kmh, at, cam, crop, show, sky, beside]) => {
      const g = __game, V = g.pos.constructor, out = [], [weather, time] = sky.split('-'); window.__cam = cam; g.debugSky = { weather, time }; g.sim.sky = g.debugSky;
      if (beside && !window.__friend) { const f = window.__friend = new g.carView.constructor(g.carMaterial, true, 0xd8d8d8, g.fadedMaterial); g.ctx.scene.add(f.root); f.setCar(g.carView.carId); f.setDetail(0); }
      const along = () => { const f = window.__friend; if (!f) return; g.remoteViews[7] = beside ? f : null; f.setVisible(!!beside); if (beside) f.updateRemote(new V(beside[0], 0, beside[1]).applyQuaternion(g.carView.bodyRot).add(g.carView.bodyPos), g.carView.bodyRot, 0, kmh / 3.6, new V(), 1 / 60); };
      const el = g.renderer.domElement, c2 = document.createElement('canvas'); c2.width = el.width; c2.height = el.height; const x2 = c2.getContext('2d', { willReadFrequently: true });
      const put = () => { const R = g.sim.road, z = at, turn = Math.atan(R.lateralSlope(z)) / 2, q = R.pointAt(z, -7.05), v = kmh / 3.6; g.sim.restoreCar({ px: q.x, py: R.elevation(z) + 0.57, pz: q.z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: v * Math.sin(2 * turn), vy: 0, vz: v * Math.cos(2 * turn), wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset(); };
      window.__before = along; put(); for (let i = 0; i < 20; i++) { __step(); await new Promise((ok) => setTimeout(ok, 30)); } put();
      const [cx, cy, cw, ch] = crop, seen = ways.map(() => []), what = (w) => w === '0' ? 'without' : `${w} faces`, places = [];
      for (let i = -50; i < 18; i++) {
        ways.forEach((w, n) => { window.__way = w; if (n === 0) __step(); else __again(); if (i < 0) return; x2.drawImage(el, 0, 0); seen[n].push(x2.getImageData(0, 0, c2.width, c2.height).data); });
        if (i >= 0) places.push((g.pos.z + g.originZ).toFixed(1));
      }
      const far = (a, b) => { let s = 0, n = 0; for (let y = cy; y < cy + ch; y += 2) for (let x = cx; x < cx + cw; x += 2) { const o = (y * c2.width + x) * 4; s += Math.abs(a[o] - b[o]) + Math.abs(a[o + 1] - b[o + 1]) + Math.abs(a[o + 2] - b[o + 2]); n += 3; } return +(s / n).toFixed(2); };
      ways.forEach((w, n) => {
        for (const off of n && w !== '0' ? [0, 1] : [0]) for (let i = 0; i < show; i++) { const d = seen[n][i], f = seen[0][i], c3 = document.createElement('canvas'); c3.width = cw; c3.height = ch; const x3 = c3.getContext('2d'), im = x3.createImageData(cw, ch); for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const o = ((y + cy) * c2.width + x + cx) * 4, q = (y * cw + x) * 4; for (let j = 0; j < 3; j++) im.data[q + j] = off ? Math.abs(d[o + j] - f[o + j]) * 8 : d[o + j]; im.data[q + 3] = 255; } x3.putImageData(im, 0, 0); out.push([`${what(w)}, picture ${i}${off ? ', off by (x 8)' : ''}`, c3.toDataURL('image/jpeg', 0.92), w, off]); }
        out.push([null, { way: w, z: places[0] + ' to ' + places.at(-1), kmh: Math.round(g.sim.snapshot.speed * 3.6), fromFirst: seen[n].map((d, i) => far(d, seen[0][i])).join(' '), step: seen[n].slice(1).map((d, i) => far(d, seen[n][i])).join(' ') }]);
      });
      return out;
    }, [ways, kmh, at, cam, crop, show, sky ?? 'clear-day', beside ?? null]);
    for (const [k, v] of shots) if (k === null) console.log(name, JSON.stringify(v));
    const list = shots.filter(([k]) => k).sort((a, b) => ways.indexOf(a[2]) - ways.indexOf(b[2]) || a[3] - b[3]), s = await p.context().newPage(); await s.setViewportSize({ width: 1920, height: 200 });
    await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:12px sans-serif;display:grid;grid-template-columns:repeat(${E.COLS ?? show},1fr);gap:3px">${list.map(([k, u]) => `<div><img style="width:100%;display:block" src="${u}">${k}</div>`).join('')}`);
    await s.screenshot({ path: `${out}/move-${name}.jpg`, type: 'jpeg', quality: 92, fullPage: true }); await s.close();
  }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 900)); } finally { console.log(errors.size ? [...errors].join('\n') : 'no errors'); await b.close(); }
