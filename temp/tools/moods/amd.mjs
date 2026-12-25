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
    for (const [name, port] of [['before', portOld], ['after', portNew], ...(E.WITHOUT ? E.WITHOUT.split(',').map((w) => ['no-' + w, portNew]) : [])]) {
      const p = pages[name] = await (await b.newContext({ viewport: { width: W, height: H } })).newPage(); p.setDefaultTimeout(150000); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 300)));
      const V = { lampon: (t) => t.replace('kdLampColor * kdLampOn( vKdLane, kdHeight, kdN )', 'kdLampColor * ( kdLampAt( vKdLane, kdHeight ) * ( 0.3 + 0.7 * max( kdN.y, 0.0 ) ) )'), burns: (t) => t.replace('float kdBurns( float n ) {', 'float kdBurns( float n ) { return 1.0; }\nfloat kdBurnsOld( float n ) {').replace('float kdBurnsAt( float z ) {', 'float kdBurnsAt( float z ) { return 1.0; }\nfloat kdBurnsAtOld( float z ) {'), streaks: (t) => t.replace('if ( kdLampColor.g > 0.0 && kdFine > 0.0 && kdWet < 0.5 )', 'if ( false )') }[name.slice(3)];
      if (V) await p.route((u) => u.pathname === '/src/render/worldShading.ts', async (r) => { const a = await r.fetch(), t = await a.text(), n = V(t); if (n === t) console.log('NOT FOUND', name); await r.fulfill({ response: a, body: n }); });
      await p.goto(`http://127.0.0.1:${port}/?solo${E.DENSE ? "&traffic=dense" : ""}&tier=${tier}&seed=1&sky=clear-day`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 150000 });
      const gpu = await p.evaluate(async ([z, n]) => {
        const g = __game, F = g.frame, look = g.lookAtSky; window.__T = 0; window.__live = true; g.pacer.shouldRender = () => true; g.governor.sample = () => false;
        g.lookAtSky = function (...a) { look.apply(this, a); if (window.__over) Object.assign(this.conditions, window.__over); };
        g.frame = function (now) { if (window.__live) { window.__T = now; F.call(this, now); } };
        const r = g.sim.road, q = r.pointAt(z, -6.225), turn = Math.atan(r.lateralSlope(z)) / 2; g.sim.restoreCar({ px: q.x, py: r.elevation(z) + 0.55, pz: z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset();
        // Seven cars of players round ours, as in a full room.
        if (n > 0) { const C = g.carView.constructor, ids = ['m8', 'brz', 'porsche', 'swift', 'scorpio', 'fortuner', 'm8'], views = [], V = g.pos.constructor, cam = g.rig.camera;
          for (let i = 0; i < n; i++) { const v = new C(g.carMaterial, true, [0xffffff, 0x2040c0, 0x111111, 0xd0d0d0, 0x208040, 0xe0b020, 0x808890][i], g.fadedMaterial); v.setCar?.(ids[i]); g.ctx.scene.add(v.root); v.setDetail(g.heroLevel); v.at = new V(((i % 3) - 1) * 2.6 + 0.4, 0, 5.2 + Math.floor(i / 3) * 5.4); if (i === 6) v.at.set(-3, 0, 0); views.push(v); }
          const end = g.cabins.end.bind(g.cabins), p = new V(), zero = new V(); g.cabins.end = () => { for (const v of views) { p.copy(v.at).add(g.pos); v.updateRemote(p, g.rot, 0, 20, zero, 0.016); v.setDistance(p.distanceTo(cam.position)); g.cabins.setCar(p, g.rot, v.carId); g.cabins.addGlass(); g.roadLights.car(v.model ?? g.carView.model ?? { lamps: { headX: 0.7, headY: 0.7, headZ: 2.1, tailX: 0.7, tailY: 0.8, tailZ: -2.1 }, length: 4.3 }, p, g.rot, p.distanceTo(cam.position), 1); } end(); }; }
        const gl = g.renderer.getContext();
        // Many pictures of the same moment, the card made to finish them all: what is left is the card's own time when it is the slower one.
        // (The card's own clock: the processor is held back on this computer and shared with others.)
        // (Every time the card tells is taken, once; pictures follow each other without a pause, so that the card keeps its clock.)
        let all_ = [], last_ = -1; Object.defineProperty(g.gpuTimer, 'lastMs', { get: () => last_, set: (v) => { last_ = v; all_.push(v); } });
        window.__run = async (n) => { for (let i = 0; i < 12; i++) F.call(g, window.__T); gl.flush(); for (let k = 0; k < 60 && g.gpuTimer.pending.length > 0; k++) { await new Promise((r) => setTimeout(r, 8)); g.gpuTimer.poll(); } all_ = []; for (let i = 0; i < n; i++) { F.call(g, window.__T); if (i % 6 === 5) { gl.flush(); for (let k = 0; k < 100 && g.gpuTimer.pending.length > 0; k++) { await new Promise((r) => setTimeout(r, 2)); g.gpuTimer.poll(); } } } for (let k = 0; k < 60 && g.gpuTimer.pending.length > 0; k++) { await new Promise((r) => setTimeout(r, 8)); g.gpuTimer.poll(); } const got = all_.slice(3).sort((x, y) => x - y); return got.length ? got[got.length >> 1] : NaN; };
        return g.gpuName ?? '';
      }, [Number(E.AT ?? 900), Number(E.CARS ?? 0)]);
      if (name === 'before') console.log(tier, gpu, await p.evaluate(() => { const gl = __game.renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); return x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : '?'; }));
      await p.waitForTimeout(2500);
    }
    for (const c of (E.CASES ?? 'clear:18.9:chase,clear:13:chase,rain:23:chase,clear:18.9:cockpit').split(',')) {
      const [w, hour, view] = c.split(':'), got = Object.fromEntries(Object.keys(pages).map((n) => [n, []]));
      for (const p of Object.values(pages)) { await p.evaluate(([v, o]) => { window.__live = true; window.__over = o; __game.rig.setMode(v); }, [view, { ...KIND[w], hour: Number(hour), flash: 0, strike: 0 }]); await p.waitForTimeout(500); await p.evaluate(() => { window.__live = false; }); }
      for (let round = 0; round < Number(E.ROUNDS ?? 9); round++) for (const name of round % 2 ? Object.keys(pages).reverse() : Object.keys(pages)) got[name].push(await pages[name].evaluate((n) => window.__run(n), 30));
      const pair = (n) => { const q = got[n].slice(1).map((v, i) => v / got.before[i + 1]).sort((x, y) => x - y); return ((q[q.length >> 1] - 1) * 100).toFixed(1); }; console.log('   round by round against main:', Object.keys(pages).slice(1).map((n) => `${n} ${pair(n)} %`).join('  '), '|', got.before.map((v) => v.toFixed(2)).join(' '), '|', got.after.map((v) => v.toFixed(2)).join(' ')); const mid = (a) => [...a.slice(1)].sort((x, y) => x - y)[(a.length - 1) >> 1], lo = (a) => Math.min(...a.slice(1)); console.log(tier, c.padEnd(20), `before ${mid(got.before).toFixed(3)} ms (best ${lo(got.before).toFixed(3)})  after ${mid(got.after).toFixed(3)} ms (best ${lo(got.after).toFixed(3)})  +${((mid(got.after) / mid(got.before) - 1) * 100).toFixed(1)} % (best +${((lo(got.after) / lo(got.before) - 1) * 100).toFixed(1)} %)`); for (const n of Object.keys(pages).slice(2)) console.log('     ', n.padEnd(14), mid(got[n]).toFixed(3), `against main +${((mid(got[n]) / mid(got.before) - 1) * 100).toFixed(1)} % (best +${((lo(got[n]) / lo(got.before) - 1) * 100).toFixed(1)} %)`); if (E.SHOT) for (const [name, p] of Object.entries(pages)) await p.screenshot({ path: `temp/tools/out/moods/perf-${tier}-${w}-${view}-${name}.jpg`, type: 'jpeg', quality: 85 });
    }
    for (const p of Object.values(pages)) await p.context().close();
  }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 500)); } finally { await b.close(); stopNew(); stopOld(); process.exit(0); }
