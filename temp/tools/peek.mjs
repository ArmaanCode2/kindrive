// Prints numbers of the running game. Usage: SKY=fog-night AT=3900 node temp/tools/peek.mjs "js returning something"
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11'] });
try {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); p.on('pageerror', (e) => console.log(e.message)); p.on('console', (e) => { if (e.type() === 'error') console.log(e.text().slice(0, 600)); });
  await p.goto(`http://127.0.0.1:5173/?solo&traffic=dense&tier=${process.env.TIER ?? 'high'}&seed=1&sky=${process.env.SKY ?? 'clear-day'}`);
  await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 30000 }); await p.waitForTimeout(Number(process.env.T ?? 1500));
  console.log(JSON.stringify(await p.evaluate(process.argv[2]), null, 1));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT, type: 'jpeg', quality: 90 });
} finally { await b.close(); }
