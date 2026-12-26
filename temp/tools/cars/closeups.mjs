// Close-ups of places on one car, in the game itself, on every level, one sheet per level: for a look after a repair.
// BASE=http://127.0.0.1:5173 node temp/tools/cars/closeups.mjs ferrari '[[degrees,height,distance,x,y,z,angle of view,"name"],...]' [high,mid,low]: temp/tools/out/cars/close-<id>-<tier>.jpg
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, [id, places, tiers = 'high,mid,low'] = process.argv.slice(2), base = process.env.BASE ?? 'http://127.0.0.1:5173', out = 'temp/tools/out/cars'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, errors = new Set();
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
try {
  await Promise.all(tiers.split(',').map(async (tier) => {
    const p = await (await b.newContext({ viewport: { width: 1200, height: 760 } })).newPage(), shots = []; p.setDefaultTimeout(90000); p.on('pageerror', (e) => errors.add(e.message.slice(0, 300)));
    await p.goto(`${base}/?tier=${tier}&sky=clear-day&seed=7`); await p.waitForFunction(() => window.__game?.mode === 'menu'); await p.evaluate((car) => { __store.update({ driving: { car } }); __app.solo(); }, id);
    await p.waitForFunction((car) => __game.mode === 'solo' && __game.carView.carId === car && !/Getting the road ready/.test(document.body.innerText), id); await p.addStyleTag({ content: '#hud, .settings-gear, #ui, .hud-panel, #run, #overlay { display: none !important }' });
    await p.waitForFunction((l) => __game.toMake.length === 0 && (l === 2 || __game.carView.level === l), { high: 0, mid: 1, low: 2 }[tier]);
    await p.evaluate(() => { const r = __game.rig, up = r.update.bind(r); r.update = (...a) => { const k = up(...a), s = window.__cam; if (s) { const g = __game, c = r.camera, V = c.position.constructor, on = (x, y, z) => new V(x, y - 0.57, z).applyQuaternion(g.carView.bodyRot).add(g.carView.bodyPos), w = s[0] * Math.PI / 180; c.position.copy(on(s[3] + Math.sin(w) * s[2], s[1], s[5] + Math.cos(w) * s[2])); c.up.set(0, 1, 0); c.lookAt(on(s[3], s[4], s[5])); c.fov = s[6]; c.near = 0.05; c.updateProjectionMatrix(); c.updateMatrixWorld(); } return k; }; });
    for (const v of JSON.parse(places)) { await p.evaluate((x) => { window.__cam = x; }, v.slice(0, 7)); await p.waitForTimeout(350); shots.push([v[7], (await p.screenshot({ type: 'jpeg', quality: 92 })).toString('base64')]); }
    const s = await p.context().newPage(); await s.setViewportSize({ width: 1920, height: 200 }); await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:14px sans-serif;display:grid;grid-template-columns:repeat(3,1fr);gap:4px">${shots.map(([t, d]) => `<div><img style="width:100%;display:block" src="data:image/jpeg;base64,${d}">${tier}, ${t}</div>`).join('')}`);
    await s.screenshot({ path: `${out}/close-${id}-${tier}.jpg`, type: 'jpeg', quality: 90, fullPage: true }); console.log(`${out}/close-${id}-${tier}.jpg`);
  }));
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 500)); } finally { console.log(errors.size ? [...errors].join('\n') : 'no errors'); await b.close(); }
