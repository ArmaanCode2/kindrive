// Does every shader of the game compile, on every quality level? Types, tests and the build do not know: a shader that fails draws nothing, and nobody is told but the console.
// Goes through High, Medium and Low, each with its shadows and without, by day, at dusk, at night, in clouds, rain, storm and fog, from outside and from the driver's seat, with a police car, a faded
// car, a crash, the fog of Co-pilot and the change of level with F4. Fails (exit code 1) on any program that is not linked, any error of WebGL, and any error or warning of three.js or the page in the console.
// BASE=http://127.0.0.1:5173 TIERS=high,mid,low node temp/tools/shaders.mjs. CAR=ferrari: with that car instead of the usual one. Needs only the page (npm run dev). The levels run side by side in one browser: about a minute.
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:5173', tiers = (process.env.TIERS ?? 'high,mid,low').split(','), car = process.env.CAR ?? '';
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
/** Every program the page makes, asked once whether it is whole. (Asked at once it would wait for the compiler each time.) */
const listen = () => {
  const P = WebGL2RenderingContext.prototype, link = P.linkProgram, drop = P.deleteProgram, attach = P.attachShader, open = new Map(), parts = new WeakMap();
  P.attachShader = function (p, s) { parts.set(p, [...(parts.get(p) ?? []), s]); return attach.call(this, p, s); };
  P.linkProgram = function (p) { open.set(p, this); return link.call(this, p); };
  P.deleteProgram = function (p) { open.delete(p); return drop.call(this, p); };
  window.__programs = () => {
    const bad = []; let n = 0;
    for (const [p, gl] of open) {
      n++;
      if (gl.getProgramParameter(p, gl.LINK_STATUS)) continue;
      const why = (parts.get(p) ?? []).map((s) => gl.getShaderInfoLog(s) ?? '').concat(gl.getProgramInfoLog(p) ?? '').join(' ').replace(/\s+/g, ' ').trim();
      bad.push(why.slice(0, 260));
    }
    open.clear();
    return { n, bad };
  };
};
const SKY = {
  day: { cloud: 0.18, rain: 0, fog: 0, wet: 0, storm: 0, hour: 13 }, clouds: { cloud: 0.78, rain: 0, fog: 0.12, wet: 0, storm: 0, hour: 11 }, dusk: { cloud: 0.18, rain: 0, fog: 0, wet: 0, storm: 0, hour: 19.2 },
  night: { cloud: 0.18, rain: 0, fog: 0, wet: 0, storm: 0, hour: 23 }, rain: { cloud: 0.92, rain: 0.6, fog: 0.3, wet: 0.9, storm: 0, hour: 23 }, storm: { cloud: 1, rain: 1, fog: 0.42, wet: 1, storm: 1, hour: 15 },
  fog: { cloud: 0.6, rain: 0, fog: 1, wet: 0.25, storm: 0, hour: 23 }, 'fog by day': { cloud: 0.6, rain: 0, fog: 1, wet: 0.25, storm: 0, hour: 9 },
};
let bad = 0, programs = 0;
const said = new Set(), tell = (where, what) => { bad++; if (!said.has(what)) console.log(`BAD  ${where}: ${what}`); said.add(what); };
const began = Date.now();
try {
  await Promise.all(tiers.map(async (tier) => {
    const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage(); let where = `${tier}, load`;
    page.setDefaultTimeout(120000);
    page.on('pageerror', (e) => tell(where, e.message.slice(0, 300)));
    page.on('console', (e) => { if ((e.type() === 'error' || e.type() === 'warning') && !/GPU stall due to ReadPixels|Failed to load resource/.test(e.text())) tell(where, e.text().replace(/\s+/g, ' ').slice(0, 300)); });
    await page.addInitScript(listen);
    await page.goto(`${base}/?${car ? '' : 'solo&'}traffic=dense&tier=${tier}&seed=1&sky=clear-day&internal=540`);
    if (car) { await page.waitForFunction(() => window.__game?.mode === 'menu'); await page.evaluate((id) => { __store.update({ driving: { car: id } }); __app.solo(); }, car); }
    await page.waitForFunction((id) => window.__game?.mode === 'solo' && (!id || __game.carView.carId === id), car);
    await page.evaluate(() => { const g = __game, look = g.lookAtSky; g.governor.sample = () => false; g.lookAtSky = function (...a) { look.apply(this, a); if (window.__sky) Object.assign(this.conditions, window.__sky); }; });
    /** Some pictures of it, then every question. */
    const check = async (name, ms = 350) => {
      where = `${tier}, ${name}`; await page.waitForTimeout(ms); await page.waitForFunction((n) => __game.renderer.info.render.frame > n + 1, check.frames ?? -1, { timeout: 10000 }).catch(() => {});
      const r = await page.evaluate(() => { const p = __programs(), gl = __game.renderer.getContext(), e = []; for (let i = 0; i < 8; i++) { const c = gl.getError(); if (c === 0) break; e.push(c); } return { ...p, e, tier: __game.tier.name, frames: __game.renderer.info.render.frame }; });
      programs += r.n; for (const b of r.bad) tell(where, `a program is not linked: ${b}`); if (r.e.length) tell(where, `WebGL error ${[...new Set(r.e)].join(', ')}`);
      if (r.frames === check.frames) tell(where, 'no picture was drawn'); check.frames = r.frames;
      return r;
    };
    const skies = async (note) => { for (const view of ['chase', 'cockpit']) for (const [n, s] of Object.entries(SKY)) { await page.evaluate(([v, s]) => { __game.rig.setMode(v); window.__sky = { ...s, flash: s.storm, strike: 0.4 }; }, [view, s]); await check(`${n}, ${view === 'chase' ? 'from outside' : "driver's seat"}${note}`, 220); } };
    await check('load', 1500); await skies('');
    // A police car, ours: its paint, lamps, light on the road and in the mirrors.
    await page.evaluate(() => { const g = __game; g.police.prepare(g.renderer); for (const k of ['policeMask', 'policeLights']) Object.defineProperty(g, k, { configurable: true, get: () => 1, set() {} }); });
    for (const [view, sky] of [['chase', 'day'], ['chase', 'rain'], ['cockpit', 'fog'], ['cockpit', 'day']]) { await page.evaluate(([v, s]) => { __game.rig.setMode(v); window.__sky = { ...s, flash: 0, strike: 0 }; }, [view, SKY[sky]]); await check(`police, ${sky}, ${view}`); }
    await page.evaluate(() => { delete __game.policeMask; delete __game.policeLights; __game.policeMask = __game.policeLights = 0; });
    // A car that comes back stands there faded.
    for (const sky of ['day', 'rain']) { await page.evaluate((s) => { __game.rig.setMode('chase'); window.__sky = { ...s, flash: 0, strike: 0 }; __game.carView.setFaded(true); const v = __game.carView, f = v.setFaded; v.setFaded = () => {}; window.__solid = () => { v.setFaded = f; v.setFaded(false); }; }, SKY[sky]); await check(`a faded car, ${sky}`); await page.evaluate(() => __solid()); }
    // The fog in the windows of a blind driver.
    await page.evaluate(async () => { const g = __game, M = await import('/src/render/mist.ts'); g.rig.setMode('cockpit'); g.mist = new M.Mist(g.cockpit); await g.mist.ready(g.renderer); const u = g.mist.update.bind(g.mist); g.mist.update = (_on, _kind, now) => u(true, 'normal', now); g.mist.amount = 1; });
    for (const sky of ['day', 'fog']) { await page.evaluate((s) => { window.__sky = { ...s, flash: 0, strike: 0 }; }, SKY[sky]); await check(`Co-pilot's fog, ${sky}`); }
    await page.evaluate(() => { const g = __game; delete g.mist.update; g.mist.update(false, 'normal', performance.now()); g.mist = null; });
    // A crash: broken glass, sparks, smoke, the driver thrown out, the wreck.
    for (const view of ['cockpit', 'chase']) {
      await page.evaluate((v) => { const g = __game, s = g.sim, r = s.road, z = s.worldZ() + 40, q = r.pointAt(z, -6.225); window.__sky = undefined; g.rig.setMode(v); s.restoreCar({ px: q.x, py: r.elevation(z) + 0.55, pz: z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 30, wx: 0, wy: 0, wz: 0 }); g.debugCrash(); }, view);
      await check(`a crash, ${view}`, 1600); const crashed = await page.evaluate(() => __game.crash.flow.crashed); if (!crashed) console.log(`     (${tier}: this one was no crash, ${view})`);
      await page.keyboard.press('KeyR'); await check('back on the road', 700);
    }
    // Shadows switched off in the settings.
    if (tier !== 'low') { await page.evaluate(() => __game.setShadows(false)); await check('shadows off', 900); await skies(', without shadows'); await page.evaluate(() => __game.setShadows(true)); await check('shadows on again', 900); }
    // F4 once round.
    if (tier === tiers[0]) for (let i = 0; i < 4; i++) { await page.keyboard.press('F4'); const r = await check(`F4, press ${i + 1}`, 900); where = `after F4 to ${r.tier}`; }
    console.log(`${tier}: ${programs} programs so far, ${bad} faults, ${Math.round((Date.now() - began) / 1000)} s`);
    await page.context().close();
  }));
} catch (e) { bad++; console.log('BAD ', String(e.stack ?? e).slice(0, 600)); } finally { await browser.close(); }
console.log(bad === 0 ? `every shader compiles: ${programs} programs, no error, no warning` : `${bad} faults`);
process.exit(bad === 0 ? 0 : 1);
