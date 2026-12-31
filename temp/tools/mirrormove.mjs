// Does what a car mirrors move as it should (liveMirror.ts)? The same drive, step by step (1/60 s each), once for each way in WAYS: '5' all faces fresh in every picture (what it should look like),
// '2' or '1' that many, '0' without. The same pictures of each side by side, and how far each is from the first way: a face that jumps when it is drawn shows as a number that goes up and down.
// BASE=http://127.0.0.1:5173 CAR=m4 KMH=200 AT=1500 SKY=clear-day CAM='[250,1.2,5,-0.8,0.75,-0.6,22]' WAYS=5,2,1 SHOW=6 node temp/tools/mirrormove.mjs <name>
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const E = process.env, local = E.LOCALAPPDATA, base = E.BASE ?? 'http://127.0.0.1:5173', out = 'temp/tools/out/effects', car = E.CAR ?? 'm4', kmh = Number(E.KMH ?? 200), at = Number(E.AT ?? 1500), sky = E.SKY ?? 'clear-day', show = Number(E.SHOW ?? 6), ways = (E.WAYS ?? '5,2,1').split(','), cam = JSON.parse(E.CAM ?? '[250,1.2,5,-0.8,0.75,-0.6,22]'); mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, errors = new Set();
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
try {
  const p = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage(); p.setDefaultTimeout(45000); p.on('pageerror', (e) => errors.add(e.message.slice(0, 300))); p.on('console', (e) => { if (e.type() === 'error' || /THREE/.test(e.text())) errors.add(e.text().slice(0, 600)); });
  await p.goto(`${base}/?tier=high&sky=${sky}&seed=1&traffic=${E.TRAFFIC ?? 'light'}`); await p.waitForFunction(() => window.__game?.mode === 'menu'); await p.evaluate((car) => { __store.update({ driving: { car } }); __app.solo(); }, car);
  await p.waitForFunction((car) => __game.mode === 'solo' && __game.carView.carId === car && !/Getting the road ready/.test(document.body.innerText) && __game.toMake.length === 0 && __game.carView.level === 0 && __game.live, car);
  await p.addStyleTag({ content: '#hud, .settings-gear, #ui, .hud-panel, #run, #overlay { display: none !important }' });
  await p.keyboard.down('w');
  const shots = await p.evaluate(async ([ways, kmh, at, cam, show, off]) => {
    const g = __game, r = g.rig, up = r.update.bind(r), live = g.live, draw = live.update.bind(live), u = g.ctx.sky.mesh.material.uniforms;
    g.pacer.shouldRender = () => true; g.governor.sample = () => false;
    r.update = (...a) => { const k = up(...a), c = r.camera, V = c.position.constructor, s = cam, on = (x, y, z) => new V(x, y - 0.57, z).applyQuaternion(g.carView.bodyRot).add(g.carView.bodyPos), w = s[0] * Math.PI / 180; c.position.copy(on(s[3] + Math.sin(w) * s[2], s[1], s[5] + Math.cos(w) * s[2])); c.up.set(0, 1, 0); c.lookAt(on(s[3], s[4], s[5])); c.fov = s[6]; c.updateProjectionMatrix(); c.updateMatrixWorld(); return k; };
    let cb = null; const real = window.requestAnimationFrame.bind(window);
    await new Promise((done) => { window.requestAnimationFrame = (f) => { cb = f; window.requestAnimationFrame = (f) => { cb = f; return 0; }; done(); return 0; }; });
    let t = performance.now() + 50; const step = () => { t += 1000 / 60; const f = cb; f(t); };
    const el = g.renderer.domElement, c2 = document.createElement('canvas'); c2.width = el.width; c2.height = el.height; const x2 = c2.getContext('2d', { willReadFrequently: true }), out = [];
    const put = () => { const R = g.sim.road, z = at, turn = Math.atan(R.lateralSlope(z)) / 2, q = R.pointAt(z, -7.05), v = kmh / 3.6; g.sim.restoreCar({ px: q.x, py: R.elevation(z) + 0.57, pz: q.z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: v * Math.sin(2 * turn), vy: 0, vz: v * Math.cos(2 * turn), wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset(); };
    if (off) eval(off);
    let first = null;
    // (Once for nothing: the first run begins a part of a step off the others.)
    put(); for (let i = 0; i < 68; i++) step();
    for (const way of ways) {
      live.perPicture = Math.max(1, Number(way)); live.update = way === '0' ? () => { u.kdLiveMid.value.w = 0; } : draw;
      put(); for (let i = 0; i < 50; i++) step();
      const mine = [], places = [];
      for (let i = 0; i < 18; i++) { step(); x2.drawImage(el, 0, 0); mine.push(x2.getImageData(0, 0, c2.width, c2.height).data); places.push(g.pos.z.toFixed(2)); if (i < show) out.push([`${way === '0' ? 'without' : way + ' faces'}, picture ${i}`, el.toDataURL('image/jpeg', 0.92)]); if (i < show) x2.drawImage(el, 0, 0); }
      const far = (a, b) => { let s = 0, n = 0; for (let y = Math.floor(c2.height * 0.3); y < c2.height * 0.8; y += 2) for (let x = Math.floor(c2.width * 0.2); x < c2.width * 0.8; x += 2) { const o = (y * c2.width + x) * 4; s += Math.abs(a[o] - b[o]) + Math.abs(a[o + 1] - b[o + 1]) + Math.abs(a[o + 2] - b[o + 2]); n += 3; } return +(s / n).toFixed(2); };
      first ??= mine; out.push([null, { way, z: places[0] + ' to ' + places.at(-1), kmh: Math.round(g.sim.snapshot.speed * 3.6), fromFirst: mine.map((d, i) => far(d, first[i])).join(' '), step: mine.slice(1).map((d, i) => far(d, mine[i])).join(' ') }]);
    }
    window.requestAnimationFrame = real; return out;
  }, [ways, kmh, at, cam, show, E.EVAL ?? '']);
  for (const [k, v] of shots) if (k === null) console.log(JSON.stringify(v));
  const s = await p.context().newPage(); await s.setViewportSize({ width: 1920, height: 200 });
  await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:12px sans-serif;display:grid;grid-template-columns:repeat(${E.COLS ?? show},1fr);gap:3px">${shots.filter(([k]) => k).map(([k, u]) => `<div><img style="width:100%;display:block" src="${u}">${k}</div>`).join('')}`);
  await s.screenshot({ path: `${out}/move-${process.argv[2] ?? 'now'}.jpg`, type: 'jpeg', quality: 92, fullPage: true });
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 900)); } finally { console.log(errors.size ? [...errors].join('\n') : 'no errors'); await b.close(); }
