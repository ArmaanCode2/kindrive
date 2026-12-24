// Rain on the cars, close up: node temp/tools/drops.mjs name ; PORT TIERS SKIES CARS SIZE, CAMS=degrees,height,distance[,aim x,y,z[,fov]];... (car's own space; "chase": the game's own camera),
// SPEED= m/s to drive at, SECONDS= before the pictures, DO=<js>, MENU=1: the menu instead. Without a window. Pictures go to temp/tools/out/drops.
import { pathToFileURL } from 'node:url'; import { mkdirSync } from 'node:fs';
const env = process.env, local = env.LOCALAPPDATA, name = process.argv[2] ?? 'd', port = env.PORT ?? '5323', out = 'temp/tools/out/drops', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m; mkdirSync(out, { recursive: true });
const list = (k, d, by = ',') => (env[k] ?? d).split(by), [W, H] = (env.SIZE ?? '1280x720').split('x').map(Number);
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
try {
  const p = await (await b.newContext({ viewport: { width: W, height: H } })).newPage(); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 600))); p.on('console', (e) => { if (e.type() === 'error' || (e.type() === 'warning' && /THREE|GL/.test(e.text()))) console.log(e.text().slice(0, 1800)); });
  await p.addInitScript(() => { window.__dropsCam = null; });
  for (const tier of list('TIERS', 'high')) for (const car of list('CARS', 'm8')) for (const sky of list('SKIES', 'rain-day')) {
    await p.goto(`http://127.0.0.1:${port}/?${env.MENU ? '' : 'solo&'}tier=${tier}&sky=${sky}&seed=${env.SEED ?? 1}`); const mode = env.MENU ? 'menu' : 'solo';
    await p.waitForFunction((m) => window.__game?.mode === m, mode, { timeout: 60000 });
    if (await p.evaluate(() => __store.get().driving.car) !== car) { await p.evaluate((c) => __store.update({ driving: { car: c } }), car); await p.waitForTimeout(300); await p.reload(); await p.waitForFunction((m) => window.__game?.mode === m, mode, { timeout: 60000 }); }
    await p.waitForFunction((car) => __game.carView.carId === car, car, { timeout: 20000 }); await p.waitForFunction(() => !/Getting the road ready/.test(document.body.innerText), null, { timeout: 60000 }); await p.waitForTimeout(1500);
    await p.evaluate(() => { const g = __game, c = g.rig.camera, V = c.position.constructor, up = g.rig.update.bind(g.rig), fov = c.fov; g.rig.update = (...a) => { const r = up(...a), k = window.__dropsCam; if (k) { const [deg, h, d, x = 0, y = 0.6, z = 0, f = 38] = k, t = deg * Math.PI / 180, low = 0.57, at = new V(x, y - low, z).applyQuaternion(g.rot).add(g.pos); c.position.copy(new V(x + Math.sin(t) * d, h - low, z + Math.cos(t) * d).applyQuaternion(g.rot).add(g.pos)); c.lookAt(at); c.fov = f; c.updateProjectionMatrix(); c.updateMatrixWorld(); } return r; }; });
    if (env.SPEED) { await p.keyboard.down('w'); await p.waitForFunction((v) => __game.sim.snapshot.speed >= v, Number(env.SPEED), { timeout: 40000 }).catch(() => console.log('not that fast')); }
    await p.waitForTimeout(Number(env.SECONDS ?? 1) * 1000);
    if (env.DO) { await p.evaluate(env.DO); await p.waitForTimeout(400); }
    if (env.CLEAN) await p.addStyleTag({ content: '#hud, .settings-gear, #ui { display: none !important }' });
    let i = 0;
    for (const cam of list('CAMS', '150,1.3,3.4', ';')) { await p.evaluate((k) => { window.__dropsCam = k; }, cam === 'chase' ? null : cam.split(',').map(Number)); await p.waitForTimeout(Number(env.GAP ?? 350)); const f = `${out}/${name}-${tier}-${sky}-${car}-${i++}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 92 }); console.log(f); }
    if (env.SPEED) await p.keyboard.up('w');
  }
  console.log(await p.evaluate(() => { const c = __game.renderer.getContext(), e = c.getExtension('WEBGL_debug_renderer_info'), w = __game.paintWater; return `${__game.tier.name}; water ${w?.water.toFixed(2)} runs ${w?.runs.toFixed(2)} wind ${w?.wind.toFixed(2)}; ${e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'}`; }));
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 700)); } finally { await b.close(); }
