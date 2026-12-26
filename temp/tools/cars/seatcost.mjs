// The card's time per picture from the driver's seat, car by car, alone on the road: the dear pictures are those in which a mirror is drawn anew.
// BASE=http://127.0.0.1:5173 TIER=mid CARS=brz,ferrari node temp/tools/cars/seatcost.mjs (about 10 s a car)
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:5173', tier = process.env.TIER ?? 'mid', cars = (process.env.CARS ?? 'brz,ferrari').split(',');
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-frame-rate-limit', '--disable-gpu-vsync'] });
try {
  for (const car of cars) {
    const c = await browser.newContext({ viewport: { width: 1920, height: 1080 } }), p = await c.newPage(); p.setDefaultTimeout(30000); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 200)));
    await p.goto(`${base}/?tier=${tier}&seed=7&sky=clear-day`); await p.waitForFunction(() => window.__game?.mode === 'menu');
    await p.evaluate((id) => __store.update({ graphics: { fpsCap: 0 }, driving: { car: id } }), car); await p.getByRole('button', { name: 'Solo drive' }).click(); await p.waitForFunction(() => __game.mode === 'solo');
    await p.waitForTimeout(3500); await p.evaluate(() => __game.rig.setMode('cockpit')); await p.waitForTimeout(1200);
    const r = await p.evaluate((s) => new Promise((ok) => {
      const g = __game, all = [], frame = g.frame.bind(g), update = g.mirror.update.bind(g.mirror), end = performance.now() + s * 1000; let drew = 0, frames = 0, last = -1;
      g.mirror.update = (...a) => { const x = update(...a); if (x) drew++; return x; };
      g.frame = (t) => {
        frame(t); frames++; const ms = g.gpuTimer.lastMs ?? g.gpuTimer.ms; if (ms > 0 && ms !== last) { all.push(ms); last = ms; }
        if (performance.now() > end) { g.frame = frame; g.mirror.update = update; all.sort((a, b) => a - b); const q = (k) => +(all[Math.floor(all.length * k)] ?? 0).toFixed(2); ok({ car: g.carView.carId, q10: q(0.1), q50: q(0.5), q75: q(0.75), q90: q(0.9), q97: q(0.97), frames, mirrors: drew, measured: all.length }); }
      };
    }), 4);
    console.log(tier, JSON.stringify(r)); await c.close();
  }
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 500)); } finally { await browser.close(); }
