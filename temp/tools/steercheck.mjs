// The steering sensitivity in the game itself, with real key presses and a made-up gamepad: how far the car goes to the side in 0.7 s, at each setting, and that the setting is still there after a reload.
// BASE=http://127.0.0.1:5173 CAR=brz KMH=140 node temp/tools/steercheck.mjs
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:5173', car = process.env.CAR ?? 'brz', kmh = Number(process.env.KMH ?? 140);
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, errors = new Set();
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
let bad = 0;
try {
  const p = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage(); p.setDefaultTimeout(40000); p.on('pageerror', (e) => errors.add(e.message.slice(0, 300)));
  await p.addInitScript(() => { window.__stick = 0; const real = navigator.getGamepads.bind(navigator); navigator.getGamepads = () => (window.__stick === 0 ? real() : [{ connected: true, mapping: 'standard', id: 'made up', index: 0, axes: [window.__stick, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false })), timestamp: performance.now() }]); });
  await p.goto(`${base}/?tier=low&sky=clear-day&seed=7`); const ready = () => p.waitForFunction(() => window.__game?.mode === 'menu' && !document.body.innerText.includes('Getting the road ready')); await ready();
  // The slider itself, up to its end.
  await p.locator('.settings-gear').click(); await p.getByRole('tab', { name: 'Controls' }).click(); const slider = p.getByLabel('Steering sensitivity'); await slider.focus(); await p.keyboard.press('End');
  const top = await p.evaluate(() => __store.get().controls.steeringSensitivity); console.log(`slider at its end: ${await slider.getAttribute('aria-valuetext')}, saved ${top}`); if (top !== 2) bad++; await p.keyboard.press('Escape');
  await p.reload(); await ready(); const kept = await p.evaluate(() => __store.get().controls.steeringSensitivity); console.log(`after a reload: ${kept}`); if (kept !== 2) bad++;
  await p.keyboard.down('w'); // (a drive alone waits for the gas)
  for (const how of ['key', 'stick']) {
    let before = 0;
    for (const s of [0.5, 1, 1.5, 2]) {
      const moved = [];
      for (const side of [1, -1]) {
        await p.evaluate(([car, s]) => { __store.update({ driving: { car }, traffic: 'calm', controls: { steeringSensitivity: s } }); __app.solo(); }, [car, s]); await p.waitForFunction((id) => __game.mode === 'solo' && __game.sim.car.id === id && !__game.sim.clockFrozen && __game.sim.runTime > 0.2, car);
        await p.evaluate((v) => { const c = __game.sim.car, q = c.body.rotation(), a = 2 * Math.atan2(q.y, q.w); c.body.setLinvel({ x: v * Math.sin(a), y: 0, z: v * Math.cos(a) }, true); c.syncWheels(); }, kmh / 3.6); await p.waitForTimeout(150);
        // Measured in steps of the simulation, across the way it was going.
        const steps = p.evaluate(() => new Promise((done) => { const sim = __game.sim, step = sim.step.bind(sim), at = () => { const c = sim.snapshot.carCurr; return [c.x, c.z + sim.snapshot.originZ]; }, v = sim.car.body.linvel(), l = Math.hypot(v.x, v.z); let n = 0, from = null; sim.step = (i) => { step(i); if (from === null && i.steer !== 0) from = at(); if (from !== null && ++n === 42) { const [x, z] = at(); sim.step = step; done(((x - from[0]) * v.z - (z - from[1]) * v.x) / l); } }; }));
        if (how === 'key') { await p.keyboard.down(side > 0 ? 'a' : 'd'); moved.push(Math.abs(await steps)); await p.keyboard.up(side > 0 ? 'a' : 'd'); } else { await p.evaluate((x) => { window.__stick = x; }, -side); moved.push(Math.abs(await steps)); await p.evaluate(() => { window.__stick = 0; }); }
      }
      const mean = (moved[0] + moved[1]) / 2; console.log(`${how}, ${s * 100} %: ${mean.toFixed(2)} m to the side in 0.7 s (left ${moved[0].toFixed(2)}, right ${moved[1].toFixed(2)}), bite ${await p.evaluate(() => __game.sim.car.bite.toFixed(2))}`); if (mean <= before) { bad++; console.log('BAD not more than the step below'); } before = mean;
    }
  }
} catch (e) { bad++; console.log('ERROR', String(e?.stack ?? e).slice(0, 500)); } finally { console.log(errors.size ? [...errors].join('\n') : 'no errors'); await b.close(); process.exitCode = bad || errors.size ? 1 : 0; }
