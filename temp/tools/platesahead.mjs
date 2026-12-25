// A friend's number plate ahead of us at night, in our own headlights: from the seat, straight ahead, and from behind our car, a lane further to the side; and how still it is: the friend moves a centimetre a picture. Prints where in the picture the plate is.
// PORT=5173 TIERS=high,low SKIES=clear-night,rain-night CARS=swift,scorpio node temp/tools/platesahead.mjs name
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const name = process.argv[2] ?? 'ahead', out = 'temp/tools/out/plates', local = process.env.LOCALAPPDATA, list = (k, d) => (process.env[k] ?? d).split(',');
mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = new Set();
try {
  for (const tier of list('TIERS', 'high')) for (const sky of list('SKIES', 'clear-night')) {
    const p = await (await b.newContext({ viewport: { width: 1600, height: 900 } })).newPage(); p.setDefaultTimeout(150000); p.setDefaultNavigationTimeout(150000);
    p.on('pageerror', (e) => errors.add(e.message.slice(0, 300))); p.on('console', (e) => { if (e.type() === 'error' || (e.type() === 'warning' && /THREE|GL|shader/i.test(e.text()))) errors.add(e.text().slice(0, 900)); });
    await p.goto(`http://127.0.0.1:${process.env.PORT ?? 5173}/?solo&seed=1&tier=${tier}&sky=${sky}&internal=900`); const t0 = Date.now(); await p.waitForFunction(() => window.__game?.mode === 'solo');
    await p.waitForFunction(() => !/Getting the road ready/.test(document.body.innerText)); const ready = Date.now(); await p.waitForFunction(() => __game.plates); console.log(`${tier} ${sky}: the game after ${ready - t0} ms, plates ${Date.now() - ready} ms later`);
    await p.addStyleTag({ content: '#hud, .settings-gear, #ui, #run, #overlay { display: none !important }' });
    await p.evaluate(([car, nick]) => {
      const g = __game, V = g.pos.constructor, own = g.carView, v = new own.constructor(g.carMaterial, false, 0x2f6fd6, g.fadedMaterial), pl = g.plates, end = pl.end.bind(pl), pt = { x: 0, y: 0, z: 0 }, still = new V(), Q = g.rot.constructor;
      v.setCar(car); v.setDetail(g.heroLevel); g.ctx.scene.add(v.root); g.ownName = 'Player 1'; pl.picture.name(1, nick); window.__friend = { d: 8, x: 0, v };
      pl.end = () => { const f = window.__friend, road = g.sim.road, z = g.sim.worldZ() + 2 + f.d + 2.2, lane = road.offsetAt(g.pos.x, g.sim.worldZ()); road.pointAt(z, lane + f.x, pt); const at = new V(pt.x, pt.y + 0.57, pt.z - g.originZ), rot = new Q().setFromAxisAngle(new V(0, 1, 0), Math.atan(road.lateralSlope(z))); v.setDistance(at.distanceTo(g.rig.camera.position)); v.updateRemote(at, rot, 0, 0, still, 1 / 60, 0); v.setVisible(true); pl.car(1, v, f.brake ?? 0, 0); end(); };
    }, [list('CARS', 'swift')[0], process.env.NAME ?? 'Friend 7']);
    /** Where the friend's rear plate is in the picture, and how wide, pixels. */
    const where = () => p.evaluate(() => { const g = __game, m = g.carView.root.matrix.clone(), i = g.plates.mesh.count - 1, V = g.pos.constructor, c = g.rig.camera; let at = null; for (let k = i; k >= 0; k--) { g.plates.mesh.getMatrixAt(k, m); if (g.plates.mesh.geometry.getAttribute('plateState').getX(k) === 1 && g.plates.mesh.geometry.getAttribute('plateState').getW(k) >= 0) { at = [-0.26, 0.26].map((x) => new V(x, 0, 0).applyMatrix4(m).project(c)); break; } } return at.map((q) => [Math.round((q.x + 1) * 800), Math.round((1 - q.y) * 450)]).flat(); });
    for (const car of list('CARS', 'swift')) {
      await p.evaluate((car) => __friend.v.setCar(car), car);
      for (const view of ['cockpit', 'behind']) for (const d of list('AT', '4,8,15,30')) {
        await p.evaluate(([d, seat]) => { __friend.d = d; __friend.x = seat ? 0 : 2.6; __game.rig.setMode(seat ? 'cockpit' : __game.defaultView); }, [Number(d), view === 'cockpit']); await p.waitForTimeout(500);
        const f = `${out}/${name}-${tier}-${sky}-${car}-${view}-${d}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 93 }); console.log(f, (await where()).join(' '));
      }
    }
    if (process.env.STILL) { // the same plate, a centimetre further to the side each time
      await p.evaluate(() => { __friend.d = 30; __friend.x = 0; __game.rig.setMode('cockpit'); }); await p.waitForTimeout(400); console.log('still', (await where()).join(' ')); for (let i = 0; i < 10; i++) { await p.evaluate((x) => { __friend.x = x; }, i * 0.01); await p.waitForTimeout(150); await p.screenshot({ path: `${out}/${name}-${tier}-${sky}-still-${i}.png` }); }
    }
    await p.context().close();
  }
} catch (e) { console.log('ERROR', String(e.stack ?? e).slice(0, 700)); } finally { console.log(errors.size ? [...errors].slice(0, 6).join('\n') : 'no errors'); await b.close(); }
