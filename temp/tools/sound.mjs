// The game's sounds in Brave (vite on 5173, or BASE=http://127.0.0.1:8787 for the finished build): do they play, how loud do they get with everything at once, and how much of
// the processor do they take. node temp/tools/sound.mjs [folder for recordings]
import { pathToFileURL } from 'node:url';
import { writeFileSync, mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, out = process.argv[2] ?? 'temp/tools/out/sound'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--mute-audio', '--no-first-run'] });
const errors = [], base = process.env.BASE ?? 'http://127.0.0.1:5173';
try {
  // 1. As a player hears it: a real sound card (muted), started by a click.
  const p = await (await browser.newContext()).newPage(); p.on('pageerror', (e) => errors.push(String(e))); p.on('console', (c) => { if (c.type() === 'error') errors.push(c.text()); });
  await p.goto(`${base}/sounds.html`); const t0 = Date.now(); await p.locator('h1').click();
  await p.waitForFunction(() => window.__sound.running && window.__sound.engineReady('porsche'), null, { timeout: 30000 }); console.log('all of the car ready after', Date.now() - t0, 'ms; state', await p.evaluate(() => window.__sound.context.state));
  await p.waitForTimeout(3000); console.log('all sounds there:', await p.evaluate(() => window.__sound.count));
  await p.keyboard.down('w'); await p.waitForTimeout(2500); await p.keyboard.up('w'); await p.close();
  // 2. The same mixer, worked out as fast as it goes, instead of played.
  const scenes = { drive: { rpm: 6500, gas: 1, speed: 45 }, inside: { rpm: 6500, gas: 1, speed: 45, inside: true, rain: 1, wet: 1 }, storm: { rpm: 8000, gas: 1, speed: 70, slide: 1, rain: 1, wet: 0.4, scrape: 1, others: true, crash: true }, idle: { rpm: 900, gas: 0, speed: 0 } };
  for (const [name, scene] of Object.entries(scenes)) {
    const q = await (await browser.newContext()).newPage(); q.on('pageerror', (e) => errors.push(name + ': ' + e));
    await q.addInitScript(() => { const seconds = 6; window.AudioContext = function () { const c = new OfflineAudioContext(2, 48000 * seconds, 48000); Object.defineProperty(c, 'state', { get: () => 'running' }); c.resume = c.suspend = async () => {}; window.__off = c; return c; }; });
    await q.goto(`${base}/sounds.html`); await q.locator('h1').click();
    await q.waitForFunction(() => window.__sound.engineReady('porsche') && window.__sound.count >= 30, null, { timeout: 30000 });
    const r = await q.evaluate(async (s) => {
      const f = window.__sound.frame, go = window.__sound; window.requestAnimationFrame = () => 0; await new Promise((r) => setTimeout(r, 50));
      f.begin(); Object.assign(f, { quiet: false, engine: true, car: 'porsche', gear: 3 }, s);
      if (s.others) { f.friends.forEach((c, i) => Object.assign(c, { on: true, id: i, x: 3, z: 5 + i, car: 'porsche', rpm: 7000, gas: 1, slide: 1 })); f.traffic.forEach((c, i) => Object.assign(c, { on: true, id: i, x: -3, z: i, vz: -40, heavy: true })); }
      go.setVolumes({ master: 1, engine: 1, effects: 1, ui: 1 }); go.update(1 / 60); if (s.crash) { go.crash(0); go.crash(5); go.play('near1'); }
      const u0 = performance.now(); for (let i = 0; i < 3000; i++) { f.rpm = s.rpm - 400 + (i % 80) * 10; f.x = Math.sin(i / 40); go.update(1 / 60); } const frame = (performance.now() - u0) / 3000;
      const t = performance.now(), b = await window.__off.startRendering(), ms = performance.now() - t, L = b.getChannelData(0), R = b.getChannelData(1); let top = 0, sum = 0, over = 0;
      for (let i = 0; i < L.length; i++) { const v = Math.max(Math.abs(L[i]), Math.abs(R[i])); top = Math.max(top, v); if (v > 1) over++; if (i > 48000) sum += L[i] ** 2; }
      return { frame, ms, top, rms: Math.sqrt(sum / (L.length - 48000)), over, left: Array.from(L.subarray(48000, 48000 * 4)) };
    }, scene);
    writeFileSync(`${out}/${name}.f32`, Buffer.from(new Float32Array(r.left).buffer));
    console.log(name.padEnd(7), `6 s of sound in ${r.ms.toFixed(0)} ms (${(6000 / r.ms).toFixed(0)} times faster than it plays), peak ${r.top.toFixed(2)}, mean ${r.rms.toFixed(3)}, samples over full level ${r.over}; a frame ${r.frame.toFixed(3)} ms`);
    await q.close();
  }
} catch (e) { console.log('ERROR', String(e).slice(0, 500)); } finally { console.log('errors:', errors.length ? errors.slice(0, 6).join('\n') : 'none'); await browser.close(); }
