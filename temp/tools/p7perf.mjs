// Phase 7: how fast the game draws, per graphics chip and quality level, and what it looks like. Drives solo with the
// throttle held in dense traffic, chase view and cockpit, and reads the game's own timers.
// The weak chip of a laptop with two needs BRAVE_AMD: a copy of the browser in another folder (Windows keeps its choice of
// graphics card per program path).
// Usage: node temp/tools/p7perf.mjs [name] ; GPUS=nvidia,amd TIERS=low,mid,high QUERY='&sky=night-rain' SECONDS=5 SHOTS=1
// EVAL='js': run in the page first, to switch a part off. VIEWS=chase,cockpit
// UNCAPPED=1: no frame limit and no automatic resolution. Then the chip runs at full clock, and 1000 / fps is what a frame
// costs: the numbers to compare before and after a change (paced, a fast card idles and its times look long).
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'now', out = `temp/tools/out/p7/${name}`; mkdirSync(out, { recursive: true });
const base = process.env.BASE ?? 'http://127.0.0.1:5173', seconds = Number(process.env.SECONDS ?? 5), query = process.env.QUERY ?? '';
const gpus = (process.env.GPUS ?? 'nvidia,amd').split(','), tiers = (process.env.TIERS ?? 'low,mid,high').split(',');
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const rows = [], uncapped = process.env.UNCAPPED === '1';
for (const gpu of gpus) {
  const browser = await chromium.launch({ executablePath: gpu === 'amd' ? process.env.BRAVE_AMD : local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: process.env.SHOW !== '1',
    args: ['--use-angle=d3d11', gpu === 'amd' ? '--force_low_power_gpu' : '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--start-maximized',
      '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', ...(uncapped ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : [])] });
  try {
    for (const tier of tiers) {
      const p = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage(); const errors = [];
      p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (e) => { if (e.type() === 'error') errors.push(e.text()); });
      await p.goto(`${base}/?solo&traffic=dense&tier=${tier}${query.includes('seed=') ? '' : '&seed=1'}${query}`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 30000 });
      await p.waitForTimeout(1200); if (process.env.EVAL) await p.evaluate(process.env.EVAL); if (uncapped) await p.evaluate(() => { __game.pacer.shouldRender = () => true; __game.governor.sample = () => false; }); await p.keyboard.down('w');
      // AT=1100,4850: measured at these metres along the road instead of wherever the car has come to.
      const put = (z) => p.evaluate((z) => { const g = __game, r = g.sim.road, turn = Math.atan(r.lateralSlope(z)) / 2, q = r.pointAt(z, -7.05); g.sim.restoreCar({ px: q.x, py: r.elevation(z) + 0.6, pz: q.z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: 25 * Math.sin(2 * turn), vy: 0, vz: 25 * Math.cos(2 * turn), wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset(); }, z);
      for (const at of (process.env.AT ?? '0').split(',').map(Number)) for (const view0 of (process.env.VIEWS ?? 'chase,cockpit').split(',')) {
        const view = at ? `${view0}@${at}` : view0;
        await p.evaluate((v) => __game.rig.setMode(v), view0); if (at) { await put(at); await p.waitForTimeout(1200); } else await p.waitForTimeout(view === 'chase' ? 6000 : 1500);
        const r = await p.evaluate((s) => new Promise((done) => {
          const g = __game, gpuMs = [], cpu = [], gaps = []; let last = 0, end = performance.now() + s * 1000; const frame = g.frame.bind(g); let drew = false;
          g.frame = (t) => { const c = g.frameCalls, a = performance.now(); g.frameCalls = -1; frame(t); drew = g.frameCalls !== -1; if (!drew) { g.frameCalls = c; return; } const b = performance.now(); cpu.push(b - a); if (last) gaps.push(a - last); last = a; gpuMs.push(g.gpuTimer.lastMs); if (b > end) { delete g.frame; const q = (v, f) => { v.sort((x, y) => x - y); return v[Math.min(v.length - 1, Math.floor(v.length * f))] ?? -1; }; done({ fps: 1000 * gaps.length / gaps.reduce((x, y) => x + y, 0), gap99: q(gaps, 0.99), gpu50: q(gpuMs, 0.5), gpu90: q(gpuMs, 0.9), cpu50: q(cpu, 0.5), cpu90: q(cpu, 0.9), calls: g.frameCalls, tris: g.frameTris, scale: g.governor.scale, size: `${g.renderer.domElement.width}x${g.renderer.domElement.height}`, tier: g.tier.name, name: g.gpuName, kmh: Math.round(g.sim.snapshot.speed * 3.6) }); } };
        }), seconds);
        if (process.env.SHOTS !== '0') await p.screenshot({ path: `${out}/${gpu}-${tier}-${view}.jpg`, type: 'jpeg', quality: 88 });
        rows.push({ gpu, tier, view, ...r, errors: errors.length });
        console.log(`${gpu.padEnd(6)} ${tier.padEnd(4)} ${view.padEnd(12)} ${r.fps.toFixed(0).padStart(3)} fps (${(1000 / r.fps).toFixed(1)} ms), worst 1%: ${r.gap99.toFixed(0)} ms | GPU ${r.gpu50.toFixed(1)} / ${r.gpu90.toFixed(1)} ms | CPU ${r.cpu50.toFixed(1)} / ${r.cpu90.toFixed(1)} ms | ${r.calls} draws, ${(r.tris / 1000).toFixed(0)}k triangles | ${r.size} (${r.scale.toFixed(2)}) ${r.tier !== tier ? 'NOW ' + r.tier : ''} ${r.kmh} km/h${errors.length ? ' ERRORS ' + errors[0].slice(0, 200) : ''}`);
      }
      if (tier === tiers[0]) console.log('       ', rows.at(-1).name);
      await p.context().close();
    }
  } catch (e) { console.log('ERROR', gpu, String(e).slice(0, 300)); } finally { await browser.close(); }
}
writeFileSync(`${out}/perf.json`, JSON.stringify(rows, null, 1));
