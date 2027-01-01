// What is sharp and what is not (depthOfField.ts), and light through skin: moments of the menu, of a lobby and of a crash, each frozen and drawn once as it is and once with OFF='js' done (its return value: what puts it back); OFFS='[["name","js"],...]': once with each of them.
// SCENES='[["name","clear-evening",{"at":6,"car":"brz","look":"jett","z":1200,"crash":[2,900],"cam":[...]}],...]'. `at`: seconds of the camera's way round the car; `z`: the car stands there; `crash`: which shot, and how many ms after it; `cam`: angle, height, distance, x, y, z, width in the car's axes instead; `js`: done before the picture (the settings, the size); `size`: of the window.
// BASE=http://127.0.0.1:5173 TIER=high SIZE=1600x900 COLS=2 UI=1 (the page's own elements too) node temp/tools/focus.mjs <name>: temp/tools/out/focus/<name>.jpg, and the numbers of READ='js' for each; CROP=x,y,width,height: that part of each; ONE=1: each picture in a file of its own, in full size
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:5173', out = 'temp/tools/out/focus', name = process.argv[2] ?? 'now', tier = process.env.TIER ?? 'high', [w, h] = (process.env.SIZE ?? '1600x900').split('x').map(Number); mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, errors = new Set();
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
try {
  const p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage(); p.setDefaultTimeout(60000); p.on('pageerror', (e) => errors.add(e.message.slice(0, 300))); p.on('console', (e) => { if ((e.type() === 'error' && !/502|Failed to load resource/.test(e.text())) || /THREE/.test(e.text())) errors.add(e.text().slice(0, 1500)); });
  await p.goto(`${base}/?tier=${tier}&sky=clear-day&seed=${process.env.SEED ?? 1}${process.env.QUERY ?? ''}`); await p.waitForFunction(() => window.__game?.mode === 'menu' && !__game.benchmark);
  if (process.env.UI !== '1') await p.addStyleTag({ content: '#hud, .settings-gear, #ui, .hud-panel, #run, #overlay { display: none !important }' });
  await p.evaluate(() => {
    const g = __game, r = g.rig, up = r.update.bind(r);
    r.update = (...a) => { if (window.__at != null) r.showTime = window.__at; const k = up(...a), s = window.__cam; if (s) { const c = r.camera, V = c.position.constructor, on = (x, y, z) => new V(x, y - 0.57, z).applyQuaternion(g.carView.bodyRot).add(g.carView.bodyPos), w = s[0] * Math.PI / 180; c.position.copy(on(s[3] + Math.sin(w) * s[2], s[1], s[5] + Math.cos(w) * s[2])); c.up.set(0, 1, 0); c.lookAt(on(s[3], s[4], s[5])); c.fov = s[6]; c.updateProjectionMatrix(); c.updateMatrixWorld(); } return k; };
    window.__put = (z, v = 0) => { const r = g.sim.road, turn = Math.atan(r.lateralSlope(z)) / 2, q = r.pointAt(z, -7.05); g.sim.restoreCar({ px: q.x, py: r.elevation(z) + 0.58, pz: q.z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: v * Math.sin(2 * turn), vy: 0, vz: v * Math.cos(2 * turn), wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset(); };
    const real = window.requestAnimationFrame.bind(window);
    window.__hold = () => new Promise((done) => { window.requestAnimationFrame = (cb) => { window.__cb = cb; window.requestAnimationFrame = () => 0; done(); return 0; }; }); window.__go = () => { window.requestAnimationFrame = real; real(window.__cb); };
    window.__draw = () => { const r = g.renderer; g.drawReflection(); g.drawAir(); g.picture.beginWorld(); r.render(g.ctx.scene, g.rig.camera); g.air.end(); g.picture.endWorld(g.rig.camera); g.picture.finish(false); return r.domElement.toDataURL('image/png'); };
  });
  const shots = [];
  for (const [what, sky, o = {}] of JSON.parse(process.env.SCENES)) {
    const [weather, time] = sky.split('-');
    if (o.size) await p.setViewportSize({ width: o.size[0], height: o.size[1] });
    if (o.js) { await p.evaluate((js) => eval(`(async()=>{${js}})()`), o.js); await p.waitForTimeout(500); }
    await p.evaluate(({ o, weather, time }) => { const g = __game; __store.update({ driving: { car: o.car ?? 'brz', look: o.look ?? 'driver' } }); g.debugSky = { weather, time }; window.__at = o.at ?? null; window.__cam = o.cam ?? null; if (o.crash) { if (g.mode !== 'solo') __app.solo(); } else if (g.mode !== 'menu') g.showMenu(); }, { o, weather, time });
    await p.waitForFunction((car) => __game.carView.carId === car && !/Getting the road ready/.test(document.body.innerText) && __game.toMake.length === 0 && __game.carView.level === { high: 0, mid: 1, low: 2 }[__game.tier.name], o.car ?? 'brz').catch(() => errors.add(`${what}: the car did not come`));
    if (o.crash) {
      await p.evaluate(({ z, shot, weather, time }) => { const g = __game; g.restartRun(); g.sim.sky = { weather, time }; const b = g.rig.crash.begin; g.rig.crash.begin = function (c, _s, v, i) { return b.call(this, c, shot, v, i); }; __put(z, 32); }, { z: o.z ?? 900, shot: o.crash[0], weather, time }); await p.waitForTimeout(1500);
      await p.evaluate(({ z }) => { __put(z, 32); }, { z: o.z ?? 900 }); await p.waitForTimeout(300); await p.evaluate(() => __game.debugCrash()); await p.waitForTimeout(o.crash[1]);
    } else { await p.evaluate(({ o, weather, time }) => { const g = __game; g.sim.sky = { weather, time }; if (o.z) { __put(o.z); g.parkIdleCar?.call; } }, { o, weather, time }); await p.waitForTimeout(o.wait ?? 2600); }
    const { list, read } = await p.evaluate(async ([what, offs, read]) => { await __hold(); const list = [[what, __draw()]], n = read ? await eval(`(async()=>{${read}})()`) : null; for (const [how, off] of offs) { const back = await eval(`(async()=>{${off}})()`); list.push([`${what}, ${how}`, __draw()]); back?.(); } __go(); return { list, read: n }; }, [what, process.env.OFFS ? JSON.parse(process.env.OFFS) : process.env.OFF ? [['without', process.env.OFF]] : [], process.env.READ ?? '']);
    if (read !== null) console.log(what, JSON.stringify(read));
    if (process.env.UI === '1') { const f = await p.screenshot({ type: 'png' }); list.push([`${what}, the page`, `data:image/png;base64,${f.toString('base64')}`]); }
    shots.push(...list);
  }
  if (process.env.ONE) for (const [k, u] of shots) { const f = `${out}/${name}-${k.replace(/[^a-z0-9]+/gi, '-')}.png`; writeFileSync(f, Buffer.from(u.split(',')[1], 'base64')); console.log(f); }
  const [cx, cy, cw, ch] = (process.env.CROP ?? `0,0,${w},${h}`).split(',').map(Number), cut = (u) => process.env.CROP ? `<div style="overflow:hidden;position:relative;aspect-ratio:${cw}/${ch}"><img style="position:absolute;width:${w / cw * 100}%;left:${-cx / cw * 100}%;top:${-cy / ch * 100}%" src="${u}"></div>` : `<img style="width:100%;display:block" src="${u}">`;
  const s = await p.context().newPage(); await s.setViewportSize({ width: 1920, height: 200 });
  await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:14px sans-serif;display:grid;grid-template-columns:repeat(${process.env.COLS ?? 2},1fr);gap:4px">${shots.map(([k, u]) => `<div>${cut(u)}${k}</div>`).join('')}`);
  await s.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 92, fullPage: true }); console.log(`${out}/${name}.jpg`);
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 900)); } finally { console.log(errors.size ? [...errors].join('\n') : 'no errors'); await b.close(); }
