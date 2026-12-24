// Number plates close up, on a car standing in the game's own light. PORT=5173 node temp/tools/plates.mjs out-name jobs.json ; a sheet and single pictures.
// jobs: [{ car, tier, sky, name, police, dent, ghost, size: [w, h], shots: [{ cam: [degrees around, height, distance], aim: [x, y, z], fov, far (m: drawn as a friend's car that far off), label }] }] ; heights above the road.
import { pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'plates', jobs = JSON.parse(readFileSync(process.argv[3], 'utf8')), out = 'temp/tools/out/plates', base = `http://127.0.0.1:${process.env.PORT ?? 5173}`;
mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = new Set(), shots = [];
try {
  for (const [n, j] of jobs.entries()) {
    const [width, height] = j.size ?? [960, 540], ctx = await b.newContext({ viewport: { width, height } }), p = await ctx.newPage();
    p.on('pageerror', (e) => errors.add(e.message.slice(0, 400))); p.on('console', (e) => { if (e.type() === 'error' || (e.type() === 'warning' && /THREE|GL|shader/i.test(e.text()))) errors.add(e.text().slice(0, 1500)); });
    await p.addInitScript((nick) => { if (nick) localStorage.setItem('kindrive.nickname', nick); }, j.name ?? '');
    const open = async () => { await p.goto(`${base}/?solo&seed=${j.seed ?? 1}&tier=${j.tier ?? 'high'}&sky=${j.sky ?? 'clear-day'}`, { timeout: 90000 }); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 90000 }); };
    await open(); await p.evaluate((car) => __store.update({ driving: { car } }), j.car); await open();
    await p.waitForFunction((car) => __game.plates && __game.carView.carId === car && (__game.heroLevel === 2 || __game.carView.level === __game.heroLevel) && !/Getting the road ready/.test(document.body.innerText), j.car, { timeout: 60000 });
    if (j.police) { await p.evaluate(() => { for (const k of ['policeMask', 'policeLights']) Object.defineProperty(__game, k, { get: () => 255, set() {} }); __game.preparePolice(); }); await p.waitForTimeout(900); }
    await p.addStyleTag({ content: '#hud, .settings-gear, #ui, #run, #overlay { display: none !important }' });
    await p.evaluate(() => { const g = __game, c = g.rig.camera, V = c.position.constructor, up = g.rig.update.bind(g.rig); g.rig.update = (...a) => { const r = up(...a), s = window.__shot; if (s) { const [deg, h, d] = s.cam, a2 = deg * Math.PI / 180, on = (x, y, z) => new V(x, y - 0.57, z).applyQuaternion(g.rot).add(g.pos), at = on(...s.aim); c.position.copy(on(s.aim[0] + Math.sin(a2) * d, h, s.aim[2] + Math.cos(a2) * d)); c.lookAt(at); c.fov = s.fov ?? 38; c.updateProjectionMatrix(); c.updateMatrixWorld(); } return r; }; });
    if (j.dent !== undefined) await p.evaluate((d) => { const v = __game.carView; v.setDent(d); __game.windshieldAge = 9; }, j.dent);
    if (j.ghost) await p.evaluate(() => { const v = __game.carView, set = v.setFaded.bind(v); v.setFaded = () => set(true); });
    for (const s of j.shots) {
      await p.evaluate((s) => { window.__shot = s; if (s.far !== undefined) __game.carView.setDistance(s.far); }, s); await p.waitForTimeout(j.wait ?? 450);
      if (j.level !== undefined) { await p.evaluate((l) => { __game.carView.setDetail(l); }, j.level); await p.waitForTimeout(150); }
      const f = `${out}/${name}-${n}-${shots.length}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 92 }); shots.push([`${j.car} ${j.tier ?? 'high'} ${j.sky ?? 'clear-day'} ${s.label ?? s.cam.join(' ')}`, f]);
    }
    await ctx.close();
  }
  const cols = Number(process.env.COLS ?? 3), s = await (await b.newContext({ viewport: { width: 1920, height: 200 } })).newPage();
  await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(${cols},${Math.round(1900 / cols) - 4}px);gap:4px">${shots.map(([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}"><figcaption>${t}</figcaption></figure>`).join('')}</body>`);
  await s.screenshot({ path: `${out}/sheet-${name}.jpg`, type: 'jpeg', quality: 90, fullPage: true }); console.log(`${out}/sheet-${name}.jpg`);
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 600)); } finally { console.log(errors.size ? [...errors].join('\n').slice(0, 4000) : 'no errors'); await b.close(); }
