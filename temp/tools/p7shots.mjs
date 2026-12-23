// Phase 7: one sheet of pictures, sky by sky and view by view, to look at a change in all its lights at once.
// Usage: node temp/tools/p7shots.mjs [name]; TIER=high SKIES=clear-day,rain-night VIEWS=chase,cockpit T=6 (s of driving) GPU=nvidia|amd EVAL='js' BIG=1 (single files)
// Runs without a window; SHOW=1 shows it.
import { pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'now', out = 'temp/tools/out/p7'; mkdirSync(out, { recursive: true });
const base = process.env.BASE ?? 'http://127.0.0.1:5173', tier = process.env.TIER ?? 'high', amd = process.env.GPU === 'amd';
const skies = (process.env.SKIES ?? 'clear-day,clear-evening,cloudy-morning,rain-day,storm-night,clear-night,fog-day,fog-night').split(','), views = (process.env.VIEWS ?? 'chase,cockpit').split(',');
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: amd ? process.env.BRAVE_AMD : local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: process.env.SHOW !== '1', args: ['--use-angle=d3d11', ...(amd ? ['--force_low_power_gpu'] : []), '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = new Set();
try {
  const [w, h] = (process.env.SIZE ?? '1600x900').split('x').map(Number);
  const p = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
  p.on('pageerror', (e) => errors.add(e.message.slice(0, 400))); p.on('console', (e) => { if (e.type() === 'error' || /THREE|shader/i.test(e.text())) errors.add(e.text().slice(0, 900)); });
  await p.goto(`${base}/?solo&traffic=dense&tier=${tier}&seed=1&sky=${skies[0]}`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 30000 });
  if (process.env.CAR) { await p.evaluate((car) => __store.update({ driving: { car } }), process.env.CAR); await p.keyboard.press('r'); await p.waitForTimeout(400); }
  if (process.env.EVAL) await p.evaluate(process.env.EVAL);
  await p.addStyleTag({ content: '#hud, .settings-gear { display: none !important }' });
  await p.keyboard.down('w'); await p.waitForTimeout(Number(process.env.T ?? 6) * 1000);
  // AT=2900,1350: also puts the car at these metres along the road, one round of pictures for each.
  const places = (process.env.AT ?? '').split(',').filter(Boolean).map(Number), shots = [];
  const put = (z) => p.evaluate((z) => { const g = __game, r = g.sim.road, turn = Math.atan(r.lateralSlope(z)) / 2; g.sim.restoreCar({ px: r.pointAt(z, -7.05).x, py: r.elevation(z) + 0.6, pz: r.pointAt(z, -7.05).z, qx: 0, qy: Math.sin(turn), qz: 0, qw: Math.cos(turn), vx: 25 * Math.sin(2 * turn), vy: 0, vz: 25 * Math.cos(2 * turn), wx: 0, wy: 0, wz: 0 }); g.sim.takeShift(); g.chunks.rebase(); g.rig.reset(); }, z);
  for (const at of places.length ? places : [null]) for (const sky of skies) for (const view of views) {
    if (at !== null) await put(at);
    const [weather, time] = sky.split('-');
    await p.evaluate(([weather, time, view]) => { const g = __game; g.debugSky = { weather, time }; g.sim.sky = g.debugSky; if (g.rig.mode !== view) g.rig.setMode(view); }, [weather, time, view]);
    await p.waitForTimeout(450);
    const file = `${out}/${name}-${at ?? ''}${sky}-${view}.jpg`; await p.screenshot({ path: file, type: 'jpeg', quality: 90 }); shots.push([`${at ?? ''} ${sky} ${view}`, file]);
  }
  const sheet = await p.context().newPage(); const cols = Number(process.env.COLS ?? 4), cw = Math.round(1900 / cols);
  await sheet.setViewportSize({ width: 1920, height: 200 });
  await sheet.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(${cols},${cw - 4}px);gap:4px">${shots.map(([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}"><figcaption>${t}</figcaption></figure>`).join('')}</body>`);
  await sheet.screenshot({ path: `${out}/sheet-${name}.jpg`, type: 'jpeg', quality: 88, fullPage: true });
  console.log(`${shots.length} pictures, ${out}/sheet-${name}.jpg;`, await p.evaluate(() => `${__game.tier.name} ${Math.round(__game.perfStats.fps)} fps, GPU ${__game.gpuTimer.lastMs.toFixed(1)} ms, ${__game.frameCalls} draws, ${__game.glows.count} glows`));
} catch (e) { console.log('ERROR', String(e).slice(0, 500)); } finally { console.log(errors.size ? [...errors].join('\n').slice(0, 3000) : 'no errors'); await browser.close(); }
