// Phase 7: is it smooth with friends? One player in Brave and 7 bots with direct links in one room, in a thunderstorm at night. The player keeps
// its lane by itself, close behind the others. Needs the page (5173) and the room server (8787).
// Usage: node temp/tools/p7crowd.mjs; TIER=high GPU=nvidia|amd SKY=storm-night BOTS=7 CAP=0|240 VIEWS=chase,cockpit POLICE=1
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:5173', out = 'temp/tools/out/p7/crowd'; mkdirSync(out, { recursive: true });
const tier = process.env.TIER ?? 'high', amd = process.env.GPU === 'amd', [weather, time] = (process.env.SKY ?? 'storm-night').split('-'), nBots = process.env.BOTS ?? '7';
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: amd ? process.env.BRAVE_AMD : local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: process.env.SHOW !== '1', args: ['--use-angle=d3d11', amd ? '--force_low_power_gpu' : '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--start-maximized', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = []; let bots = null;
try {
  const p = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (e) => { if (e.type() === 'error') errors.push(e.text()); });
  await p.goto(`${base}/?tier=${tier}`); await p.evaluate((cap) => __store.update({ graphics: { fpsCap: cap } }), Number(process.env.CAP ?? 0));
  await p.getByPlaceholder('What friends call you').fill('Ann'); await p.getByRole('button', { name: 'Create room' }).click(); await p.waitForURL(/\/r\//);
  await p.locator('[data-act=fold-road]').click(); await p.locator('[data-act=sky-weather]:visible').selectOption(weather); await p.locator('[data-act=sky-time]:visible').selectOption(time);
  const code = p.url().match(/\/r\/([A-Z0-9]+)/)[1];
  bots = spawn('npx vitest run --config temp/tools/p5crowd.config.ts', { shell: true, env: { ...process.env, CODE: code, BOTS: nBots, SECONDS: '24' }, stdio: ['ignore', 'pipe', 'pipe'] }); let said = ''; bots.stdout.on('data', (d) => { said += d; }); const done = new Promise((r) => bots.on('exit', r));
  await p.waitForFunction((n) => __app.currentSession?.state.room.players.length === n + 1, Number(nBots), { timeout: 40000 }); await p.locator('[data-act=ready]').click();
  await p.waitForFunction(() => __app.currentSession?.driving && __app.currentSession.runMs() > 100, null, { timeout: 30000 });
  await p.evaluate(() => { const g = __game, held = {}; const key = (code, on) => { if (!!held[code] === on) return; held[code] = on; window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true })); }; let x0 = null, last = 0;
    window.__pilot = setInterval(() => { const z = g.sim.worldZ(), off = g.pos.x - g.sim.road.lateral(z); x0 ??= off; const e = x0 - off, v = (off - last) / 0.05; last = off; const want = e * 0.5 - v * 0.7; key('KeyA', want > 0.25); key('KeyD', want < -0.25); key('KeyW', g.sim.snapshot.speed < 27); }, 50); });
  // POLICE=1: all of them as police cars, lamps and sirens on.
  if (process.env.POLICE === '1') await p.evaluate(() => { const s = __app.currentSession; Object.defineProperty(s, 'policeMask', { get: () => 255 }); Object.defineProperty(s.sight, 'lit', { get: () => 255, set() {} }); });
  for (const view of (process.env.VIEWS ?? 'chase,cockpit').split(',')) {
    await p.evaluate((v) => __game.rig.setMode(v), view); await p.waitForTimeout(1500);
    const r = await p.evaluate((s) => new Promise((ok) => { const g = __game, gpu = [], cpu = [], gaps = []; let last = 0; const end = performance.now() + s * 1000, frame = g.frame.bind(g);
      g.frame = (t) => { const c = g.frameCalls, a = performance.now(); g.frameCalls = -1; frame(t); if (g.frameCalls === -1) { g.frameCalls = c; return; } const b = performance.now(); cpu.push(b - a); if (last) gaps.push(a - last); last = a; gpu.push(g.gpuTimer.lastMs); if (b > end) { delete g.frame; const q = (v, f) => { v.sort((x, y) => x - y); return v[Math.min(v.length - 1, Math.floor(v.length * f))] ?? -1; }; const near = g.remoteViews.filter((v) => v?.seen && v.root.position.distanceTo(g.pos) < 150).length; ok({ fps: 1000 * gaps.length / gaps.reduce((x, y) => x + y, 0), g99: q(gaps, 0.99), gpu50: q(gpu, 0.5), gpu90: q(gpu, 0.9), cpu50: q(cpu, 0.5), cpu90: q(cpu, 0.9), calls: g.frameCalls, tris: g.frameTris, scale: g.governor.scale, tier: g.tier.name, near, kmh: Math.round(g.sim.snapshot.speed * 3.6), crash: !!g.sim.snapshot.crash }); } }; }), 5);
    await p.screenshot({ path: `${out}/${tier}-${view}.jpg`, type: 'jpeg', quality: 88 });
    console.log(`${amd ? 'amd' : 'nvidia'} ${tier} ${view}: ${r.fps.toFixed(0)} fps, worst 1%: ${r.g99.toFixed(0)} ms | GPU ${r.gpu50.toFixed(1)} / ${r.gpu90.toFixed(1)} ms | CPU ${r.cpu50.toFixed(1)} / ${r.cpu90.toFixed(1)} ms | ${r.calls} draws, ${Math.round(r.tris / 1000)}k triangles | scale ${r.scale.toFixed(2)} ${r.tier} | ${r.near} friends within 150 m, ${r.kmh} km/h${r.crash ? ', CRASHED' : ''}`);
  }
  await Promise.race([done, new Promise((r) => setTimeout(r, 25000))]); console.log(said.match(/crowd:.*/)?.[0].slice(0, 400) ?? 'bots said nothing');
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 600)); } finally { console.log('errors:', errors.length ? errors.slice(0, 4) : 'none'); await browser.close(); }
