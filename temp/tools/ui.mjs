// Every screen a player passes through, as one sheet: loading, menu, settings, lobby, countdown, driving, run menu, crash, watching, results.
// Two players in a room. Needs the page (5173) and the room server (8787). node temp/tools/ui.mjs [name]; W=1440 H=810
import { pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'ui', out = 'temp/tools/out/ui'; mkdirSync(out, { recursive: true });
const W = Number(process.env.W ?? 1440), H = Number(process.env.H ?? 810), base = process.env.BASE ?? 'http://127.0.0.1:5173';
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = [], shots = [];
const page = async (who) => { const p = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage(); p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); p.on('console', (e) => { if (e.type() === 'error') errors.push(`${who}: ${e.text().slice(0, 200)}`); }); return p; };
const shot = async (p, label) => { const f = `${out}/${name}-${shots.length}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 90 }); shots.push([label, f]); };
const step = async (label, f) => { try { await f(); } catch (e) { errors.push(`${label}: ${String(e).slice(0, 160)}`); } };
try {
  const ann = await page('Ann'), ben = await page('Ben');
  await ann.goto(`${base}/?tier=mid`, { waitUntil: 'commit' }); await ann.locator('#boot').waitFor({ timeout: 5000 }).catch(() => {}); await shot(ann, 'loading');
  await ann.locator('[data-act=solo]:visible').waitFor({ timeout: 30000 }); await ann.waitForTimeout(900); await shot(ann, 'menu, first visit');
  await step('create without a name', async () => { await ann.locator('[data-act=create]').click(); await ann.waitForTimeout(300); await shot(ann, 'create room without a name'); });
  await step('join', async () => { await ann.locator('[data-act=join-code]').click({ timeout: 2000 }); await ann.waitForTimeout(200); await shot(ann, 'join with a code'); await ann.locator('[data-act=back]').click(); });
  await step('settings', async () => { await ann.locator('.settings-gear').click(); await ann.waitForTimeout(400); const tabs = ann.locator('.settings [role=tab], [role=tablist] [role=tab]'), n = await tabs.count(); if (!n) await shot(ann, 'settings'); for (let i = 0; i < n; i++) { await tabs.nth(i).click(); await ann.waitForTimeout(200); await shot(ann, `settings ${i + 1}`); } await ann.keyboard.press('Escape'); await ann.waitForTimeout(300); });
  await ann.getByPlaceholder('What friends call you').fill('Ann'); await ann.locator('[data-act=create]').click(); await ann.waitForURL(/\/r\//); await ann.waitForTimeout(900); await shot(ann, 'lobby, alone');
  await ben.goto(ann.url() + '?tier=mid'); await ben.locator('[data-act=join]:visible').waitFor({ timeout: 30000 }); await ben.waitForTimeout(500); await shot(ben, 'a friend opens the link');
  await ben.getByPlaceholder('What friends call you').fill('Ben'); await ben.locator('[data-act=join]').click(); await ben.locator('[data-act=ready]').waitFor({ timeout: 20000 }); await ann.waitForTimeout(1500); await shot(ann, 'lobby, leader'); await shot(ben, 'lobby, friend');
  for (const p of [ann, ben]) await p.locator('[data-act=ready]').click(); await ann.waitForTimeout(700); await shot(ann, 'countdown');
  for (const p of [ann, ben]) await p.waitForFunction(() => __app.currentSession?.driving && __app.currentSession.runMs() > 300, null, { timeout: 20000 });
  for (const p of [ann, ben]) await p.keyboard.down('w'); await ann.waitForTimeout(5000); await shot(ann, 'driving');
  await step('cockpit', async () => { await ann.evaluate(() => __game.rig.setMode('cockpit')); await ann.waitForTimeout(500); await shot(ann, 'driving, from the seat'); await ann.evaluate(() => __game.rig.setMode('chase')); });
  await step('run menu', async () => { await ann.keyboard.press('Escape'); await ann.waitForTimeout(400); await shot(ann, 'run menu'); await ann.keyboard.press('Escape'); await ann.waitForTimeout(200); });
  for (const p of [ann, ben]) await p.keyboard.up('w');
  await step('crash', async () => { await ann.evaluate(() => __game.debugCrash()); await ann.waitForTimeout(1300); await shot(ann, 'crash, 1 s'); await ann.waitForTimeout(6500); await shot(ann, 'out, the friend still drives'); await shot(ben, 'the friend who still drives'); });
  await step('results', async () => { await ben.evaluate(() => __game.debugCrash()); await ben.waitForTimeout(8500); await shot(ann, 'results'); await ann.keyboard.press('r'); await ann.waitForTimeout(500); await shot(ann, 'one of two pressed restart'); });
  const sheet = await ann.context().newPage(), cols = 4, cw = Math.round(1900 / cols); await sheet.setViewportSize({ width: 1920, height: 200 });
  await sheet.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(${cols},${cw - 4}px);gap:4px">${shots.map(([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}"><figcaption>${t}</figcaption></figure>`).join('')}</body>`);
  await sheet.screenshot({ path: `${out}/sheet-${name}.jpg`, type: 'jpeg', quality: 86, fullPage: true }); console.log(`${out}/sheet-${name}.jpg, ${shots.length} pictures`);
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 500)); } finally { console.log(errors.length ? [...new Set(errors)].slice(0, 8).join('\n') : 'no errors'); await browser.close(); }
