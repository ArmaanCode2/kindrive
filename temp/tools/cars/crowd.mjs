// How long the graphics card takes for eight players' cars together, without a room: solo, with seven more cars close ahead that drive along.
// BASE=http://127.0.0.1:5173 TIER=high VIEWS=chase,cockpit SKY=clear-day GPU=nvidia|amd N=7 CAR=brz IDS=swift,brz (only these around us) node temp/tools/cars/crowd.mjs
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:5173', out = 'temp/tools/out/cars', tiers = (process.env.TIER ?? 'high').split(','), n = Number(process.env.N ?? 7), amd = process.env.GPU === 'amd'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: amd ? process.env.BRAVE_AMD : local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', amd ? '--force_low_power_gpu' : '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-frame-rate-limit', '--disable-gpu-vsync'] });
setTimeout(() => { console.log('ERROR: longer than 100 s, stopped'); void browser.close().finally(() => process.exit(1)); }, 100000).unref();
const errors = new Set(), MEASURE = (s) => new Promise((ok) => { const g = __game, gpu = [], frame = g.frame.bind(g); let last = 0, gaps = []; const end = performance.now() + s * 1000;
        g.frame = (t) => { const a = performance.now(); frame(t); if (last) gaps.push(a - last); last = a; const ms = g.gpuTimer.lastMs ?? g.gpuTimer.ms; if (ms > 0) gpu.push(ms); if (a > end) { g.frame = frame; const q = (l, k) => { l.sort((x, y) => x - y); return l[Math.floor(l.length * k)] ?? 0; }; ok({ fps: 1000 / q(gaps, 0.5), gpu50: q(gpu, 0.5), gpu90: q(gpu, 0.9), triangles: g.renderer.info.render.triangles, calls: g.renderer.info.render.calls }); } }; });
try {
  const p = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage(); p.on('pageerror', (e) => errors.add(String(e.stack).slice(0, 500)));
  for (const tier of tiers) {
    await p.goto(`${base}/?tier=${tier}&seed=7&sky=${process.env.SKY ?? 'clear-day'}`); await p.waitForFunction(() => window.__game?.mode === 'menu', null, { timeout: 15000 }); await p.evaluate((car) => __store.update({ graphics: { fpsCap: 0 }, driving: { car } }), process.env.CAR ?? 'brz');
    await p.getByRole('button', { name: 'Solo drive' }).click(); await p.waitForFunction(() => __game.mode === 'solo');
    await p.evaluate(async ([n, only]) => {
      const at = (part) => performance.getEntriesByType('resource').map((e) => new URL(e.name)).filter((u) => u.pathname === '/src/' + part).map((u) => u.pathname + u.search).pop() ?? '/src/' + part; /* (the page's own copy: after a file was edited it has another address) */ const g = __game, View = g.carView.constructor, ids = g.cockpit.toMake === undefined && !g.toMake ? ['hatchback', 'sedan', 'sports'] : (await import(at('vehicle/cars.ts'))).CAR_IDS.filter((id) => !only || only.includes(id)), V = g.pos.constructor, Q = g.rot.constructor, views = [];
      for (let i = 0; i < n; i++) { const v = new View(g.carMaterial, g.tier.shadowMapSize > 0, [0x2f6fde, 0x2f9e58, 0xe0b021, 0x8a4fd0, 0xd86a1e, 0x23a6b5, 0xd9d9d9][i % 7], g.fadedMaterial); v.setCar(ids[i % ids.length]); g.ctx.scene.add(v.root); views.push(v); v.root.traverse((o) => { o.layers.mask |= g.carView.root.children[0].layers.mask; }); }
      const up = g.carView.update.bind(g.carView); g.carView.update = (pos, rot, w, vel, dt) => { up(pos, rot, w, vel, dt); views.forEach((v, i) => { const p = new V(((i % 3) - 1) * 3.4, 0, 7 + 7 * Math.floor(i / 3) + (i % 3)).applyQuaternion(rot).add(pos); v.setDistance(p.distanceTo(g.rig.camera.position)); v.updateRemote(p, rot, 0, 30, new V(0, 0, 30), dt); }); };
      if (g.toMake) { const m = await import(at('render/playerModels.ts')); if (m.isShown) { for (const id of ids) if (m.isPictured?.(id) && !m.isShown(id)) { await m.loadCar(id, 2); await g.pictures(id); m.showCar(id); } for (const id of ids) if (!m.isShown(id)) { await m.loadCar(id, 2); m.showCar(id); } views.forEach((v, i) => v.setCar(ids[i % ids.length])); } if (g.heroLevel < 2) await Promise.all(ids.map((id) => m.loadCar(id, g.heroLevel).then(() => { if (m.readyLevel) for (const make of m.steps(id, g.heroLevel)) make(); }))); if (g.heroLevel === 0 && m.readyLevel) for (const id of ids) { await m.loadCar(id, 1); for (const make of m.steps(id, 1)) make(); }; }
      window.__views = views;
      // Somebody at every wheel: today the plain driver, in the new version all five characters in turn.
      const cab = g.cabins, end = cab.end.bind(cab), who = ['jett', 'neon', 'iso', 'sage', 'gekko'], P = g.newPeople ? await import(at('render/people/index.ts')) : null, A = P ? await import(at('render/avatar.ts')) : null;
      if (P) { await Promise.all(who.map((w) => P.loadPerson(w))); for (const w of who) for (let l = g.heroLevel; l <= 2; l++) cab.avatars.prepare(w, l); g.ownLook = 'jett'; }
      cab.end = () => { views.forEach((v, i) => { if (!v.bodyPos) return; cab.setCar(v.bodyPos, v.bodyRot, v.carId); cab.addGlass(); if (P) cab.addOccupant(0, i + 1, 0, 0, 0xd86a1e, who[i % 5], A.personLevel(g.heroLevel, v.bodyPos.distanceTo(g.rig.camera.position))); else cab.addOccupant(0, i + 1, 0, 0, 0xd86a1e); }); end(); };
    }, [n, process.env.IDS?.split(',') ?? null]);
    await p.waitForTimeout(3500); await p.evaluate(() => { for (const v of __views) v.setDetail(__game.heroLevel); __game.setHeroDetail(); }); await p.waitForTimeout(600);
    for (const view of (process.env.VIEWS ?? 'chase,cockpit').split(',')) {
      await p.evaluate((v) => __game.rig.setMode(v), view); await p.waitForTimeout(900);
      const r = await p.evaluate(MEASURE, Number(process.env.SECONDS ?? 6));
      if (process.env.PARTS) { // what each part costs: without it, in turn with everything
        const part = async (name, off, on) => { await p.evaluate(off); await p.waitForTimeout(250); const x = await p.evaluate(MEASURE, 2.5); await p.evaluate(on); await p.waitForTimeout(150); console.log(`   ${view} ${name}: gpu ${x.gpu50.toFixed(2)} / ${x.gpu90.toFixed(2)} ms, ${Math.round(x.triangles / 1000)}k triangles`); };
        await part('everything', () => {}, () => {});
        if (n > 0) {
        await part('no people', () => { const a = __game.cabins.avatars; window.__add = a.add; a.add = () => {}; }, () => { __game.cabins.avatars.add = window.__add; });
        await part('no friends\' cars', () => { for (const v of __views) v.root.visible = false; }, () => { for (const v of __views) v.root.visible = true; });
        await part('cars and people without sun shadows', () => { window.__cast = []; __game.ctx.scene.traverse((o) => { if (o.castShadow && (__views.some((v) => v.root === o.parent) || /character|avatar|person/i.test(o.name) || __game.cabins.avatars.all?.some((s) => s.body === o || s.head === o))) { window.__cast.push(o); o.castShadow = false; } }); }, () => { for (const o of window.__cast) o.castShadow = true; });
        await part('cars on Low', () => { for (const v of __views) v.setDetail(2); }, () => { for (const v of __views) v.setDetail(__game.heroLevel); });
        }
        if (view !== 'cockpit') await part('own car on Low', () => __game.carView.setDetail(2), () => __game.carView.setDetail(__game.heroLevel));
        if (view === 'cockpit' && process.env.DEPTH) {
          const first = () => { const c = __game.cockpit, B = c.crack.material.constructor; window.__pre = [c.fixed, c.frame, c.rim].map((m) => { const M = Object.getPrototypeOf(m).constructor, d = new M(m.geometry, m.material.clone()); d.material.onBeforeCompile = () => {}; d.material.colorWrite = false; d.material.polygonOffset = true; d.material.polygonOffsetFactor = 1; d.material.polygonOffsetUnits = 2; d.renderOrder = -50; d.frustumCulled = false; m.add(d); return [m, d]; }); };
          for (let k = 0; k < 2; k++) { await part('depth first', first, () => { for (const [m, d] of window.__pre) m.remove(d); }); await part('as now', () => {}, () => {}); }
          const list = await p.evaluate(() => { const c = __game.cockpit; return [c.fixed, c.frame, c.rim].map((m) => [m.material.type, m.material.side, m.material.transparent, (m.geometry.index ?? m.geometry.attributes.position).count / 3, m.material === c.fixed.material]); }); console.log(JSON.stringify(list));
        }
        if (view === 'cockpit') { await part('no cabin', () => { __game.cockpit.root.visible = false; }, () => { __game.cockpit.root.visible = true; }); await part('no mirror', () => { window.__mr = __game.mirror.update; __game.mirror.update = () => false; }, () => { __game.mirror.update = window.__mr; }); await part('own cabin on Low', () => __game.cockpit.setDetail(2), () => __game.cockpit.setDetail(__game.heroLevel)); }
        await part('everything again', () => {}, () => {});
      }
      await p.screenshot({ path: `${out}/crowd-${process.env.NAME ?? 'new'}-${tier}-${view}.jpg`, type: 'jpeg', quality: 88 }); console.log(`${process.env.NAME ?? 'new'} ${tier} ${view}:`, JSON.stringify(r, (_, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v)));
    }
  }
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 700)); } finally { console.log(errors.size ? [...errors].slice(0, 3).join('\n') : 'no errors'); await browser.close(); }
