// What the number plates cost: draws, time on the graphics card with all sixteen in the picture right before the camera, and what a new name costs. PORT=5173 TIERS=high,low node temp/tools/platescost.mjs
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', process.env.GPU === 'low' ? '--force_low_power_gpu' : '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
try {
  for (const tier of (process.env.TIERS ?? 'high,low').split(',')) {
    const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 } })).newPage(); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 300)));
    await p.goto(`http://127.0.0.1:${process.env.PORT ?? 5173}/?solo&seed=1&internal=1080&tier=${tier}&sky=${process.env.SKY ?? 'clear-night'}`, { timeout: 90000 }); await p.waitForFunction(() => window.__game?.mode === 'solo' && __game.plates && !/Getting the road ready/.test(document.body.innerText), null, { timeout: 90000 }); await p.waitForTimeout(1500);
    console.log(tier, JSON.stringify(await p.evaluate(async () => {
      const g = __game, pl = g.plates, end = pl.end.bind(pl), V = g.pos.constructor, frame = () => new Promise((r) => requestAnimationFrame(r)); let mode = 1;
      // `mode` 0: none, 1: those of our car, 2: of eight cars, side by side a few metres before the camera.
      pl.end = () => { if (mode === 0) pl.begin(); else if (mode === 2) { const v = g.carView, away = new V(), at = v.bodyPos.clone(); for (let k = 1; k < 8; k++) { v.bodyPos.copy(at).add(away.set(((k % 4) - 1.5) * 0.7, Math.floor(k / 4) * 0.35 + 0.1, 0).applyQuaternion(v.bodyRot)); pl.car(k, v, 0.5, 0); } v.bodyPos.copy(at); } end(); };
      const med = (a) => a.sort((x, y) => x - y)[a.length >> 1], sums = [[], [], []], draws = [];
      for (let round = 0; round < 12; round++) for (const w of [0, 1, 2]) { mode = w; for (let i = 0; i < 8; i++) await frame(); const a = []; for (let i = 0; i < 22; i++) { await frame(); a.push(g.gpuTimer.lastMs); } sums[w].push(med(a)); draws[w] = g.frameCalls; }
      mode = 1; const name = []; for (let i = 0; i < 12; i++) { for (let k = 0; k < 6; k++) await frame(); const t = performance.now(); g.ownName = `Player ${i}`; pl.picture.name(0, g.ownName); const painted = performance.now() - t; g.renderer.initTexture(pl.picture.texture); name.push([painted, performance.now() - t - painted]); }
      const gl = g.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info');
      return { gpuMs: { none: +med(sums[0]).toFixed(3), own: +med(sums[1]).toFixed(3), eightCars: +med(sums[2]).toFixed(3) }, draws, newNameMs: { paint: +med(name.map((x) => x[0])).toFixed(2), upload: +med(name.map((x) => x[1])).toFixed(2) }, triangles: pl.mesh.geometry.index.count / 3, rows: g.picture.rows, card: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL).slice(0, 60) : '?' };
    })));
    await p.context().close();
  }
} catch (e) { console.log('ERROR', String(e.stack ?? e).slice(0, 500)); } finally { await b.close(); }
