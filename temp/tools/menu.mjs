// The menu's car on show, one picture for each sky. node temp/tools/menu.mjs name ; SKIES= CAR= TIER=
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'menu', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11'] });
try {
  const p = await (await b.newContext({ viewport: { width: Number((process.env.SIZE ?? '1600x900').split('x')[0]), height: Number((process.env.SIZE ?? '1600x900').split('x')[1]) } })).newPage(); p.on('pageerror', (e) => console.log(e.message)); p.on('console', (e) => { if (e.type() === 'error') console.log(e.text().slice(0, 600)); });
  for (const sky of (process.env.SKIES ?? 'clear-evening,clear-day').split(',')) {
    await p.goto(`http://127.0.0.1:5173/?tier=${process.env.TIER ?? 'high'}&sky=${sky}`); await p.waitForFunction(() => window.__game?.mode === 'menu', null, { timeout: 40000 });
    if (process.env.CAR) await p.evaluate((car) => __store.update({ driving: { car } }), process.env.CAR);
    for (const at of (process.env.WAIT ?? '2500').split(',').map(Number)) { await p.waitForTimeout(at); await p.screenshot({ path: `temp/tools/out/p7/${name}-${sky}-${at}.jpg`, type: 'jpeg', quality: 90 }); }
  }
} finally { await b.close(); }
