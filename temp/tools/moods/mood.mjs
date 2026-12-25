// A/B pictures and measurements of the light of one frozen moment: same world, same frame, old and new lightOf.
// node mood.mjs <name>; TIER= PLACES=meadow,.. TIMES=5.5,7.. WEATHERS= VIEWS=close,cockpit PICS=1 (write jpgs) SEED= DENSE=1 CAR= ONLY=new STEP=rainframes
import { pathToFileURL } from 'node:url'; import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
const E = process.env, local = E.LOCALAPPDATA, name = process.argv[2] ?? 'm', port = E.PORT ?? '5313', out = `temp/tools/out/moods/${name}`; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const list = (k, d) => (E[k] ?? d).split(',').filter(Boolean), [W, H] = (E.SIZE ?? '1280x720').split('x').map(Number), tier = E.TIER ?? 'high';
const base = `http://127.0.0.1:${port}`, t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...a);
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const rows = [];
try {
  const p = await (await b.newContext({ viewport: { width: W, height: H } })).newPage();
  p.on('pageerror', (e) => log('ERR', e.message.slice(0, 400))); p.on('console', (e) => { if (e.type() === 'error' || (e.type() === 'warning' && /THREE|GL|shader/.test(e.text()))) log(e.text().slice(0, 900)); });
  if (!E.RAW) await p.route((u) => u.pathname === '/src/render/atmosphere.ts' && !u.search.includes('real'), (r) => r.fulfill({ contentType: 'text/javascript', body: `
    import * as A from '/temp/tools/out/moods/old.ts'; import * as B from '/src/render/atmosphere.ts?real';
    export const newLight = B.newLight, sunHeight = B.sunHeight; 
    // The old light knows nothing of the new numbers: they get what draws the old picture.
    export const lightOf = (c, o) => { if (window.__dbg) window.__dbg.value.set(window.__old ? 1 : 1.66, window.__old ? 99 : 0.9); if (!window.__old) return B.lightOf(c, o); A.lightOf(c, o); if (o.skyMid) for (let i = 0; i < 3; i++) { o.skyMid[i] = (o.skyTop[i] + o.skyLow[i]) / 2; o.fire[i] = 0; } if ('colour' in o) o.colour = 1; if ('clouds' in o) o.clouds = Math.max(c.cloud, 0.43); o.beam = Math.max(o.lamps, 0.12); return o; };` }));
  // What is written into the shaders themselves is made a number here, so that the old picture can have the old one.
  if (!E.RAW) await p.route((u) => u.pathname === '/src/render/groundShadows.ts', async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replaceAll('* ${LAMP.along.toFixed(2)} )', '* kdDbg.x )') }); });
  if (!E.RAW) await p.route((u) => u.pathname === '/src/render/worldShading.ts', async (r) => { const a = await r.fetch(); let t = await a.text(); const put = (x, y) => { if (!t.includes(x)) throw new Error('not in worldShading.ts: ' + x); t = t.replace(x, y); };
    t = t.replaceAll('* ${LAMP.along.toFixed(2)} )', '* kdDbg.x )'); if (!t.includes('kdDbg.x')) throw new Error('lamp'); put('vec3( 0.9 ) )', 'vec3( kdDbg.y ) )'); put('kdSkyLow: v3()', 'kdDbg: window.__dbg = { value: new THREE.Vector2( 1.66, 0.9 ) }, kdSkyLow: v3()'); put('uniform float kdDisc,', 'uniform vec2 kdDbg; uniform float kdDisc,'); await r.fulfill({ response: a, body: t }); });
  await p.goto(`${base}/?${E.MENU ? '' : 'solo&'}${E.DENSE === '0' ? '' : 'traffic=dense&'}tier=${tier}&seed=${E.SEED ?? 1}&sky=clear-day`);
  await p.waitForFunction((m) => window.__game?.mode === m, E.MENU ? 'menu' : 'solo', { timeout: 60000 });
  if (E.CAR) { await p.evaluate((c) => __store.update({ driving: { car: c } }), E.CAR); await p.waitForTimeout(300); await p.reload(); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 60000 }); }
  log('in');
  await p.evaluate(async (nolights) => {
    window.__world = await import('/src/render/worldShading.ts'); const g = __game, F = g.frame, look = g.lookAtSky; window.__over = null; window.__T = 0; window.__live = true;
    g.pacer.shouldRender = () => true; if (nolights) { const car = g.roadLights.car; g.roadLights.car = () => {}; void car; const ls = g.lightScene; g.lightScene = function (...a) { ls.apply(this, a); __world.WORLD.kdCarLights.value = 0; if (nolights === 2) __world.WORLD.kdLampColor.value.set(0, 0, 0); }; } g.governor.sample = () => false; // the same size all the time
    g.lookAtSky = function (...a) { look.apply(this, a); if (window.__over) Object.assign(this.conditions, window.__over); };
    g.frame = function (now) { if (window.__live) { window.__T = now; F.call(this, now); } };
    window.__draw = (dt = 0) => { window.__T += dt; F.call(g, window.__T); };
    window.__reg = await import('/src/world/regions.ts'); window.__works = await import('/src/world/works.ts'); window.__cond = await import('/src/world/conditions.ts');
    const c2 = window.c2 = document.createElement('canvas'); window.__c2 = c2; window.__x2 = c2.getContext('2d', { willReadFrequently: true });
    const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const LUT = Array.from({ length: 256 }, (_, i) => lin(i / 255));
    window.__lab = (r, g_, b_) => { const R = LUT[r], G = LUT[g_], B = LUT[b_], f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116); const X = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), Y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), Z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883); return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)]; };
    const V = g.rig.camera.position.constructor;
    const project = (x, y, z) => { const v = new V(x, y, z).project(g.rig.camera); return v.z < 1 ? [(v.x * 0.5 + 0.5) * c2.width, (0.5 - v.y * 0.5) * c2.height] : null; };
    window.__spot = (off, z, h) => { const q = g.sim.road.pointAt(z, off); return project(q.x, q.y + h, z - g.originZ); };
    // At clear noon it is found out which pixels show a car ahead (drawn with and without the traffic) and where the lines are to be seen; every light is measured at the same places.
    window.__calibrate = () => {
      const w = c2.width, h = c2.height, grab = (hide, own) => { g.carView.root.traverse((o) => { o.userData.keepL ??= o.layers.mask; o.layers.mask = own ? 0 : o.userData.keepL; }); for (const m of g.trafficView.bodies) { m.userData.keep ??= m.layers.mask; m.layers.mask = hide ? 0 : m.userData.keep; } window.__old = true; window.__over = { cloud: 0.18, rain: 0, fog: 0, wet: 0, storm: 0, flash: 0, strike: 0, hour: 13 }; __draw(0); const e = g.renderer.domElement; if (c2.width !== e.width || c2.height !== e.height) { c2.width = e.width; c2.height = e.height; } window.__x2.drawImage(e, 0, 0); return window.__x2.getImageData(0, 0, c2.width, c2.height).data; };
      const without = grab(true), withit = grab(false), W = c2.width, H = c2.height, hit = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) { const k = i * 4; if (Math.abs(without[k] - withit[k]) + Math.abs(without[k + 1] - withit[k + 1]) + Math.abs(without[k + 2] - withit[k + 2]) > 18) hit[i] = 1; }
      const bare = grab(true, true), taken = hit.slice(); grab(false); for (let i = 0; i < W * H; i++) { const k = i * 4; if (Math.abs(bare[k] - without[k]) + Math.abs(bare[k + 1] - without[k + 1]) + Math.abs(bare[k + 2] - without[k + 2]) > 14) taken[i] = 1; }
      const cars = [];
      for (const car of g.trafficCars) { const ahead = car.z - (g.pos.z + g.originZ); if (!(ahead > 12 && ahead < 300) || car.offset > 0) continue;
        const mid = __spot(car.offset, car.z - 2.3, 0.7), px = __spot(car.offset + 1, car.z - 2.3, 0.7); if (!mid || !px) continue; const m = Math.abs(px[0] - mid[0]);
        const body = [], ring = []; for (let y = Math.max(0, Math.round(mid[1] - 2.1 * m)); y < Math.min(H, mid[1] + 1.3 * m); y++) for (let x = Math.max(0, Math.round(mid[0] - 1.9 * m)); x < Math.min(W, mid[0] + 1.9 * m); x++) (hit[y * W + x] ? body : ring).push(y * W + x);
        if (body.length > 11 && ring.length > 12) cars.push({ id: car.id, ahead: Math.round(ahead), body, ring }); }
      const lum = (i) => { const k = i * 4; return __lab(withit[k], withit[k + 1], withit[k + 2]); }, lines = {};
      for (const far of [12, 25, 50, 80, 120]) { const pairs = []; for (const [edge, side] of [[-11.25, 0.8], [-1.2, -0.8], [-4.55, 0.7], [-7.9, 0.7], [-4.55, -0.7], [-7.9, -0.7]]) for (let k = 0; k < 40; k++) { const z = g.pos.z + g.originZ + far * (1 + k * 0.012); let best = -1, bl = -1; for (let e = -0.12; e <= 0.121; e += 0.02) { const q = __spot(edge + e, z, 0); if (!q || q[0] < 0 || q[1] < 0 || q[0] >= W || q[1] >= H) continue; const i = Math.floor(q[1]) * W + Math.floor(q[0]), l = lum(i)[0]; if (!taken[i] && l > bl) { bl = l; best = i; } }
          const q = __spot(edge + side, z, 0); if (best < 0 || !q || q[0] < 0 || q[1] < 0 || q[0] >= W || q[1] >= H) continue; const r = Math.floor(q[1]) * W + Math.floor(q[0]); if (!taken[r] && bl - lum(r)[0] > (far > 60 ? 2.5 : far > 30 ? 4 : 8) && lum(r)[0] > 15) pairs.push([best, r]); } if (pairs.length > 4) lines[far] = pairs; }
      window.__cal = { cars, lines, without }; return { cars: cars.map((c) => [c.ahead, c.body.length]), lines: Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, v.length])) };
    };
    window.__measure = () => {
      const w = c2.width, h = c2.height, d = window.__x2.getImageData(0, 0, w, h).data, C = window.__cal;
      const px = (i) => __lab(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]), avg = (a) => { const s = [0, 0, 0]; for (const i of a) { const v = px(i); s[0] += v[0]; s[1] += v[1]; s[2] += v[2]; } return s.map((v) => v / a.length); };
      const out = { lines: {}, cars: [] };
      for (const [far, pairs] of Object.entries(C.lines)) { const l = avg(pairs.map((q) => q[0])), r = avg(pairs.map((q) => q[1])); out.lines[far] = { road: +r[0].toFixed(1), line: +l[0].toFixed(1), dL: +(l[0] - r[0]).toFixed(1) }; }
      for (const c of C.cars) { const B = avg(c.body), R = avg(c.ring), each = c.body.map((i) => { const v = px(i); return Math.hypot(v[0] - R[0], v[1] - R[1], v[2] - R[2]); }).sort((a, b) => a - b); let red = -99; for (const i of c.body) red = Math.max(red, px(i)[1]);
        out.cars.push({ id: c.id, ahead: c.ahead, L: +B[0].toFixed(1), R: +R[0].toFixed(1), dL: +Math.abs(B[0] - R[0]).toFixed(1), p80: +each[Math.floor(each.length * 0.8)].toFixed(1), mid: +each[Math.floor(each.length * 0.5)].toFixed(1), red: +red.toFixed(0) }); }
      let s = 0, cm = 0, n = 0, dark = 0; const sky = [0, 0, 0]; let sn = 0; for (let y = 4; y < h; y += 9) for (let x = 4; x < w; x += 9) { const v = px(y * w + x); s += v[0]; cm += Math.hypot(v[1], v[2]); n++; if (v[0] < 8) dark++; if (y < h * 0.25) { sky[0] += v[0]; sky[1] += v[1]; sky[2] += v[2]; sn++; } }
      out.meanL = +(s / n).toFixed(1); out.chroma = +(cm / n).toFixed(1); out.dark = +(dark / n).toFixed(2); out.sky = sky.map((v) => Math.round(v / sn)); return out;
    };
    window.__shot = (old, over, pic) => { window.__old = old; window.__over = over; __draw(0); const e = g.renderer.domElement; if (c2.width !== e.width || c2.height !== e.height) { c2.width = e.width; c2.height = e.height; } window.__x2.drawImage(e, 0, 0); const r = __measure(); return { r, pic: pic ? c2.toDataURL('image/jpeg', 0.9) : null }; };
    window.__put = (z, lane, v) => { const r = g.sim.road, off = -(1.2 + (2 - lane) * 3.35 + 1.675), turn = Math.atan(r.lateralSlope(z)) / 2, q = { ...r.pointAt(z, off) }; g.sim.restoreCar({ px: q.x, py: r.elevation(z) + 0.55, pz: z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: v * Math.sin(2 * turn), vy: 0, vz: v * Math.cos(2 * turn), wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset(); };
    window.__where = (what) => { const seed = g.sim.road.seed, K = ['meadow', 'forest', 'coast', 'canyon', 'town', 'mountain']; if (!Number.isNaN(Number(what))) return Number(what);
      if (what === 'tunnel' || what === 'tunnelout') for (let z = 0; z < 60000; z += 100) if (__works.chunkKind(seed, z) === 1) { let e = z; while (__works.chunkKind(seed, e) === 1) e += 100; return what === 'tunnel' ? z + 70 : e - 60; }
      if (what === 'bridge') for (let z = 0; z < 60000; z += 100) if (__works.chunkKind(seed, z) === 2) return z + 40;
      const k = K.indexOf(what); for (let n = 0; n < 40; n++) if (__reg.kindOf(seed, n) === k) { const s = __reg.regionStart(n); return (s < 0 ? 0 : s) + 420; } };
  }, Number(E.NOLIGHTS ?? 0));
  const SETUPS = {
    // The driver's fogged windows of Co-pilot, without a room.
    mist: async () => { const m = await import('/src/render/mist.ts'), g = __game; g.mist = new m.Mist(g.cockpit); g.mist.update = function (on, kind, now) { this.last = now; this.kind = window.__kind ?? 'normal'; this.amount = g.rig.seated ? 1 : 0; }; },
    police: async () => { const g = __game; for (const k of ['policeMask', 'policeLights']) Object.defineProperty(g, k, { get: () => 1, set() {}, configurable: true }); },
    finish: async () => { __game.picture.mood.set(0.35, 0.95, 0.9, 1); },
  };
  for (const s of list('SETUP', '')) await p.evaluate(`(${SETUPS[s]})()`);
  await p.addStyleTag({ content: '#hud, #run, .settings-gear { display: none !important }' });
  const KIND = { clear: { cloud: 0.18, rain: 0, fog: 0, wet: 0, storm: 0 }, cloudy: { cloud: 0.78, rain: 0, fog: 0.12, wet: 0, storm: 0 }, rain: { cloud: 0.92, rain: 0.5, fog: 0.3, wet: 0.8, storm: 0 }, storm: { cloud: 1, rain: 1, fog: 0.42, wet: 1, storm: 1 }, fog: { cloud: 0.6, rain: 0, fog: 1, wet: 0.25, storm: 0 }, damp: { cloud: 0.35, rain: 0, fog: 0.05, wet: 0.35, storm: 0 } };
  const times = list('TIMES', '7,13,18.9,23').map(Number), weathers = list('WEATHERS', 'clear,cloudy,rain,storm,fog');
  if (E.EXIT) for (const tuple of list('EXIT', '')) { // out of a tunnel, a picture every so many metres
    const [w, hour, view] = tuple.split(':'); await p.evaluate(([v, o]) => { window.__live = true; window.__old = false; window.__over = o; __put(__where('tunnelout') - 60, 1, 30); __game.rig.setMode(v); }, [view, { ...KIND[w], hour: Number(hour), flash: 0, strike: 0 }]); await p.waitForTimeout(1500);
    await p.evaluate(() => { __put(__where('tunnelout') - 25, 1, 34); }); await p.waitForTimeout(700); await p.evaluate(() => { window.__live = false; });
    for (let i = 0; i < 8; i++) { const pic = await p.evaluate((n) => { __put(__where('tunnelout') + 28 + n * 11, 1, 34); for (let k = 0; k < 20; k++) __draw(16); const e = __game.renderer.domElement; c2.width = e.width; c2.height = e.height; __draw(0); __x2.drawImage(e, 0, 0); return [c2.toDataURL('image/jpeg', 0.9), __game.pos.z + __game.originZ - __where('tunnelout') - 60, __game.eyes, __game.cover]; }, i).catch((e) => { log(String(e).slice(0, 200)); return null; }); if (!pic) break; writeFileSync(`${out}/exit-${w}-${hour}-${view}-${i}.jpg`, Buffer.from(pic[0].split(',')[1], 'base64')); log('exit', tuple, i, pic.slice(1).map((v) => +v.toFixed(2)).join(' ')); } }
  // Under one street lamp and on to the next in ten steps: how bright our own car, the road beside it and the wall are (L*). weather:hour:place
  for (const t of list('PASS', '')) { const [w, hour, pl] = t.split(':'), o = { ...KIND[w], hour: Number(hour), flash: 0, strike: 0.4 };
    await p.evaluate(([pl, o]) => { window.__live = true; window.__old = false; window.__over = o; __game.rig.setMode('chase'); __put(__where(pl), 1, 30); }, [pl, o]); await p.waitForTimeout(1800); await p.evaluate(() => { window.__live = false; });
    const got = await p.evaluate((pl) => { const g = __game, z0 = Math.floor(__where(pl) / 50) * 50 + 25, e = g.renderer.domElement, out = { old: [], new: [] }, pics = [];
      const grab = () => { __draw(0); __x2.drawImage(e, 0, 0); return __x2.getImageData(0, 0, c2.width, c2.height).data; }; c2.width = e.width; c2.height = e.height;
      for (let k = 0; k < 10; k++) { __put(z0 + k * 5, 1, 42); for (let i = 0; i < 6; i++) __draw(16); grab();
        const zc = g.pos.z + g.originZ, spot = (off, d) => { const q = __spot(off, zc + d, 0); return q ? (Math.round(q[1]) * c2.width + Math.round(q[0])) * 4 : 0; }, roadAt = [-3.2, -9.4].flatMap((off) => [2, 3, 4, 5].map((d) => spot(off, d))), mid = g.sim.road.offsetAt(g.pos.x, zc), hit = [-0.6, -0.3, 0, 0.3, 0.6].flatMap((x) => [[-2.15, 0.6], [-2.15, 0.75], [-2.1, 0.9], [-0.2, 1.32], [0.1, 1.32]].map(([d, h]) => { const q = __spot(mid + x, zc + d, h); return q ? (Math.round(q[1]) * c2.width + Math.round(q[0])) * 4 : 0; }));
        for (const old of [true, false]) { window.__old = old; const d = grab(), L = (i) => __lab(d[i], d[i + 1], d[i + 2])[0], avg = (a) => +(a.reduce((x, i) => x + L(i), 0) / a.length).toFixed(1); const top = hit.map(L).sort((a, b) => a - b); out[old ? 'old' : 'new'].push([Math.round(((zc % 50) + 50) % 50 - 25), avg(hit), +top[Math.floor(top.length * 0.95)].toFixed(1), avg(roadAt)]); if (!old && k % 2 === 0) pics.push(c2.toDataURL('image/jpeg', 0.9)); } }
      return { out, pics }; }, pl);
    log('pass', t, tier, '[metres from the lamp, car mean, car brightest 5 %, road]\n before ' + JSON.stringify(got.out.old) + '\n now    ' + JSON.stringify(got.out.new)); got.pics.forEach((d, i) => writeFileSync(`${out}/pass-${w}-${pl}-${tier}-${i}.jpg`, Buffer.from(d.split(',')[1], 'base64'))); }
  if (E.MENU) { await p.waitForTimeout(3000); await p.evaluate(() => { window.__live = false; }); }
  // name:place:weather:hour:flash[:strike] : driven there for a while in that weather, then one picture, before and after.
  for (const h of list('HERO', '')) { const [nm, pl, w, hour, flash, strike] = h.split(':'), o = { ...KIND[w], hour: Number(hour), flash: 0, strike: Number(strike ?? 0.4) };
    await p.evaluate(([pl, o]) => { window.__live = true; window.__old = false; window.__over = o; __game.rig.setMode('chase'); __put(__where(pl) - 60, 1, 30); }, [pl, o]); await p.waitForTimeout(2200);
    await p.evaluate((pl) => __put(__where(pl), 1, 42), pl); await p.keyboard.down('w'); await p.waitForTimeout(Number(E.DRIVE ?? 1100)); await p.evaluate(() => { window.__live = false; }); await p.keyboard.up('w');
    await p.evaluate(() => { const e = __game.renderer.domElement; c2.width = e.width; c2.height = e.height; });
    for (const old of [true, false]) { const pic = await p.evaluate(([old, o]) => { window.__old = old; window.__over = o; __draw(0); __draw(0); __x2.drawImage(__game.renderer.domElement, 0, 0); return c2.toDataURL('image/jpeg', 0.93); }, [old, { ...o, flash: Number(flash) }]); writeFileSync(`${out}/${nm}${E.TAG ?? ''}-${old ? 'before' : 'after'}.jpg`, Buffer.from(pic.split(',')[1], 'base64')); }
    log('hero', nm, await p.evaluate(() => { const g = __game, z = g.pos.z + g.originZ; return `height ${(g.pos.y - g.sim.road.elevation(z)).toFixed(1)} kmh ${Math.round(g.focusSpeed * 3.6)} crashed ${g.crash.flow.crashed} camera ${g.rig.camera.position.y.toFixed(1)} at ${Math.round(z)} side ${(g.pos.x - g.sim.road.lateral(z)).toFixed(1)}`; })); }
  for (const place of list('PLACES', 'meadow')) {
    if (!E.MENU) await p.evaluate((pl) => { window.__live = true; window.__over = null; __put(__where(pl), 1, 20); }, place);
    await p.waitForTimeout(Number(E.SETTLE ?? 2500));
    if (!E.MENU) { await p.evaluate((pl) => __put(__where(pl), 1, 24), place); await p.waitForTimeout(400); }
    for (const view of list('VIEWS', 'close')) {
      if (!E.MENU) { await p.evaluate((v) => { window.__live = true; __game.rig.setMode(v); }, view); await p.waitForTimeout(700); }
      const cal = await p.evaluate(() => { window.__live = false; return __calibrate(); }); if (E.DBG) log(JSON.stringify(cal));
      for (const w of weathers) {
        if (E.ROLL || view === 'cockpit') { await p.evaluate(([o, n]) => { window.__old = false; window.__over = o; for (let i = 0; i < n; i++) __draw(16); }, [{ ...KIND[w], hour: 13, flash: 0, strike: 0 }, Number(E.ROLL ?? 50)]); const c = await p.evaluate(() => __calibrate()); if (E.DBG) log(w, JSON.stringify(c)); }
        for (const hour of times) for (const old of E.ONLY === 'new' ? [false] : E.ONLY === 'old' ? [true] : [true, false]) {
          const s = await p.evaluate(([o, k, pic]) => __shot(o, k, pic), [old, { ...KIND[w], hour, flash: Number(E.FLASH ?? 0), strike: 0.4 }, E.PICS !== '0']);
          const key = `${place}-${w}-${hour}-${view}-${old ? 'old' : 'new'}`; if (s.pic) writeFileSync(`${out}/${key}.jpg`, Buffer.from(s.pic.split(',')[1], 'base64'));
          rows.push({ place, w, hour, view, tier, old, ...s.r });
        }
      }
    }
    log(place, 'done');
  }
} catch (e) { log('ERROR', String(e.stack).slice(0, 600)); } finally { await b.close(); }
writeFileSync(`${out}/rows.json`, JSON.stringify(rows)); log(rows.length, 'rows');
