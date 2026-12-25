// All pictures of one car for its review, in one browser with some pages side by side: node temp/tools/cars/album.mjs <id> [parts] ; BASE, AT_ONCE=4, SEED=7
//   parts: game,police,wreck,people,seat,show (all of them if none is named). To temp/tools/out/later/four-cars/<id>/<part>.jpg, the single pictures beside them in single/.
import { pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, [id, want = 'game,police,wreck,people,seat,show'] = process.argv.slice(2), base = process.env.BASE ?? 'http://127.0.0.1:5173', seed = process.env.SEED ?? 7, out = `temp/tools/out/later/four-cars/${id}`; mkdirSync(`${out}/single`, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, t0 = Date.now();
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = new Set(), sheets = {}; let single = 0;
const HIDE = '#hud, .settings-gear, #ui, .hud-panel, #run, #overlay { display: none !important }';
/** A page that drives this car alone; `drive`: metres along the road it is put to. */
async function page(tier, sky, size = [1200, 720]) {
  const p = await (await b.newContext({ viewport: { width: size[0], height: size[1] } })).newPage(); p.setDefaultTimeout(90000); p.on('pageerror', (e) => errors.add(String(e.stack).slice(0, 500))); p.on('console', (e) => { if (e.type() === 'error' && !/50[24]|Failed to load/.test(e.text())) errors.add(e.text().slice(0, 700)); });
  await p.goto(`${base}/?tier=${tier}&sky=${sky}&seed=${seed}`); await p.waitForFunction(() => window.__game?.mode === 'menu');
  await p.evaluate((car) => __store.update({ driving: { car } }), id); return p;
}
async function solo(tier, sky, size) {
  const p = await page(tier, sky, size); await p.evaluate(() => __app.solo()); await p.waitForFunction((car) => __game.mode === 'solo' && __game.carView.carId === car && !/Getting the road ready/.test(document.body.innerText), id);
  await p.addStyleTag({ content: HIDE }); await p.waitForFunction((level) => __game.toMake.length === 0 && (level === 2 || __game.carView.level === level), { high: 0, mid: 1, low: 2 }[tier]).catch(() => errors.add(`${tier}: the detail did not come`));
  // The camera held at a place beside the car: degrees round, height over the road, distance, what it looks at (car space, from the road), angle of view.
  await p.evaluate(() => { const r = __game.rig, up = r.update.bind(r); r.update = (...a) => { const k = up(...a), s = window.__cam; if (s) { const g = __game, c = r.camera, V = c.position.constructor, on = (x, y, z) => new V(x, y - 0.57, z).applyQuaternion(g.carView.bodyRot).add(g.carView.bodyPos), w = s[0] * Math.PI / 180, [ax, ay, az] = [s[3] ?? 0, s[4] ?? 0.6, s[5] ?? 0]; c.position.copy(on(ax + Math.sin(w) * s[2], s[1], az + Math.cos(w) * s[2])); c.up.set(0, 1, 0); c.lookAt(on(ax, ay, az)); c.fov = s[6] ?? 34; c.near = 0.05; c.updateProjectionMatrix(); c.updateMatrixWorld(); } return k; }; });
  return p;
}
const shot = async (part, order, p, label, wait = 350) => { await p.waitForTimeout(wait); const f = `${out}/single/${part}-${order}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 90 }); (sheets[part] ??= []).push([order, label, f]); single++; };
const views = async (part, from, p, list, label) => { for (const [i, v] of list.entries()) { await p.evaluate((v) => { window.__cam = v; }, v.slice(0, 7)); await shot(part, from + i, p, `${label}, ${v[7]}`); } };
const police = (p) => p.evaluate(() => { for (const k of ['policeMask', 'policeLights']) Object.defineProperty(__game, k, { get: () => 255, set() {} }); __game.preparePolice(); });
const look = async (part, from, p, list, label) => { await p.evaluate(() => { __game.rig.setMode('cockpit'); }); await p.waitForFunction((level) => __game.cockpit.shown === level && __game.toMake.length === 0, await p.evaluate(() => __game.heroLevel)).catch(() => errors.add(`${label}: the inside did not come`)); await p.waitForTimeout(500); for (const [i, [yaw, pitch, name]] of list.entries()) { await p.evaluate(([y, q]) => { const r = __game.rig; r.look = () => {}; r.lookYaw = y; r.lookPitch = q; }, [yaw, pitch]); await shot(part, from + i, p, `${label}, ${name}`); } };
const F = [28, 1.0, 5, 0, 0.6, 0.2, 36, 'from ahead'], R = [152, 1.25, 5, 0, 0.65, -0.2, 36, 'from behind'], S = [90, 0.95, 5.8, 0, 0.62, 0, 36, 'from the side'];
const jobs = {
  game: [
    async () => { const p = await solo('high', 'clear-day'); await views('game', 0, p, [F, R, S, [0, 0.8, 3.6, 0, 0.6, 1, 36, 'the nose'], [180, 0.9, 3.6, 0, 0.7, -1, 36, 'the rear']], 'High, day'); await p.keyboard.down('KeyW'); await p.waitForTimeout(3500); await p.keyboard.up('KeyW'); await p.keyboard.down('KeyS'); await views('game', 5, p, [[165, 1.2, 4.6, 0, 0.65, -0.4, 36, 'braking']], 'High, day'); await p.context().close(); },
    async () => { const p = await solo('high', 'clear-evening'); await views('game', 6, p, [[40, 0.8, 5, 0, 0.6, 0.2, 36, 'from ahead'], [205, 1.0, 5, 0, 0.65, -0.2, 36, 'from behind']], 'High, sunset'); await p.context().close(); },
    async () => { const p = await solo('high', 'rain-night'); await views('game', 8, p, [F, R, [325, 0.7, 3.2, 0.2, 0.6, 1.2, 34, 'a lamp close'], [200, 0.9, 2.6, -0.3, 0.75, -1.4, 34, 'a tail lamp close']], 'High, rain at night'); await p.context().close(); },
    async () => { const p = await solo('low', 'clear-day'); await views('game', 12, p, [F, R, S], 'Low, day'); await p.context().close(); },
  ],
  police: [
    async () => { const p = await solo('high', 'clear-day'); await police(p); await p.waitForFunction(() => __game.police.ready); await p.waitForTimeout(1600); await views('police', 0, p, [F, R, S, [180, 1.9, 4.4, 0, 0.8, -0.6, 36, 'behind and above'], [0, 0.9, 3.8, 0, 0.6, 1, 36, 'the nose']], 'High'); await p.context().close(); },
    async () => { const p = await solo('low', 'clear-night'); await police(p); await p.waitForFunction(() => __game.police.ready); await p.waitForTimeout(1600); await views('police', 5, p, [[150, 1.5, 5.4, 0, 0.7, 0, 36, 'from behind']], 'Low, night'); await p.context().close(); },
  ],
  wreck: [async () => {
    const p = await solo('high', 'clear-day'); await p.keyboard.down('KeyW'); await p.waitForFunction(() => __game.sim.runTime > 5.5); await p.evaluate(() => { __game.rig.setMode('chase'); __game.sim.car.body.setLinvel({ x: 26, y: 0.6, z: 32 }, true); }); await p.waitForFunction(() => __game.sim.snapshot.crash, null, { timeout: 12000 }).catch(() => errors.add('no crash')); await p.keyboard.up('KeyW');
    await shot('wreck', 0, p, 'just now', 450); await p.waitForTimeout(2600); await views('wreck', 1, p, [[30, 1.9, 5.2, 0, 0.6, 0.3, 38, 'from ahead'], [210, 1.9, 5, 0, 0.6, -0.3, 38, 'from behind']], 'the wreck'); await p.context().close();
  }],
  people: [async () => {
    const p = await solo('high', 'clear-day'); await p.evaluate(() => { const g = __game, people = g.addPeople.bind(g), L = ['jett', 'neon', 'iso', 'sage']; g.addPeople = (...a) => { people(...a); if (window.__full && !a[4]) for (const s of [1, 2, 3]) g.cabins.addOccupant(s, s, 0, 0, 0x2f9e58, g.ownLook, g.heroLevel); }; void L; window.__full = true; });
    await views('people', 0, p, [[35, 1.35, 3.4, 0, 1, 0, 30, 'through the windscreen'], [90, 1.15, 3.6, 0, 1, -0.4, 34, 'from the side'], [170, 1.6, 3.6, 0, 1, -0.6, 32, 'from behind'], [215, 2.6, 4, 0, 0.9, -0.4, 32, 'from above']], 'four people'); await p.context().close();
  }],
  seat: [
    async () => { const p = await solo('high', 'clear-day', [1280, 720]); await look('seat', 0, p, [[0, 0, 'ahead'], [0, -0.42, 'down'], [0.75, -0.18, 'left'], [-0.75, -0.15, 'right'], [-2.2, -0.12, 'back']], 'High, day'); await p.context().close(); },
    async () => { const p = await solo('high', 'clear-night', [1280, 720]); await look('seat', 5, p, [[0, 0, 'ahead'], [0, -0.42, 'down'], [-0.75, -0.15, 'right']], 'High, night'); await p.context().close(); },
    async () => { const p = await solo('high', 'rain-night', [1280, 720]); await look('seat', 8, p, [[0, 0, 'ahead']], 'High, rain at night'); await p.context().close(); },
    async () => { const p = await solo('mid', 'clear-day', [1280, 720]); await look('seat', 9, p, [[0, -0.2, 'ahead']], 'Medium, day'); await p.context().close(); },
    async () => { const p = await solo('low', 'clear-day', [1280, 720]); await look('seat', 10, p, [[0, -0.2, 'ahead'], [-0.75, -0.15, 'right']], 'Low, day'); await p.context().close(); },
  ],
  show: [async () => { const p = await page('high', 'clear-evening', [1600, 900]); await p.waitForFunction((car) => __game.carView.carId === car, id); await p.waitForFunction(() => __game.toMake.length === 0); await shot('show', 0, p, 'the menu, evening', 2500); await p.context().close(); }],
};
try {
  const queue = want.split(',').flatMap((k) => jobs[k]); await Promise.all(Array.from({ length: Number(process.env.AT_ONCE ?? 4) }, async () => { for (let j = queue.shift(); j; j = queue.shift()) await j().catch((e) => errors.add(String(e).slice(0, 400))); }));
  const s = await (await b.newContext({ viewport: { width: 1920, height: 200 } })).newPage();
  for (const [part, l] of Object.entries(sheets)) { const cols = part === 'show' ? 1 : 3; l.sort((x, y) => x[0] - y[0]); await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:14px sans-serif;display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px">${l.map(([, t, f]) => `<div><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}">${t}</div>`).join('')}`); await s.screenshot({ path: `${out}/${part}.jpg`, type: 'jpeg', quality: 88, fullPage: true }); console.log(`${out}/${part}.jpg`, l.length); }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 600)); } finally { console.log(`${single} pictures, ${((Date.now() - t0) / 1000).toFixed(0)} s;`, errors.size ? [...errors].join('\n').slice(0, 2500) : 'no errors'); await b.close(); }
