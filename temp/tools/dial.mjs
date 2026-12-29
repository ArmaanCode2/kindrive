// The round dial in Brave: at a stand, under full gas, braking hard, near the redline, another car, over snow or at noon, small windows. node temp/tools/dial.mjs [baseUrl]
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = process.argv[2] ?? 'http://127.0.0.1:5173', out = 'temp/tools/out/dial'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const errors = [];
const page = async (w, h, scale, query) => { const p = await (await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale })).newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (e) => { if (e.type() === 'error') errors.push(e.text().slice(0, 200)); });
  await p.goto(`${base}/?tier=mid&seed=5&${query}`); await p.locator('[data-act=solo]:visible').click({ timeout: 40000 }); await p.waitForFunction(() => __game.mode === 'solo'); await p.locator('.hud-panel').waitFor({ timeout: 40000 }); return p; };
const says = (p) => p.evaluate(() => { const s = __game.sim.snapshot; return JSON.stringify({ rpm: Math.round(s.rpm), gear: s.gear, kmh: Math.round(s.speed * 3.6), helps: s.helps, face: [...document.querySelectorAll('.aid, .dial-ring')].map((e) => e.getAttribute('class')).join('|') }); });
const near = async (p, name) => { const b = await p.locator('.hud-panel').boundingBox(), v = p.viewportSize(); const x = Math.max(0, b.x - 30), y = Math.max(0, b.y - 30); await p.screenshot({ path: `${out}/${name}.png`, clip: { x, y, width: v.width - x, height: v.height - y } }); console.log(name, JSON.stringify(b), await says(p)); };
try {
  const day = async () => { const p = await page(1280, 720, 2, 'sky=clear-day');
    await near(p, 'stand'); await p.keyboard.down('w'); await p.waitForTimeout(700); await near(p, 'start'); await p.waitForTimeout(3500); await near(p, 'gas'); await p.screenshot({ path: `${out}/whole.jpg`, type: 'jpeg', quality: 88 });
    await p.keyboard.up('w'); await p.keyboard.down('s'); await p.waitForTimeout(400); await near(p, 'brake'); };
  const night = async () => { const n = await page(1280, 720, 1, 'sky=clear-night'); await n.keyboard.down('w'); await n.waitForTimeout(3000); await near(n, 'night'); };
  const small = async () => { const q = await page(700, 640, 2, 'sky=clear-day'); await q.keyboard.down('w'); await q.waitForTimeout(3000); await near(q, 'small'); };
  const done = await Promise.allSettled([day(), night(), small()]); for (const d of done) if (d.status === 'rejected') console.log('ERROR', String(d.reason).slice(0, 400));
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 600)); } finally { console.log('errors:', errors.length ? errors.slice(0, 5) : 'none'); await browser.close(); }
