// What a picture costs at several places of one road, uncapped, each measured three times in turn. GPU=amd|nvidia TIER= SKY= RUN=1 AT=1000,2600 BASE= node temp/tools/places.mjs
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, amd = process.env.GPU === 'amd', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: amd ? process.env.BRAVE_AMD : local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', amd ? '--force_low_power_gpu' : '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--disable-frame-rate-limit', '--disable-gpu-vsync', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
try {
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 } })).newPage(); p.on('pageerror', (e) => console.log(e.message));
  await p.goto(`${process.env.BASE ?? 'http://127.0.0.1:5174'}/?solo&traffic=dense&tier=${process.env.TIER ?? 'low'}&seed=1&sky=${process.env.SKY ?? 'clear-day'}`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 30000 });
  const rows = await p.evaluate(async ([run, places]) => {
    const g = __game; if (g.sim.takeRoad(run)) g.newRoad(); const r = g.sim.road; g.pacer.shouldRender = () => true; g.governor.sample = () => false;
    const put = (z) => { const q = r.pointAt(z, -12.35), turn = Math.atan(r.lateralSlope(z)) / 2; g.sim.restoreCar({ px: q.x, py: r.elevation(z) + 0.6, pz: q.z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset(); };
    const measure = (s) => new Promise((done) => { const a = [], end = performance.now() + s * 1000; let last = 0; const f = (t) => { if (last) a.push(t - last); last = t; if (performance.now() < end) requestAnimationFrame(f); else { a.sort((x, y) => x - y); done([a[a.length >> 1], a[Math.floor(a.length * 0.95)], g.frameCalls]); } }; requestAnimationFrame(f); });
    const sum = Object.fromEntries(places.map((z) => [z, []]));
    for (let round = 0; round < 3; round++) for (const z of places) { put(z); await measure(0.7); sum[z].push(await measure(1.5)); }
    return Object.entries(sum).map(([z, v]) => `${z}: median ${v.map((x) => x[0].toFixed(1)).join(' / ')} ms, p95 ${v.map((x) => x[1].toFixed(1)).join(' / ')}, ${v[0][2]} draws`);
  }, [Number(process.env.RUN ?? 1), (process.env.AT ?? '1000,2600,3650,4300,4540').split(',').map(Number)]);
  console.log(process.env.GPU ?? 'nvidia', process.env.TIER ?? 'low', process.env.SKY ?? 'clear-day'); console.log(rows.join('\n'));
} catch (e) { console.log(String(e).slice(0, 500)); } finally { await b.close(); }
