// Three players with strange names in a room: their plates in the lobby, on the road and on a wreck. Needs a page and a room server.
// PORT=5173 TIER=high SKY=clear-day node temp/tools/platesroom.mjs name
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const name = process.argv[2] ?? 'room', tier = process.env.TIER ?? 'high', sky = process.env.SKY ?? 'clear-day', out = 'temp/tools/out/plates', base = `http://127.0.0.1:${process.env.PORT ?? 5173}`, local = process.env.LOCALAPPDATA;
mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = new Set(), names = (process.env.NAMES ?? 'Zoë & Müller-Öß|محمد علي ٧!|🚗Ẫ̈ndrè 山田太郎').split('|'), cars = (process.env.CARS ?? 'swift,m8,fortuner').split(',');
const page = async (who, width, height, car) => { const p = await (await b.newContext({ viewport: { width, height } })).newPage(); p.on('pageerror', (e) => errors.add(`${who}: ${e.message.slice(0, 300)}`)); p.on('console', (e) => { if (e.type() === 'error' || (e.type() === 'warning' && /THREE|GL/.test(e.text()))) errors.add(`${who}: ${e.text().slice(0, 300)}`); }); p.setDefaultTimeout(150000); p.setDefaultNavigationTimeout(150000); p.car = car; return p; };
const pick = async (p) => { await p.waitForFunction(() => window.__store && window.__game); await p.evaluate((car) => __store.update({ driving: { car } }), p.car); };
const shot = async (p, n) => { const f = `${out}/${name}-${n}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 90 }); console.log(f); };
/** The camera behind (or, before < 0, ahead of) a friend's car. */
const look = (p, slot, d, h = 1.1, side = 0, fov = 64) => p.evaluate(([slot, d, h, side, fov]) => { window.__look = { slot, d, h, side, fov }; const g = __game, c = g.rig.camera; if (g.rig.__own) return; g.rig.__own = true; const V = c.position.constructor, up = g.rig.update.bind(g.rig); g.rig.update = (...a) => { const r = up(...a), s = window.__look; if (s) { const v = g.remoteViews[s.slot], wrecked = g.wreckDrawn[s.slot], q = g.drawnPoses[s.slot], pos = wrecked ? new V(q.px, q.py, q.pz - g.originZ) : v?.root.position.clone(), rot = wrecked ? v.root.quaternion.clone().set(q.qx, q.qy, q.qz, q.qw) : v?.root.quaternion; if (pos) { const on = (x, y, z) => new V(x, y - 0.57, z).applyQuaternion(rot).add(pos); c.position.copy(on(s.side, s.h, s.d > 0 ? -2.2 - s.d : 2.2 - s.d)); c.lookAt(on(0, 0.75, s.d > 0 ? -2.2 : 2.2)); c.fov = s.fov; c.updateProjectionMatrix(); c.updateMatrixWorld(); } } return r; }; }, [slot, d, h, side, fov]);
try {
  const [ann, ben, cem] = await Promise.all([page('Ann', 1280, 720, cars[0]), page('Ben', 480, 300, cars[1]), page('Cem', 480, 300, cars[2])]);
  await ann.goto(`${base}/?tier=${tier}&sky=${sky}`); await pick(ann); await ann.evaluate(([weather, time]) => __store.update({ sky: { weather, time } }), sky.split('-')); await ann.waitForTimeout(700); // (the room takes the sky of who makes it)
  await shot(ann, 'menu');
  await ann.getByPlaceholder('What friends call you').fill(names[0]); await ann.locator('[data-act=create]').click(); await ann.waitForURL(/\/r\//);
  await Promise.all([ben, cem].map(async (p, i) => { await p.goto(`${ann.url()}?tier=low`); await pick(p); await p.locator('[data-act=join]:visible').waitFor(); await p.getByPlaceholder('What friends call you').fill(names[i + 1]); await p.locator('[data-act=join]').click(); await p.locator('[data-act=ready]').waitFor(); }));
  await ann.waitForFunction(() => __game.plates?.mesh.count >= 6); await ann.waitForTimeout(900); await shot(ann, 'lobby');
  for (const [who, p] of [['Ben', ben], ['Cem', cem]]) console.log(who, 'has plates:', await p.evaluate(() => [!!__game.plates, __game.plates?.mesh.count]));
  console.log('names', JSON.stringify(await ann.evaluate(() => [__game.plates.picture.names.slice(0, 3), __game.plates.mesh.count])));
  await Promise.all([ann, ben, cem].map((p) => p.locator('[data-act=ready]').click())); await ann.waitForFunction(() => __app.currentSession.runMs() > 300);
  await Promise.all([ann, ben, cem].map((p) => p.keyboard.down('KeyW'))); await ann.waitForTimeout(3500); await shot(ann, 'drive');
  await ann.evaluate(() => document.head.insertAdjacentHTML('beforeend', '<style>#hud, .settings-gear, #ui, #run, #overlay { display: none !important }</style>'));
  for (const slot of [1, 2]) { await look(ann, slot, 2.6); await ann.waitForTimeout(350); await shot(ann, `behind-${slot}`); }
  await look(ann, 1, 8); await ann.waitForTimeout(300); await shot(ann, 'behind-1-8m'); await look(ann, 1, 16); await ann.waitForTimeout(300); await shot(ann, 'behind-1-16m');
  if (process.env.CRASH !== '0') {
    await look(ann, 2, -3, 1.0, 1.2, 50); await ann.waitForTimeout(250); await shot(ann, 'front-2');
    await cem.evaluate(() => { const s = __game.sim, r = s.road, z = s.worldZ() + 5, a = Math.atan(r.lateralSlope(z)) - 0.9, pt = { x: 0, y: 0, z: 0 }; r.pointAt(z, -10.5, pt); s.restoreCar({ px: pt.x, py: pt.y + 0.62, pz: pt.z, qx: 0, qy: Math.sin(a / 2), qz: 0, qw: Math.cos(a / 2), vx: Math.sin(a) * 45, vy: 0, vz: Math.cos(a) * 45, wx: 0, wy: 0, wz: 0 }); });
    await ann.waitForFunction(() => __game.wreckDrawn[2], null, { timeout: 15000 }); await ann.waitForTimeout(350); await shot(ann, 'wreck-falls'); await ann.waitForTimeout(2200); await shot(ann, 'wreck-front'); await look(ann, 2, 2.4, 1.1, 0.8, 50); await ann.waitForTimeout(250); await shot(ann, 'wreck-rear');
  }
} catch (e) { console.log('ERROR', String(e.stack ?? e).slice(0, 700)); } finally { console.log(errors.size ? [...errors].slice(0, 8).join('\n') : 'no errors'); await b.close(); }
