// The indicators of the players' cars in the game's own light, stopped while they fill: node temp/tools/cars/indicators.mjs [name] ; BASE, CARS=alto,swift FILLS=0.3,0.7,1,0
//   SETS=high:clear-day,high:clear-night,low:clear-day,low:clear-night  VIEWS=front,rear,ahead,behind,side,far  DENT=0.3  SIZE=760x480  ZOOM=1  AS=swift=nano@../car-nano-build (a car of another working copy, in the place of the Swift)  SEAT=1
// One page for each set, the cars one after the other in the same place. A sheet for each set: a car a row for each view. TIMES=1: only the times of the filling, in numbers.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { mkdirSync, readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, e = process.env, name = process.argv[2] ?? 'all', base = e.BASE ?? 'http://127.0.0.1:5173', out = `temp/tools/out/indicators/${name}`; mkdirSync(out, { recursive: true });
const fills = (e.FILLS ?? '0.3,0.7,1,0').split(',').map(Number), sets = (e.SETS ?? 'high:clear-day,high:clear-night,low:clear-day,low:clear-night').split(','), views = (e.VIEWS ?? 'front,rear,ahead,behind,side').split(','), [w, h] = (e.SIZE ?? '760x480').split('x').map(Number);
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, t0 = Date.now();
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = new Set(); let count = 0;
try {
  const one = async (set) => {
    const [tier, sky] = set.split(':'), p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage(), shots = []; p.setDefaultTimeout(90000); p.on('pageerror', (x) => errors.add(String(x.stack).slice(0, 600))); p.on('console', (x) => { if (x.type() === 'error' && !/50[24]|Failed to load/.test(x.text())) errors.add(x.text().slice(0, 1200)); });
    // AS=swift=nano@../car-nano-build: the car of another working copy in the place of one of ours (its wheels stand where that one's do).
    const instead = (e.AS ?? '').split(',').filter(Boolean).map((q) => q.split(/[=@]/));
    for (const [as, id, dir] of instead) for (const part of ['', 'Mid', 'Fine']) await p.context().route((u) => u.pathname === `/src/render/models/${as}${part}.ts`, async (r) => r.fulfill({ response: await r.fetch({ url: `${base}/@fs/${resolve(dir).replaceAll('\\', '/')}/src/render/models/${id}${part}.ts` }) }));
    if (instead.length) await p.context().route((u) => u.pathname === '/src/render/indicators.ts', async (r) => { const got = await r.fetch(); await r.fulfill({ response: got, body: `${await got.text()}\n${instead.map(([as, id]) => `INDICATORS['${as}'] = INDICATORS['${id}'];`).join('')}` }); });
    await p.goto(`${base}/?tier=${tier}&sky=${sky}&seed=${e.SEED ?? 7}`); await p.waitForFunction(() => window.__game?.mode === 'menu'); const ids = e.CARS?.split(',') ?? await p.evaluate(async () => (await import('/src/vehicle/cars.ts')).CAR_IDS);
    await p.evaluate((car) => __store.update({ driving: { car } }), ids[0]); await p.evaluate(() => __app.solo()); await p.waitForFunction(() => __game.mode === 'solo' && !/Getting the road ready/.test(document.body.innerText));
    await p.addStyleTag({ content: '#hud, .settings-gear, #ui, .hud-panel, #run, #overlay { display: none !important }' });
    if (e.TIMES) { console.log(await p.evaluate(async () => { const I = await import('/src/render/indicators.ts'); return Array.from({ length: 40 }, (_, i) => `${i * 20} ms ${I.hazardFill(i * 20).toFixed(2)}${I.hazardLit(i * 20) ? ' lit' : ''}`).join(', '); })); return; }
    await p.evaluate(() => {
      const g = __game, r = g.rig, up = r.update.bind(r), cab = g.cabins, begin = cab.begin.bind(cab), end = cab.end.bind(cab), v0 = r.camera.position.constructor, on = (v) => new v0(v[0], v[1] - 0.57, v[2]).applyQuaternion(g.carView.bodyRot).add(g.carView.bodyPos);
      r.update = (...a) => { const k = up(...a), s = window.__cam; if (s) { const c = r.camera; c.position.copy(on(s.from)); c.up.set(0, 1, 0); c.lookAt(on(s.to)); c.fov = s.fov; c.near = 0.05; c.updateProjectionMatrix(); c.updateMatrixWorld(); } return k; };
      window.__fill = 1; const full = cab.hazards.uniforms.uBurning.value; cab.begin = (now, light) => { begin(now, light); full.x = window.__fill; };
      cab.end = () => { const v = window.__other ?? g.carView; if (v.seen) { cab.setCar(v.bodyPos, v.bodyRot, v.carId); v.setBlinks(true); cab.addHazards(v, g.glows, r.camera.position); } end(); };
      window.__set = g.carView.setCar.bind(g.carView); g.carView.setCar = () => {};
    });
    for (const id of ids) {
      const lamps = await p.evaluate(async ([id, dent]) => {
        const M = await import('/src/render/playerModels.ts'), g = __game; while (!M.isShown(id)) await new Promise((r) => setTimeout(r, 100));
        for (const l of g.heroLevel === 2 ? [2] : [2, 1, g.heroLevel]) { await M.loadCar(id, l); for (const make of M.steps(id, l)) make(); } window.__set(id); g.showDetail(); if (dent) { g.carView.setDent(dent); g.carView.setDent = () => {}; }
        return { glows: M.playerCar(id, g.heroLevel).indicators.glows, long: M.playerCar(id).length, points: M.playerCar(id, g.heroLevel).indicators.mesh.getAttribute('position').count };
      }, [id, Number(e.DENT ?? 0)]);
      const mid = (ahead) => { const l = lamps.glows.filter((q) => q.ahead === ahead && q.to[0] > 0), at = [0, 0, 0]; for (const q of l) for (const k of [0, 1, 2]) at[k] += (q.from[k] + q.to[k]) / 2 / l.length; return at; }, F = mid(true), R = mid(false), z = Number(e.ZOOM ?? 1), half = lamps.long / 2;
      const cams = {
        front: { from: [F[0] + 0.35, F[1] + 0.18, F[2] + 1.6], to: F, fov: 20 / z }, rear: { from: [R[0] + 0.25, R[1] + 0.12, R[2] - 1.6], to: R, fov: 24 / z },
        ahead: { from: [2.3, 1.15, half + 3.4], to: [0.1, 0.62, 0.3], fov: 34 }, behind: { from: [2.1, 1.35, -half - 3.4], to: [0.1, 0.7, -0.4], fov: 34 }, side: { from: [5.2, 0.95, 0.4], to: [0, 0.66, 0], fov: 44 },
        nose: { from: [0, 0.9, half + 3], to: [0, 0.7, 0], fov: 34 }, tail: { from: [0, 1.0, -half - 3], to: [0, 0.75, 0], fov: 34 }, far: { from: [2.5, 2.2, -half - 30], to: [0, 0.7, 0], fov: 50 }, farther: { from: [2.5, 2.4, -half - 80], to: [0, 0.7, 0], fov: 50 }, 'far ahead': { from: [-3.5, 2.2, half + 30], to: [0, 0.7, 0], fov: 50 }, 'farther ahead': { from: [-3.5, 2.4, half + 80], to: [0, 0.7, 0], fov: 50 },
      };
      // SEAT=1: this car 9 m ahead, seen from the driver's seat of the first car.
      if (e.SEAT) {
        await p.evaluate((id) => {
          const g = __game, View = g.carView.constructor, V = g.pos.constructor; if (!window.__other) {
            const v = new View(g.carMaterial, g.tier.shadowMapSize > 0, 0xd9d9d9, g.fadedMaterial); g.ctx.scene.add(v.root); v.root.traverse((o) => { o.layers.mask |= g.carView.root.children[0].layers.mask; }); const up = g.carView.update.bind(g.carView);
            g.carView.update = (pos, rot, w, vel, dt) => { up(pos, rot, w, vel, dt); const at = new V(0.4, 0, 9).applyQuaternion(rot).add(pos); v.setDistance(at.distanceTo(g.rig.camera.position)); v.updateRemote(at, rot, 0, 0, new V(), dt); }; window.__other = v; window.__set(__store.settings?.driving?.car ?? id); g.rig.setMode('cockpit');
          }
          window.__other.setCar(id); window.__other.setDetail(g.heroLevel); window.__cam = null;
        }, id);
        await p.waitForTimeout(1500); for (const f of fills) { await p.evaluate((f) => { window.__fill = f; }, f); await p.waitForTimeout(250); const file = `${out}/${tier}-${sky}-${id}-seat-${f}.jpg`; await p.screenshot({ path: file, type: 'jpeg', quality: 92 }); shots.push([`${id}, from the seat behind, ${f === 0 ? 'off' : Math.round(f * 100) + ' %'}`, file]); count++; }
        continue;
      }
      for (const v of views) for (const f of ['side', 'ahead', 'behind', 'nose', 'tail', 'far', 'farther', 'far ahead', 'farther ahead'].includes(v) ? (e.ALL ? fills : [1]) : fills) {
        await p.evaluate(([c, f]) => { window.__cam = c; window.__fill = f; }, [cams[v], f]); await p.waitForTimeout(220); const file = `${out}/${tier}-${sky}-${id}-${v}-${f}.jpg`; await p.screenshot({ path: file, type: 'jpeg', quality: 92 }); shots.push([`${id}, ${v}, ${f === 0 ? 'off' : Math.round(f * 100) + ' %'}`, file, v]); count++;
      }
      console.log(id, set, `${lamps.points} points`, lamps.glows.filter((q) => q.to[0] > 0).map((q) => `${q.ahead ? 'front' : 'rear'} ${q.from.map((x) => x.toFixed(3))} to ${q.to.map((x) => x.toFixed(3))}`).join('; '));
    }
    const s = await (await b.newContext({ viewport: { width: 1920, height: 200 } })).newPage(), cols = Number(e.COLS ?? 4);
    await s.setContent(`<body style="margin:3px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(${cols},1fr);gap:3px">${shots.map(([t, f]) => `<div><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}">${t}</div>`).join('')}`);
    await s.screenshot({ path: `${out}/${tier}-${sky}.jpg`, type: 'jpeg', quality: 90, fullPage: true }); console.log(`${out}/${tier}-${sky}.jpg`, shots.length); await p.context().close();
  };
  const queue = [...sets]; await Promise.all(Array.from({ length: Number(e.AT_ONCE ?? 2) }, async () => { for (let s = queue.shift(); s; s = queue.shift()) await one(s).catch((x) => errors.add(String(x.stack).slice(0, 700))); }));
} catch (x) { console.log('ERROR', String(x.stack).slice(0, 700)); } finally { console.log(`${count} pictures, ${((Date.now() - t0) / 1000).toFixed(0)} s;`, errors.size ? [...errors].join('\n').slice(0, 3000) : 'no errors'); await b.close(); }
