// The picture chat apps show beside a room link: the real menu scene with the game's sign. Needs the page on 5173. node temp/tools/preview.mjs
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const p = await (await browser.newContext({ viewport: { width: 1200, height: 630 } })).newPage(); p.on('pageerror', (e) => console.log('error', e.message));
  await p.goto('http://127.0.0.1:5173/?tier=high'); await p.locator('[data-act=car-sports]:visible').click({ timeout: 40000 }); await p.waitForTimeout(4500);
  await p.evaluate(() => { const ui = document.getElementById('ui'); ui.style.cssText = 'left:64px;top:50%;width:430px;transform:translateY(-50%)'; ui.innerHTML = ''; const s = document.createElement('div'); s.className = 'sign'; s.style.cssText = 'margin:0;padding:34px 36px 32px;border-radius:20px'; const h = document.createElement('h1'); h.className = 'sign-title'; h.style.fontSize = '78px'; h.style.lineHeight = '1'; h.textContent = 'KinDrive'; const l = document.createElement('p'); l.className = 'sign-line'; l.style.cssText = 'font-size:26px;margin-top:14px'; l.textContent = 'An endless highway, driven with friends. In the browser.'; s.append(h, l); ui.append(s); document.querySelector('.settings-gear')?.remove(); document.querySelectorAll('.notice').forEach((n) => n.remove()); });
  await p.waitForTimeout(300); await p.screenshot({ path: 'public/preview.jpg', type: 'jpeg', quality: 84 }); console.log('public/preview.jpg');
} finally { await browser.close(); }
