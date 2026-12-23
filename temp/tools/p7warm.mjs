// Phase 7: nothing may be compiled during a drive. Starts dry by day, then goes through every weather and hour, both views, skids, a
// lower render scale and a crash, and compares the number of shader programs with the one after loading. Also the longest frame per step.
// Usage: node temp/tools/p7warm.mjs; TIERS=low,mid,high GPU=nvidia|amd
// Runs without a window; SHOW=1 shows it.
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:5173', amd = process.env.GPU === 'amd';
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: amd ? process.env.BRAVE_AMD : local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: process.env.SHOW !== '1', args: ['--use-angle=d3d11', ...(amd ? ['--force_low_power_gpu'] : []), '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
let bad = 0;
try {
  for (const tier of (process.env.TIERS ?? 'low,mid,high').split(',')) {
    const p = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage(); const errors = [];
    p.on('pageerror', (e) => errors.push(e.message.slice(0, 300))); p.on('console', (e) => { if (e.type() === 'error') errors.push(e.text().slice(0, 300)); });
    await p.goto(`${base}/?solo&traffic=normal&tier=${tier}&seed=1&sky=clear-day`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 30000 });
    await p.waitForTimeout(1200);
    const start = await p.evaluate(() => { const g = __game; window.__names = new Set(g.renderer.info.programs.map((x) => x.cacheKey)); window.__long = 0; let last = performance.now(); const tick = (t) => { window.__long = Math.max(window.__long, t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick); return g.renderer.info.programs.length; });
    const log = [];
    const step = async (name, js, ms) => {
      await p.evaluate(() => { window.__long = 0; }); await p.evaluate(js); await p.waitForTimeout(ms);
      const r = await p.evaluate(() => { const fresh = __game.renderer.info.programs.filter((x) => !window.__names.has(x.cacheKey)); fresh.forEach((x) => window.__names.add(x.cacheKey)); return { fresh: fresh.map((x) => `${x.name}/${x.cacheKey.slice(0, 60).replace(/\s+/g, ' ')}`), long: Math.round(window.__long) }; });
      if (r.fresh.length) { bad++; log.push(`${name}: ${r.fresh.length} NEW ${r.fresh.join(' | ')}`); }
      if (r.long > 60) log.push(`${name}: longest frame ${r.long} ms`);
    };
    const sky = (w, t) => `(() => { const g = __game; g.debugSky = { weather: '${w}', time: '${t}' }; g.sim.sky = g.debugSky; })()`;
    await p.keyboard.down('w');
    for (const [w, t] of [['rain', 'day'], ['storm', 'night'], ['fog', 'evening'], ['clear', 'night'], ['cloudy', 'morning']]) for (const v of ['chase', 'cockpit']) await step(`${w}-${t} ${v}`, sky(w, t) + `; __game.rig.setMode('${v}')`, 700);
    // Every country along the road (P7C).
    const put = (z) => `(() => { const z = ${z}, g = __game, r = g.sim.road, turn = Math.atan(r.lateralSlope(z)) / 2, q = r.pointAt(z, -7.05); g.sim.restoreCar({ px: q.x, py: r.elevation(z) + 0.6, pz: q.z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: 25 * Math.sin(2 * turn), vy: 0, vz: 25 * Math.cos(2 * turn), wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset(); })()`;
    for (const z of [1000, 2200, 3400, 4700]) await step(`country at ${z}`, put(z), 1200);
    await p.keyboard.down(' '); await p.keyboard.down('a'); await step('handbrake slide', `__game.rig.setMode('chase')`, 1500); await p.keyboard.up(' '); await p.keyboard.up('a');
    // A slow PC: the game lowers the level by itself in the middle of the drive.
    for (const next of { low: [], mid: ['low'], high: ['mid', 'low'] }[tier]) await step(`level down to ${next}`, `__game.applyTierWith('${next}', 'auto', false, true)`, 900);
    await step('lower render scale', `(() => { const g = __game; g.governor.scale = 0.7; g.resize(g.viewport.width, g.viewport.height); })()`, 700);
    await p.keyboard.down('d'); await step('into the barrier', '0', 6000);
    console.log(`${tier}: ${start} programs after loading; ${log.length ? log.join('\n   ') : 'nothing new, no long frame'}${errors.length ? '\n   ERRORS ' + errors.slice(0, 3).join(' | ') : ''}`);
    await p.context().close();
  }
} catch (e) { console.log('ERROR', String(e).slice(0, 500)); bad++; } finally { console.log(bad ? `${bad} problems` : 'ok'); await browser.close(); }
