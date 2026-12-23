// The cameras in motion, as a strip of pictures: the start of a solo drive, or the camera beside the road. node temp/tools/film.mjs start|show|trackside [name]; VIEW=chase|cockpit|wide SKY= SEED= CAR= EVERY=90 N=16
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, what = process.argv[2] ?? 'start', name = process.argv[3] ?? what, out = 'temp/tools/out/p8', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11'] });
try {
  const p = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage(); p.on('pageerror', (e) => console.log(e.message)); p.on('console', (e) => { if (e.type() === 'error' && !/502/.test(e.text())) console.log(e.text().slice(0, 600)); });
  await p.goto(`${process.env.BASE ?? 'http://127.0.0.1:5173'}/?tier=${process.env.TIER ?? 'mid'}&sky=${process.env.SKY ?? 'clear-evening'}${process.env.SEED ? `&seed=${process.env.SEED}` : ''}`); await p.waitForFunction(() => window.__game?.mode === 'menu', null, { timeout: 40000 }); await p.waitForTimeout(1500);
  if (process.env.CAR || process.env.VIEW) await p.evaluate(([car, view]) => __store.update({ ...(car ? { driving: { car } } : {}), ...(view ? { camera: { defaultView: view } } : {}) }), [process.env.CAR, process.env.VIEW]);
  const n = Number(process.env.N ?? 16), every = Number(process.env.EVERY ?? 90);
  // Every picture is taken inside the page at its exact time: the canvas is copied right after a frame.
  const film = (n, every, before) => p.evaluate(async ([n, every, before]) => {
    const g = __game, shots = [], small = document.createElement('canvas'); small.width = 480; small.height = 270; const c = small.getContext('2d'), frame = g.frame.bind(g); let t0 = 0;
    const done = new Promise((ok) => { g.frame = (t) => { frame(t); if (!t0) t0 = t; if (shots.length < n && t - t0 >= shots.length * every) { c.drawImage(g.renderer.domElement, 0, 0, 480, 270); shots.push([Math.round(t - t0), small.toDataURL('image/jpeg', 0.85)]); if (shots.length === n) { g.frame = frame; ok(0); } } }; });
    if (before) (0, eval)(before); await done; return shots;
  }, [n, every, before]);
  let shots;
  if (what === 'start') shots = await film(n, every, "[...document.querySelectorAll('button')].find((x) => /Solo drive/.test(x.textContent)).click()");
  else if (what === 'show') { shots = await film(n, Number(process.env.EVERY ?? 1200)); }
  else {
    await p.evaluate(() => [...document.querySelectorAll('button')].find((x) => /Solo drive/.test(x.textContent)).click()); await p.waitForTimeout(1500); await p.keyboard.down('w'); await p.waitForTimeout(Number(process.env.T ?? 7000));
    if (process.env.EVAL) await p.evaluate(process.env.EVAL); shots = await film(n, Number(process.env.EVERY ?? 400), what === 'drive' ? process.env.BEFORE : "__game.rig.setMode('trackside')");
  }
  const sheet = await p.context().newPage(); await sheet.setViewportSize({ width: 1940, height: 200 });
  await sheet.setContent(`<body style="margin:2px;background:#111;color:#eee;font:12px sans-serif;display:grid;grid-template-columns:repeat(4,480px);gap:3px">${shots.map(([t, d]) => `<div><img src="${d}" style="display:block"><span>${t} ms</span></div>`).join('')}</body>`); await sheet.screenshot({ path: `${out}/film-${name}.jpg`, type: 'jpeg', quality: 86, fullPage: true }); console.log(`${out}/film-${name}.jpg`, shots.length);
} catch (e) { console.log('ERROR', String(e).slice(0, 600)); } finally { await b.close(); }
