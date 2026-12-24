// What a picture costs on the graphics card before and after: the same frozen moment on two page servers, in turns. node amd.mjs ; GPU=amd|nvidia TIERS=low CASES=clear:18.9:chase,...
import { pathToFileURL } from 'node:url'; import { serve } from './serve.mjs';
const [portNew, stopNew] = await serve(), [portOld, stopOld] = await serve(true);
const E = process.env, local = E.LOCALAPPDATA, amd = (E.GPU ?? 'amd') === 'amd', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const exe = amd ? E.BRAVE_AMD : local + '/BraveSoftware/Brave-Browser/Application/brave.exe', [W, H] = (E.SIZE ?? '1280x720').split('x').map(Number);
const KIND = { clear: { cloud: 0.18, rain: 0, fog: 0, wet: 0, storm: 0 }, rain: { cloud: 0.92, rain: 0.5, fog: 0.3, wet: 0.8, storm: 0 }, storm: { cloud: 1, rain: 1, fog: 0.42, wet: 1, storm: 1 }, fog: { cloud: 0.6, rain: 0, fog: 1, wet: 0.25, storm: 0 } };
const b = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=d3d11', amd ? '--force_low_power_gpu' : '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--disable-features=CalculateNativeWinOcclusion', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
try {
  for (const tier of (E.TIERS ?? 'low').split(',')) {
    const pages = {};
    for (const [name, port] of [['before', portOld], ['after', portNew]]) {
      const p = pages[name] = await (await b.newContext({ viewport: { width: W, height: H } })).newPage(); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 300)));
      await p.goto(`http://127.0.0.1:${port}/?solo&tier=${tier}&seed=1&sky=clear-day`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 60000 });
      const gpu = await p.evaluate(async (z) => {
        const g = __game, F = g.frame, look = g.lookAtSky; window.__T = 0; window.__live = true; g.pacer.shouldRender = () => true; g.governor.sample = () => false;
        g.lookAtSky = function (...a) { look.apply(this, a); if (window.__over) Object.assign(this.conditions, window.__over); };
        g.frame = function (now) { if (window.__live) { window.__T = now; F.call(this, now); } };
        const r = g.sim.road, q = r.pointAt(z, -6.225), turn = Math.atan(r.lateralSlope(z)) / 2; g.sim.restoreCar({ px: q.x, py: r.elevation(z) + 0.55, pz: z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset();
        const gl = g.renderer.getContext();
        // Many pictures of the same moment, the card made to finish them all: what is left is the card's own time when it is the slower one.
        // (The card's own clock: the processor is held back on this computer and shared with others.)
        window.__run = async (n) => { const got = []; for (let i = 0; i < n + 6; i++) { F.call(g, window.__T); gl.flush(); await new Promise((r) => setTimeout(r, 0)); if (i >= 6) got.push(g.gpuTimer.lastMs); } got.sort((x, y) => x - y); return got[got.length >> 1]; };
        return g.gpuName ?? '';
      }, Number(E.AT ?? 900));
      if (name === 'before') console.log(tier, gpu, await p.evaluate(() => { const gl = __game.renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); return x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : '?'; }));
      await p.waitForTimeout(2500);
    }
    for (const c of (E.CASES ?? 'clear:18.9:chase,clear:13:chase,rain:23:chase,clear:18.9:cockpit').split(',')) {
      const [w, hour, view] = c.split(':'), got = { before: [], after: [] };
      for (const p of Object.values(pages)) { await p.evaluate(([v, o]) => { window.__live = true; window.__over = o; __game.rig.setMode(v); }, [view, { ...KIND[w], hour: Number(hour), flash: 0, strike: 0 }]); await p.waitForTimeout(500); await p.evaluate(() => { window.__live = false; }); }
      for (let round = 0; round < 9; round++) for (const name of round % 2 ? ['after', 'before'] : ['before', 'after']) got[name].push(await pages[name].evaluate((n) => window.__run(n), 30));
      const mid = (a) => [...a.slice(1)].sort((x, y) => x - y)[4], lo = (a) => Math.min(...a.slice(1)); console.log(tier, c.padEnd(20), `before ${mid(got.before).toFixed(3)} ms (best ${lo(got.before).toFixed(3)})  after ${mid(got.after).toFixed(3)} ms (best ${lo(got.after).toFixed(3)})`);
    }
    for (const p of Object.values(pages)) await p.context().close();
  }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 500)); } finally { await b.close(); stopNew(); stopOld(); process.exit(0); }
