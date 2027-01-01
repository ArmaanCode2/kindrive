// How the blur of the menu comes and goes: pictures in a row, with the numbers of the focus in each. node temp/tools/focusmove.mjs <name> ; BASE= TIER= SKY= CAR= VIEW=chase|cockpit
// WHAT=drive (from the menu into the drive; HURRY=1: with the pedal down; EVERY=3: each third picture), crash (from the chase camera or the seat; KEEP=first,step: which of its pictures; SHOT=number of the camera's), still (the menu, pictures 1/30 s apart, and how restless they are; AT=metres: there)
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:5173', out = 'temp/tools/out/focus', name = process.argv[2] ?? 'move', what = process.env.WHAT ?? 'drive', [weather, time] = (process.env.SKY ?? 'clear-day').split('-'); mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, errors = new Set();
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
try {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); p.setDefaultTimeout(60000); p.on('pageerror', (e) => errors.add(e.message.slice(0, 300))); p.on('console', (e) => { if ((e.type() === 'error' && !/502|Failed to load resource/.test(e.text())) || /THREE/.test(e.text())) errors.add(e.text().slice(0, 900)); });
  await p.goto(`${base}/?tier=${process.env.TIER ?? 'high'}&sky=${weather}-${time}&seed=${process.env.SEED ?? 1}`); await p.waitForFunction(() => window.__game?.mode === 'menu' && !__game.benchmark && __game.picture.field);
  await p.evaluate(({ car, view }) => { __store.update({ driving: { car } }); __game.defaultView = view; __game.rig.setMode(view); }, { car: process.env.CAR ?? 'brz', view: process.env.VIEW ?? 'chase' });
  await p.waitForFunction((car) => __game.carView.carId === car && __game.toMake.length === 0, process.env.CAR ?? 'brz'); await p.waitForTimeout(2500);
  await p.waitForFunction(() => __game.picture.focus.z > 0.0124); // (a busy computer needs its time)
  // The clock goes in even steps, however long a picture takes to save: so what is seen is what a player sees at that rate.
  await p.evaluate(() => { const g = __game, real = window.requestAnimationFrame.bind(window), frame = g.frame.bind(g); g.pacer.shouldRender = () => true; g.governor.sample = () => false;
    window.__steps = async (n, ms, keep) => { const list = []; await new Promise((done) => { window.requestAnimationFrame = (cb) => { window.__cb = cb; done(); return 0; }; }); let t = window.__clock ?? performance.now(); const now = performance.now.bind(performance); performance.now = () => t;
      for (let i = 0; i < n; i++) { t += ms; const cb = window.__cb; window.requestAnimationFrame = (f) => { window.__cb = f; return 0; }; cb(t); if (keep(i)) { const f = g.picture.focus; list.push([i, [f.x, f.y, f.z], g.rig.showing, g.rig.arriving, g.renderer.domElement.toDataURL('image/jpeg', 0.92)]); } }
      window.__clock = t; performance.now = now; window.requestAnimationFrame = real; real(window.__cb); return list; }; });
  const place = (z, v, view) => p.evaluate(([z, v, view]) => { const g = __game, r = g.sim.road, turn = Math.atan(r.lateralSlope(z)) / 2, q = r.pointAt(z, -7.05); if (view) g.rig.setMode(view); g.sim.restoreCar({ px: q.x, py: r.elevation(z) + 0.58, pz: q.z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: v * Math.sin(2 * turn), vy: 0, vz: v * Math.cos(2 * turn), wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset(); }, [z, v, view]);
  let list = [];
  if (what === 'drive') { list = await p.evaluate(async ([hurry, every]) => { window.__before = __game.picture.focus.z; __app.solo(); if (hurry) __game.simInput.throttle = 1; return __steps(11 * every + 1, 1000 / 60, (i) => i % every === 0); }, [process.env.HURRY, Number(process.env.EVERY ?? 10)]); }
  else if (what === 'crash') {
    await p.evaluate(() => __app.solo()); await p.waitForTimeout(2500);
    await place(Number(process.env.AT ?? 900), 32, process.env.VIEW ?? 'chase'); await p.waitForTimeout(500);
    const [first, step] = (process.env.KEEP ?? '0,12').split(',').map(Number); list = await p.evaluate(async ([first, step, shot]) => { const c = __game.rig.crash, b = c.begin; if (shot !== null) c.begin = function (x, _s, v, i) { return b.call(this, x, shot, v, i); }; __game.debugCrash(); return __steps(first + 11 * step + 1, 1000 / 60, (i) => i >= first && (i - first) % step === 0); }, [first, step, process.env.SHOT ? Number(process.env.SHOT) : null]);
  } else {
    // (How restless it is: what a pixel does that is not a steady change, in 1/255, all sharp and as it is; the blur may not be more so than the sharp picture.)
    if (process.env.AT) { await place(Number(process.env.AT), 0); await p.waitForTimeout(2500); }
    const keep = (sharp) => p.evaluate(async (sharp) => { const f = __game.picture, r = f.field.render; if (sharp) f.field.render = () => {}; const l = await __steps(24, 1000 / 30, (i) => i > 11); f.field.render = r; return l; }, sharp);
    const restless = (l) => p.evaluate(async (urls) => { const px = []; for (const u of urls) { const i = new Image(); i.src = u; await i.decode(); const c = new OffscreenCanvas(i.width, i.height), x = c.getContext('2d'); x.drawImage(i, 0, 0); px.push(x.getImageData(0, 0, i.width, i.height).data); }
      let sum = 0, n = 0, most = 0; for (let k = 1; k + 1 < px.length; k++) for (let j = 0; j < px[k].length; j += 4) { const d = Math.abs(px[k - 1][j + 1] - 2 * px[k][j + 1] + px[k + 1][j + 1]); sum += d; n++; if (d > 24) most++; } return [sum / n, most / n * 100]; }, l.map((x) => x[4]));
    const sharp = await keep(true); list = await keep(false);
    for (const [k, l] of [['sharp', sharp], ['blurred', list]]) { const [a, b] = await restless(l); console.log(k.padEnd(8), `restless ${a.toFixed(3)} of 255, ${b.toFixed(3)} % of the pixels jump`); }
  }
  for (const [i, f, showing, arriving] of list) console.log(String(i).padStart(3), f.map((x) => x.toFixed(4)).join(' '), showing ? 'on show' : arriving ? 'on the way' : '');
  // CROP=x,y,width,height: that part of each picture alone, as large as it fits.
  const [cx, cy, cw, ch] = (process.env.CROP ?? '0,0,1280,720').split(',').map(Number), cut = (u) => `<div style="overflow:hidden;position:relative;aspect-ratio:${cw}/${ch}"><img style="position:absolute;width:${1280 / cw * 100}%;left:${-cx / cw * 100}%;top:${-cy / ch * 100}%" src="${u}"></div>`;
  const s = await p.context().newPage(); await s.setViewportSize({ width: 1920, height: 200 });
  await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(${process.env.COLS ?? 3},1fr);gap:4px">${list.map(([i, f, , , u]) => `<div>${cut(u)}${i}: ${f[2].toFixed(4)}</div>`).join('')}`);
  await s.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 90, fullPage: true }); console.log(`${out}/${name}.jpg`);
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 900)); } finally { console.log(errors.size ? [...errors].join('\n') : 'no errors'); await b.close(); }
