// Phase 7: the way of a new visitor, with nothing forced: loading, the check of the graphics card in the hardest sky, the menu, a solo run.
// Runs without a window; SHOW=1 shows it. Usage: node temp/tools/p7auto.mjs; GPUS=nvidia,amd BASE=url (amd needs BRAVE_AMD, see p7perf.mjs)
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:5173', out = 'temp/tools/out/p7/auto'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
for (const gpu of (process.env.GPUS ?? 'nvidia,amd').split(',')) {
  const browser = await chromium.launch({ executablePath: gpu === 'amd' ? process.env.BRAVE_AMD : local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: process.env.SHOW !== '1',
    args: ['--use-angle=d3d11', gpu === 'amd' ? '--force_low_power_gpu' : '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
  const errors = [];
  try {
    const p = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage(), t0 = Date.now();
    p.on('pageerror', (e) => errors.push(e.message.slice(0, 300))); p.on('console', (e) => { if (e.type() === 'error' || /THREE|shader/i.test(e.text())) errors.push(e.text().slice(0, 300)); });
    await p.goto(base + '/'); await p.waitForFunction(() => window.__game?.mode === 'menu', null, { timeout: 30000 }); const menu = Date.now() - t0;
    const first = await p.evaluate(() => __game.tier.name);
    await p.waitForFunction(() => !__game.benchmark, null, { timeout: 30000 }); const checked = Date.now() - t0; await p.waitForTimeout(400);
    const level = await p.evaluate(() => ({ name: __game.gpuName.slice(0, 60), tier: __game.tier.name, source: __game.tierSource, programs: __game.renderer.info.programs.length }));
    await p.screenshot({ path: `${out}/${gpu}-menu.jpg`, type: 'jpeg', quality: 85 });
    await p.getByRole('button', { name: 'Solo drive' }).click(); await p.waitForFunction(() => __game.mode === 'solo'); await p.keyboard.down('w'); await p.waitForTimeout(12000);
    const run = await p.evaluate(() => ({ kmh: Math.round(__game.sim.snapshot.speed * 3.6), fps: Math.round(__game.perfStats.fps), tier: __game.tier.name, scale: __game.governor.scale, programs: __game.renderer.info.programs.length, sky: `cloud ${__game.conditions.cloud.toFixed(1)} rain ${__game.conditions.rain.toFixed(1)} hour ${__game.conditions.hour.toFixed(1)}` }));
    await p.screenshot({ path: `${out}/${gpu}-solo.jpg`, type: 'jpeg', quality: 85 });
    console.log(`${gpu} (${level.name}): menu after ${menu} ms, check done after ${checked} ms, first guess ${first}, level ${level.tier} (${level.source})`);
    console.log(`   solo: ${run.kmh} km/h, ${run.fps} fps, ${run.tier}, scale ${run.scale.toFixed(2)}, ${run.sky}, new programs ${run.programs - level.programs}`);
  } catch (e) { console.log('ERROR', gpu, String(e).slice(0, 400)); } finally { console.log('   errors:', errors.length ? errors.slice(0, 3) : 'none'); await browser.close(); }
}
