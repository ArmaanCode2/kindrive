// Shadows and hazard lights in one sheet: a bus under a low sun, a wreck, the shadow of the car the camera sits in, hazard lights on all cars.
// Needs 5173 (npm run dev). node temp/tools/look8.mjs [name]
import { pathToFileURL } from 'node:url';
import { readFileSync, mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'look8', out = 'temp/tools/out/p8'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const only = process.env.ONLY ?? 'shadows,lights'; // ONLY=shadows
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const errors = new Set(), shots = [];
const open = async (tier, sky, car) => {
  const p = await (await browser.newContext({ viewport: { width: 960, height: 600 } })).newPage();
  p.on('pageerror', (e) => errors.add(e.message.slice(0, 400))); p.on('console', (e) => { if (e.type() === 'error' || /THREE|shader/i.test(e.text())) errors.add(e.text().slice(0, 700)); });
  await p.goto(`http://127.0.0.1:5173/?tier=${tier}&sky=${sky}`); await p.waitForFunction(() => window.__game?.mode === 'menu', null, { timeout: 40000 });
  await p.evaluate((car) => __store.update({ driving: { car } }), car); await p.getByRole('button', { name: 'Solo drive' }).click(); await p.waitForFunction(() => __game.mode === 'solo'); await p.waitForTimeout(1200);
  await p.addStyleTag({ content: '#hud, .settings-gear, #ui { display: none !important }' });
  await p.evaluate(() => {
    const g = __game, up = g.rig.update.bind(g.rig), V = g.rig.camera.position.constructor;
    g.rig.update = (...a) => { const r = up(...a), k = window.__cam; if (k) { const c = g.rig.camera, t = k[0] * Math.PI / 180, at = new V(g.pos.x + (k[3] ?? 0), g.pos.y + (k[4] ?? 0), g.pos.z + (k[5] ?? 0)); c.position.set(at.x + Math.sin(t) * k[2], at.y + k[1], at.z + Math.cos(t) * k[2]); c.lookAt(at); } return r; };
    const end = g.trafficView.end.bind(g.trafficView);
    g.trafficView.end = () => { const x = window.__extra; if (x) { const pos = new V(g.pos.x + x.x, g.pos.y - 0.57, g.pos.z + x.z), rot = g.rot.clone(); if (x.ghost) { g.ghosts.addTraffic(x.model, x.id, 3, pos.clone().setY(pos.y + x.rest), rot); g.trafficView.shadows.add(g.looks[x.look].stand, pos, rot); } else g.trafficView.add(x.model, x.id, 3, pos, rot, 10); } end(); };
  });
  return p;
};
const shot = async (p, label, cam) => { await p.evaluate((c) => { window.__cam = c; }, cam); await p.waitForTimeout(350); const f = `${out}/${name}-${shots.length}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 90 }); shots.push([label, f]); };
try {
  for (const tier of only.includes('shadows') ? ['low', 'mid'] : []) {
    const p = await open(tier, 'clear-morning', 'sports');
    await p.evaluate(() => { window.__extra = { model: 5, id: 7, x: 0, z: 16 }; }); await shot(p, `${tier}, morning: a bus`, [150, 13, 17, 6, 0, 16]);
    await p.evaluate(async () => { const { trafficRestHeight } = await import('/src/render/ghostWreck.ts'), { lookOf } = await import('/src/render/carModel.ts'); window.__extra = { model: 1, id: 7, x: 0, z: 9, ghost: true, rest: trafficRestHeight(1), look: lookOf(1, 7) }; }); await shot(p, `${tier}, morning: a wreck a friend hit`, [215, 4, 9, 0, 0, 8]);
    await p.evaluate(() => { window.__extra = null; }); await shot(p, `${tier}: own car from outside`, [215, 4, 7]);
    await p.evaluate(() => { const v = __game.carView, set = v.setVisible.bind(v); window.__back = () => { v.setVisible = set; }; v.setVisible = () => set(false, true); }); await shot(p, `${tier}: the same, car hidden as it is from its own seat`, [215, 4, 7]);
    await p.evaluate(() => { __back(); __game.rig.setMode('cockpit'); }); await shot(p, `${tier}: the driver's view`, null);
    await p.context().close();
  }
  for (const car of only.includes('lights') ? ['hatchback', 'sedan', 'sports'] : []) {
    const p = await open('high', 'overcast-day', car);
    await p.evaluate(() => { const c = __game.cabins, add = c.addGlass.bind(c); c.addGlass = () => { add(); c.addHazards(); }; });
    await shot(p, `${car}: hazard lights, front`, [28, 1.1, 3.6]); await shot(p, 'side, front', [75, 1, 3.6]); await shot(p, 'back', [152, 1.1, 3.6]); await shot(p, 'side, back', [108, 1, 3.6]);
    await p.context().close();
  }
  if (only.includes('lamps')) {
    const p = await open('mid', 'clear-night', 'hatchback');
    await p.evaluate(() => { const g = __game, car = g.roadLights.car.bind(g.roadLights); g.roadLights.car = (s, pos, rot, far, brake, beam) => { car(s, pos, rot, far, window.__brake ? 1 : brake, beam); if (window.__blink) { g.roadLights.indicator(s, pos, rot, far, 1); g.roadLights.indicator(s, pos, rot, far, -1); } }; });
    for (const car of ['hatchback', 'sedan', 'sports']) {
      await p.evaluate((car) => { __store.update({ driving: { car } }); __game.restartRun(); window.__brake = window.__blink = false; }, car); await p.waitForTimeout(500);
      await shot(p, `${car}: night, front`, [28, 1.1, 4]); await shot(p, 'side, front', [82, 1, 4]);
      await p.evaluate(() => { window.__brake = window.__blink = true; }); await shot(p, 'braking and indicators, back', [152, 1.1, 4]); await shot(p, 'side, back', [98, 1, 4]);
    }
    await p.context().close();
  }
  if (only.includes('road')) {
    const p = await open('mid', 'clear-day', 'sports');
    await shot(p, 'mid: from behind', null); await shot(p, 'the grooves, outer line', [160, 2.2, 5, -2.2, -0.4, 2]); await shot(p, 'inner line', [200, 2.2, 5, 4.5, -0.4, 2]);
    await p.addStyleTag({ content: '#hud { display: block !important }' });
    await p.evaluate(() => { const g = __game; g.slip.end = () => 1; }); await p.keyboard.down('w'); await p.waitForTimeout(2600); await shot(p, 'slipstream on the display', null); await p.keyboard.up('w');
    await p.context().close();
  }
  const s = await (await browser.newContext()).newPage(); await s.setViewportSize({ width: only === 'shadows' ? 2400 : 1920, height: 200 });
  await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(${only === 'shadows' ? 5 : 4},474px);gap:4px">${shots.map(([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}"><figcaption>${t}</figcaption></figure>`).join('')}</body>`);
  await s.screenshot({ path: `${out}/sheet-${name}.jpg`, type: 'jpeg', quality: 88, fullPage: true }); console.log(`${out}/sheet-${name}.jpg`);
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 600)); } finally { console.log(errors.size ? [...errors].join('\n').slice(0, 2000) : 'no errors'); await browser.close(); }
