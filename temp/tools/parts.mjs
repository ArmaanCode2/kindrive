// What each part of the picture costs: one page, one place, parts switched off in turn, twice round. GPU=amd|nvidia TIER= SKY= AT= VIEW= node temp/tools/parts.mjs
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, amd = process.env.GPU === 'amd', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: amd ? process.env.BRAVE_AMD : local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', amd ? '--force_low_power_gpu' : '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--disable-frame-rate-limit', '--disable-gpu-vsync', '--disable-renderer-backgrounding'] });
try {
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 } })).newPage(); p.on('pageerror', (e) => console.log(e.message));
  await p.goto(`http://127.0.0.1:5173/?solo&traffic=dense&tier=${process.env.TIER ?? 'mid'}&seed=1&sky=${process.env.SKY ?? 'storm-night'}`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 30000 }); await p.waitForTimeout(1500);
  const rows = await p.evaluate(async ([z, view, only]) => {
    const g = __game, r = g.sim.road, q = r.pointAt(z, -12.35), turn = Math.atan(r.lateralSlope(z)) / 2; g.pacer.shouldRender = () => true; g.governor.sample = () => false; g.rig.setMode(view);
    const hold = () => { g.sim.restoreCar({ px: q.x, py: r.elevation(z) + 0.6, pz: z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 }); }; hold(); g.afterRestart();
    const u = g.ctx.sky.mesh.material.uniforms, off = new Set(), wrap = (k, zero) => { const o = u[k]; let v = o.value; Object.defineProperty(o, 'value', { get: () => (off.has(k) ? zero : v), set: (x) => { v = x; } }); }; wrap('kdAirLit', 0); wrap('kdFine', 0);
    const ps = g.chunks.plantShadows.mesh, sun = g.picture.sun; let sz = 0; Object.defineProperty(sun, 'z', { get: () => (off.has('shafts') ? 0 : sz), set: (x) => { sz = x; } });
    const measure = (s) => new Promise((done) => { const a = [], end = performance.now() + s * 1000; let last = 0; const f = (t) => { if (last) a.push(t - last); last = t; if (performance.now() < end) requestAnimationFrame(f); else { a.sort((x, y) => x - y); done([a[a.length >> 1], g.gpuTimer.lastMs]); } }; requestAnimationFrame(f); });
    const cases = { all: [], 'no air light': ['kdAirLit'], 'no fine': ['kdFine'], 'no plant shadows': ['plants'], 'no shafts': ['shafts'], none: ['kdAirLit', 'kdFine', 'plants', 'shafts'] }, sum = {};
    for (let round = 0; round < 3; round++) for (const [name, list] of Object.entries(cases)) { if (only && !only.includes(name)) continue; off.clear(); for (const k of list) off.add(k); g.chunks.plantShadows.shown = !off.has('plants'); ps.visible = !off.has('plants'); hold(); await measure(0.3); const [ms, gpu] = await measure(1.0); (sum[name] ??= []).push(ms); }
    return Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, v.map((x) => x.toFixed(1)).join(' / ')]));
  }, [Number(process.env.AT ?? 3900), process.env.VIEW ?? 'chase', process.env.ONLY?.split(',')]);
  console.log(process.env.GPU ?? 'nvidia', process.env.TIER ?? 'mid', process.env.SKY ?? 'storm-night', process.env.VIEW ?? 'chase', JSON.stringify(rows, null, 1));
} catch (e) { console.log(String(e).slice(0, 500)); } finally { await b.close(); }
