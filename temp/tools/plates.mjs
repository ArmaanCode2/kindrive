// Number plates close up, on a car standing in the game's own light. PORT=5173 node temp/tools/plates.mjs out-name jobs.json ; a sheet and single pictures.
// jobs: [{ car, tier, sky, name, police, dent, ghost, size: [w, h], shots: [{ cam: [degrees around, height, distance], aim: [x, y, z], fov, far (m: drawn as a friend's car that far off), label }] }] ; heights above the road.
import { pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'plates', jobs = JSON.parse(readFileSync(process.argv[3], 'utf8')), out = 'temp/tools/out/plates', base = `http://127.0.0.1:${process.env.PORT ?? 5173}`;
mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = new Set(), shots = [], from = Date.now();
let p = null, same = '';
try {
  for (const [n, j] of jobs.entries()) {
    const [width, height] = j.size ?? [960, 540], tier = j.tier ?? 'high', sky = j.sky ?? 'clear-day', kind = [width, height, tier, sky, j.seed, j.police, j.ghost].join();
    if (kind !== same) { // (a page of its own only for what cannot be changed on it)
      same = kind; await p?.context().close();
      p = await (await b.newContext({ viewport: { width, height } })).newPage(); p.setDefaultTimeout(90000);
      p.on('pageerror', (e) => errors.add(e.message.slice(0, 400))); p.on('console', (e) => { if (e.type() === 'error' || (e.type() === 'warning' && /THREE|GL|shader/i.test(e.text()))) errors.add(e.text().slice(0, 1500)); });
      await p.goto(`${base}/?solo&seed=${j.seed ?? 1}&tier=${tier}&sky=${sky}`); await p.waitForFunction(() => window.__game?.mode === 'solo' && __game.plates && !/Getting the road ready/.test(document.body.innerText));
      await p.addStyleTag({ content: '#hud, .settings-gear, #ui, #run, #overlay { display: none !important }' });
      await p.evaluate(() => { const g = __game, c = g.rig.camera, V = c.position.constructor, up = g.rig.update.bind(g.rig); g.rig.update = (...a) => { const r = up(...a), s = window.__shot; if (s) { const [deg, h, d] = s.cam, a2 = deg * Math.PI / 180, on = (x, y, z) => new V(x, y - 0.57, z).applyQuaternion(g.rot).add(g.pos), at = on(...s.aim); c.position.copy(on(s.aim[0] + Math.sin(a2) * d, h, s.aim[2] + Math.cos(a2) * d)); c.lookAt(at); c.fov = s.fov ?? 38; c.updateProjectionMatrix(); c.updateMatrixWorld(); } return r; }; });
      if (j.police) await p.evaluate(() => { for (const k of ['policeMask', 'policeLights']) Object.defineProperty(__game, k, { get: () => 255, set() {} }); });
      if (j.ghost) await p.evaluate(() => { const v = __game.carView, set = v.setFaded.bind(v); v.setFaded = () => set(true); });
    }
    await p.evaluate(([car, nick]) => { localStorage.setItem('kindrive.nickname', nick); __store.update({ driving: { car } }); __app.solo(); }, [j.car, j.name ?? '']);
    await p.waitForFunction((car) => __game.carView.carId === car && (__game.heroLevel === 2 || __game.carView.level === __game.heroLevel), j.car);
    if (j.police) { await p.evaluate(() => __game.preparePolice()); await p.waitForTimeout(500); }
    if (j.dent !== undefined) await p.evaluate((d) => { __game.carView.setDent(d); __game.windshieldAge = 9; }, j.dent);
    for (const s of j.shots) {
      await p.evaluate((s) => { window.__shot = s; __game.carView.setDistance(s.far ?? 0); }, s); await p.waitForTimeout(j.wait ?? 300);
      const f = `${out}/${name}-${shots.length}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 92 }); shots.push([`${shots.length}: ${j.car} ${tier} ${sky} ${j.dent !== undefined ? `dent ${j.dent} ` : ''}${s.label ?? s.cam.join(' ')}`, f]);
    }
    if (j.dent !== undefined) await p.evaluate(() => __game.carView.setDent(0));
  }
  console.log(`${shots.length} pictures, ${((Date.now() - from) / 1000).toFixed(0)} s`);
  const cols = Number(process.env.COLS ?? 3), s = await (await b.newContext({ viewport: { width: 1920, height: 200 } })).newPage();
  await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(${cols},${Math.round(1900 / cols) - 4}px);gap:4px">${shots.map(([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}"><figcaption>${t}</figcaption></figure>`).join('')}</body>`);
  await s.screenshot({ path: `${out}/sheet-${name}.jpg`, type: 'jpeg', quality: 90, fullPage: true }); console.log(`${out}/sheet-${name}.jpg`);
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 600)); console.log(await p?.evaluate(() => JSON.stringify([window.__game?.mode, !!window.__game?.plates, window.__game?.carView.carId, window.__game?.carView.level, window.__game?.heroLevel, document.body.innerText.slice(0, 120)])).catch(() => 'no page')); } finally { console.log(errors.size ? [...errors].join('\n').slice(0, 4000) : 'no errors'); await b.close(); }
