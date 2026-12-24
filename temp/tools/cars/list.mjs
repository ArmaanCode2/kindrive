// Does an open car list stay away when the menu goes and comes back? node temp/tools/cars/list.mjs
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] }), errors = [];
try {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 760 } })).newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`${process.env.BASE ?? 'http://127.0.0.1:5173'}/?tier=low&sky=clear-day`); await p.waitForFunction(() => window.__game?.mode === 'menu', null, { timeout: 15000 });
  const open = () => p.evaluate(() => document.querySelectorAll('.car-list:popover-open').length), menu = p.locator('.menu, .panel').first(); void menu;
  await p.locator('[data-act="car-sports"]:visible').first().click(); console.log('open after a click:', await open());
  await p.evaluate(() => document.querySelector('[data-act="solo"]').click()); await p.waitForFunction(() => __game.mode === 'solo'); console.log('open while driving:', await open());
  await p.evaluate(() => __app.toMenu?.() ?? 0); console.log('mode', await p.evaluate(() => __game.mode), 'open:', await open());
  await p.locator('.settings-gear').click(); await p.getByRole('tab', { name: 'Driving' }).click(); await p.locator('dialog [data-act="car-sports"]').click(); console.log('open in the settings:', await open());
  await p.evaluate(() => [...document.querySelectorAll('dialog button')].find((x) => /Done/.test(x.textContent)).click()); await p.waitForTimeout(200); console.log('after closing them:', await open());
  await p.locator('.settings-gear').click(); await p.waitForTimeout(200); console.log('settings again:', await open());
} catch (e) { console.log('ERROR', String(e).slice(0, 400)); } finally { console.log(errors.length ? errors.join('\n') : 'no errors'); await b.close(); }
