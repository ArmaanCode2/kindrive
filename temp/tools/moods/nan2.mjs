// Pixels that are no number in the drawn world, with and without the roughness of the paint held between 0 and 1. node nan2.mjs
import { pathToFileURL } from 'node:url'; import { serve } from './serve.mjs';
const [port, stop] = await serve();
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  for (const fix of [false, true]) {
    const p = await (await b.newContext({ viewport: { width: 1600, height: 900 } })).newPage(); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 200)));
    if (fix) await p.route((u) => u.pathname === '/src/render/worldShading.ts', async (r) => { const a = await r.fetch(); let t = await a.text(); if (!t.includes('kdRough = vKdFinish.y')) console.log('not found'); t = t.replace('kdRough = vKdFinish.y', 'kdRough = clamp( vKdFinish.y, 0.0, 1.0 )'); await r.fulfill({ response: a, body: t }); });
    await p.goto('http://127.0.0.1:' + port + '/?solo&tier=high&seed=1&sky=clear-evening&traffic=dense'); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 60000 }); await p.keyboard.down('w'); await p.waitForTimeout(3000);
    console.log(fix ? 'clamped' : 'as it is', JSON.stringify(await p.evaluate(async () => { const g = __game, r = g.renderer, gl = r.getContext(), out = []; gl.getExtension('EXT_color_buffer_float');
      for (let k = 0; k < 40; k++) { await new Promise((q) => requestAnimationFrame(q)); await new Promise((q) => setTimeout(q, 40)); const rt = g.picture.world, fb = r.properties.get(rt).__webglFramebuffer; gl.bindFramebuffer(gl.READ_FRAMEBUFFER, Array.isArray(fb) ? fb[0] : fb); const w = rt.width, h = rt.height, a = new Float32Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, a); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); r.resetState?.(); let bad = 0, inf = 0; for (let i = 0; i < a.length; i += 4) { const s = a[i] + a[i + 1] + a[i + 2]; if (s !== s) bad++; else if (s > 60000) inf++; } out.push([bad, inf]); } return { frames: out.length, withNaN: out.filter((o) => o[0]).length, withInf: out.filter((o) => o[1]).length, list: out.slice(0, 16), err: gl.getError() }; })));
    await p.context().close();
  }
} catch (e) { console.log(String(e).slice(0, 400)); } finally { await b.close(); stop(); process.exit(0); }
