// The live site after a deploy, with two players: menu, room, lobby, a drive. node temp/tools/live.mjs [url]; pictures in temp/tools/out/live
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = process.argv[2] ?? 'https://kindrive.kindrive.workers.dev', out = 'temp/tools/out/live'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = [], page = async (name) => { const p = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); p.on('console', (e) => { if (e.type() === 'error') errors.push(`${name}: ${e.text()}`); }); p.on('response', (r) => { if (r.status() >= 400) errors.push(`${name}: ${r.status()} ${r.url()}`); }); return p; };
const shot = (p, n) => p.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 88 });
try {
  const ann = await page('Ann'), ben = await page('Ben');
  await ann.goto(`${base}/?tier=high`); await ann.locator('[data-act=car-sports]:visible').click({ timeout: 40000 }); await ann.locator('[data-act=car-porsche]:visible').click(); await ann.locator('[data-act=look-jett]:visible').click(); await ann.getByPlaceholder('What friends call you').fill('Ann'); await ann.waitForTimeout(4000); await shot(ann, '1-menu');
  await ann.locator('[data-act=sky-weather]:visible').selectOption('clear'); await ann.locator('[data-act=sky-time]:visible').selectOption('night');
  await ann.getByRole('button', { name: 'Create room' }).click(); await ann.waitForURL(/\/r\//);
  await ben.goto(`${ann.url()}?tier=mid`); await ben.getByPlaceholder('What friends call you').fill('Ben'); await ben.locator('[data-act=join]').click(); await ben.locator('[data-act=ready]').waitFor({ timeout: 25000 }); await ben.locator('[data-act=car-hatchback]:visible').click(); await ben.locator('[data-act=look-neon]:visible').click(); await ben.waitForTimeout(1500); await ben.waitForTimeout(800);
  for (const p of [ann, ben]) await p.locator('[data-act=fold-road]').click();
  for (const [n, p] of [['Ann', ann], ['Ben', ben]]) console.log(n, 'sees in the lobby:', await p.locator('[data-act=sky-weather]:visible').inputValue(), await p.locator('[data-act=sky-time]:visible').inputValue()); // clear, night as picked in the menu
  await shot(ann, '2-lobby');
  for (const p of [ann, ben]) await p.locator('[data-act=ready]').click();
  await ann.waitForTimeout(5000); await Promise.all([ann.keyboard.down('w'), ben.keyboard.down('w')]); await ann.waitForTimeout(6000); await Promise.all([shot(ann, '3-ann'), shot(ben, '4-ben')]); await Promise.all([ann.keyboard.press('c'), ben.keyboard.press('c')]); await ann.waitForTimeout(1200); await Promise.all([shot(ann, '5-ann-seat'), shot(ben, '6-ben-seat')]);
  for (const [n, p] of [['Ann', ann], ['Ben', ben]]) console.log(n, 'has sound:', await p.evaluate(() => { const g = window.__game?.sound; return g ? `${g.running}, ${g.count} sounds, engine at ${Math.round(g.frame.rpm)}` : 'not to be seen from outside in a finished build'; }));
  console.log('played');
} catch (e) { console.log('ERROR', String(e).slice(0, 400)); } finally { console.log('errors:', errors.length ? errors.slice(0, 8).join('\n') : 'none'); await browser.close(); }
