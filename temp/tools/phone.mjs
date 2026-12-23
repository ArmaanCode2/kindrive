// The menu and the join screen as a phone shows them. Needs the page on 5173.
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--touch-events=enabled'] });
try { const p = await (await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })).newPage(); p.on('pageerror', (e) => console.log('error', e.message));
  await p.goto('http://127.0.0.1:5173/r/ABC234?tier=low'); await p.locator('[data-act=join]:visible').waitFor({ timeout: 40000 }); await p.waitForTimeout(2500); await p.screenshot({ path: 'temp/tools/out/ui/phone.jpg', type: 'jpeg', quality: 80 }); console.log(await p.evaluate(() => [matchMedia('(pointer: coarse)').matches, matchMedia('(any-pointer: fine)').matches, document.documentElement.scrollWidth])); } finally { await browser.close(); }
