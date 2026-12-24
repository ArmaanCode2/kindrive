// Does the water shimmer as the camera moves? Pictures a hair apart at several distances, with and without beads. TIER SKY CAR
import { pathToFileURL } from 'node:url'; import { writeFileSync, mkdirSync } from 'node:fs';
const env = process.env, local = env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, out = 'temp/tools/out/shimmer'; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 300)));
  await p.goto(`http://127.0.0.1:5323/?solo&tier=${env.TIER ?? 'high'}&sky=${env.SKY ?? 'rain-night'}&seed=1`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 60000 }); await p.waitForFunction(() => !/Getting the road ready/.test(document.body.innerText), null, { timeout: 60000 }); await p.waitForTimeout(2500);
  await p.addStyleTag({ content: '#hud, .settings-gear, #ui { display: none !important }' });
  await p.evaluate(() => { const g = __game, c = g.rig.camera, V = c.position.constructor, up = g.rig.update.bind(g.rig); g.rig.update = (...a) => { const r = up(...a), [deg, h, d] = window.__cam ?? [180, 1.5, 5], t = deg * Math.PI / 180; c.position.copy(new V(Math.sin(t) * d, h - 0.57, Math.cos(t) * d).applyQuaternion(g.rot).add(g.pos)); c.lookAt(new V(0, 0.2, 0).applyQuaternion(g.rot).add(g.pos)); c.fov = 55; c.updateProjectionMatrix(); c.updateMatrixWorld(); return r; }; g.rain.update = () => {}; g.rain.mesh && (g.rain.mesh.visible = false); const s = g.paintWater.show.bind(g.paintWater); g.paintWater.water = 0.85; g.paintWater.runs = 0; g.paintWater.wind = 0; g.paintWater.update = () => {}; window.__on = true; g.paintWater.show = (f) => s(window.__on ? f : 0); });
  for (const d of [3, 5, 8, 12, 16, 20]) for (const on of [1, 0]) for (let k = 0; k < 5; k++) {
    await p.evaluate(([d, on, k]) => { window.__on = !!on; window.__cam = [165 + k * 0.06, 1.0 + d * 0.12, d * (1 + k * 0.0012)]; }, [d, on, k]); await p.waitForTimeout(120);
    const w = Math.round(3.0 / (2 * d * Math.tan(27.5 * Math.PI / 180)) * 720 / 2); writeFileSync(`${out}/${d}-${on}-${k}.png`, await p.screenshot({ clip: { x: Math.max(0, 640 - w), y: Math.max(0, 360 - Math.round(w * 0.45)), width: Math.min(1280, 2 * w), height: Math.min(720, Math.round(w * 0.9)) } }));
  }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 500)); } finally { await b.close(); }
