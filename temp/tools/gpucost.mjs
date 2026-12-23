// What the graphics card needs for a frame, and what the shadows under the cars are of it: node temp/tools/gpucost.mjs; TIER=high SKY=clear-night CAR=sports. Medians of about 4 s each, on this PC's card, without a window.
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
try {
  const p = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  await p.goto(`http://127.0.0.1:5173/?solo&traffic=dense&tier=${process.env.TIER ?? 'high'}&seed=1&sky=${process.env.SKY ?? 'clear-night'}`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 30000 });
  await p.evaluate((car) => __store.update({ driving: { car } }), process.env.CAR ?? 'sports'); await p.waitForTimeout(4000);
  const run = (ms) => p.evaluate(async (ms) => { const g = [], end = performance.now() + ms; while (performance.now() < end) { await new Promise((r) => setTimeout(r, 40)); g.push(__game.gpuTimer.lastMs); } g.sort((a, b) => a - b); return `median ${g[g.length >> 1].toFixed(2)} ms, 9 of 10 under ${g[Math.floor(g.length * 0.9)].toFixed(2)}`; }, ms);
  const under = (on) => p.evaluate((on) => { const s = __game.trafficView.shadows; s.off ??= s.end.bind(s); s.end = on ? s.off : () => { s.off(); s.mesh.visible = false; }; }, on);
  for (const on of [true, false, true, false]) { await under(on); await p.waitForTimeout(300); console.log(on ? 'with   ' : 'without', await run(4000)); }
  console.log(await p.evaluate(() => `${__game.tier.name}, ${__game.frameCalls} draws, ${__game.trafficView.shadows.count} cars with a shadow, ${Math.round(__game.perfStats.fps)} fps, card: ${(() => { const c = __game.renderer.getContext(), e = c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; })()}`));
} catch (e) { console.log('ERROR', String(e).slice(0, 400)); } finally { await browser.close(); }
