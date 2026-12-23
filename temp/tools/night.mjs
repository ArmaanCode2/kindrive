// Is the roadside camera black at night? Real screenshots, with the state of the game. node temp/tools/night.mjs [sky] [seconds]
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11'] });
try {
  const p = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage(); p.on('pageerror', (e) => console.log(e.message)); p.on('console', (e) => { if (e.type() === 'error' && !/502/.test(e.text())) console.log(e.text().slice(0, 600)); });
  await p.goto(`http://127.0.0.1:5173/?tier=mid&sky=${process.argv[2] ?? 'storm-night'}`); await p.waitForFunction(() => window.__game?.mode === 'menu', null, { timeout: 40000 }); await p.waitForTimeout(1500);
  await p.evaluate(() => [...document.querySelectorAll('button')].find((x) => /Solo drive/.test(x.textContent)).click()); await p.waitForTimeout(1500); await p.keyboard.down('w');
  const s = () => p.evaluate(() => ({ mode: __game.mode, view: __game.rig.mode, cam: __game.rig.camera.position.toArray().map((v) => +v.toFixed(1)), z: +(__game.sim?.car?.z ?? 0).toFixed?.(1), crashed: !!__game.sim?.crashed }));
  for (const [name, wait, view] of [['a', 4000, 'trackside'], ['b', 700, ''], ['c', 700, ''], ['d', Number(process.argv[3] ?? 9) * 1000, 'trackside'], ['e', 800, '']]) { await p.waitForTimeout(wait); if (view) { await p.evaluate((v) => __game.rig.setMode(v), view); await p.waitForTimeout(150); } await p.screenshot({ path: `temp/tools/out/p8/night-${name}.jpg`, type: 'jpeg', quality: 85 }); console.log(name, JSON.stringify(await s())); }
} finally { await b.close(); }
