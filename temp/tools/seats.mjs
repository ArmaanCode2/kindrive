// Who sees whom in the car: node seats.mjs <page server> <out.json> [looks] [levels] [cars]
import { pathToFileURL } from 'node:url'; import { writeFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, [base = 'http://127.0.0.1:5383', out = 'seats.json', looks = 'driver', levels = '0', cars = ''] = process.argv.slice(2);
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  const p = await b.newPage({ viewport: { width: 400, height: 300 } }); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 500))); p.on('console', (e) => { if (e.type() === 'error' || e.type() === 'warning') console.log(e.text().slice(0, 500)); });
  await p.goto(`${base}/temp/tools/seats.html`); await p.waitForFunction(() => window.__seats, null, { timeout: 60000 });
  if (process.env.DO) { const r = await p.evaluate(process.env.DO); writeFileSync(out, JSON.stringify(r)); if (process.env.PNG) r.forEach((d, i) => writeFileSync(`${out}-${i}.png`, Buffer.from(d.split(',')[1], 'base64'))); else console.log(JSON.stringify(r).slice(0, 6000)); }
  else {
  const rows = await p.evaluate((o) => window.__seats.run(o), { looks: looks.split(','), levels: levels.split(',').map(Number), ...(cars ? { cars: cars.split(',') } : {}) });
  writeFileSync(out, JSON.stringify(rows)); console.log(rows.length, 'rows');
  }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 800)); } finally { await b.close(); }
