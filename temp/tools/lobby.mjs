// The lobby with friends of all three cars, and the menu with each car: one sheet. Needs 5173 and 8787. node temp/tools/lobby.mjs [name]; FRIENDS=3
import { pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'lobby', out = 'temp/tools/out/ui', N = Number(process.env.FRIENDS ?? 3); mkdirSync(out, { recursive: true });
const base = 'http://127.0.0.1:5173', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = [], shots = [];
const page = async (W = 1440, H = 810) => { const p = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (e) => { if (e.type() === 'error') errors.push(e.text().slice(0, 200)); }); return p; };
const shot = async (p, label) => { const f = `${out}/${name}-${shots.length}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 90 }); shots.push([label, f]); };
try {
  const ann = await page(); await ann.goto(`${base}/?tier=high`); await ann.locator('[data-act=solo]:visible').waitFor({ timeout: 40000 }); await ann.waitForTimeout(500);
  for (const c of ['hatchback', 'sports', 'sedan']) { const b = ann.locator(`[data-act=car-${c}]:visible`); if (await b.count()) { await b.click(); await ann.waitForTimeout(700); await shot(ann, `menu, ${c}`); } }
  await ann.getByPlaceholder('What friends call you').fill('Ann'); await ann.locator('[data-act=create]').click(); await ann.waitForURL(/\/r\//);
  const cars = ['car-hatchback', 'car-sports', 'car-sedan'];
  await Promise.all(Array.from({ length: N }, async (_, i) => { const p = await page(480, 320); await p.goto(ann.url() + '?tier=low'); await p.locator('[data-act=join]:visible').waitFor({ timeout: 60000 }); await p.locator(`[data-act=${cars[i % 3]}]:visible`).click(); await p.getByPlaceholder('What friends call you').fill(['Ben', 'Cleo', 'Dan', 'Eva', 'Finn', 'Gus', 'Hana'][i]); await p.locator('[data-act=join]').click(); await p.locator('[data-act=ready]').waitFor({ timeout: 30000 }); }));
  await ann.waitForTimeout(2500); await shot(ann, `lobby with ${N} friends`);
  await ann.setViewportSize({ width: 1280, height: 600 }); await ann.waitForTimeout(500); await shot(ann, 'low window'); await ann.setViewportSize({ width: 700, height: 900 }); await ann.waitForTimeout(500); await shot(ann, 'narrow window');
  const sheet = await ann.context().newPage(); await sheet.setViewportSize({ width: 1920, height: 200 });
  await sheet.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(3,632px);gap:4px">${shots.map(([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}"><figcaption>${t}</figcaption></figure>`).join('')}</body>`);
  await sheet.screenshot({ path: `${out}/sheet-${name}.jpg`, type: 'jpeg', quality: 86, fullPage: true }); console.log(`${out}/sheet-${name}.jpg`);
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 500)); } finally { console.log(errors.length ? [...new Set(errors)].slice(0, 8).join('\n') : 'no errors'); await browser.close(); }
