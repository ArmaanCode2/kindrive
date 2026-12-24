// The choice of car in the start menu, the settings and on a phone. node temp/tools/cars/menu.mjs
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, out = 'temp/tools/out/cars', base = process.env.BASE ?? 'http://127.0.0.1:5173';
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio'] }), errors = new Set(), say = [];
try {
  for (const [name, size, touch] of [['wide', { width: 1280, height: 760 }, false], ['phone', { width: 390, height: 780 }, true]]) {
    const p = await (await browser.newContext({ viewport: size, hasTouch: touch })).newPage(); p.on('pageerror', (e) => errors.add(String(e.stack).slice(0, 500)));
    await p.goto(`${base}/?tier=low&sky=clear-day`); await p.waitForFunction(() => window.__game?.mode === 'menu', null, { timeout: 15000 }); await p.waitForTimeout(700);
    const car = () => p.evaluate(() => [__store.get().driving.car, __game.carView.carId].join('/')), b = p.locator('[data-act=car-sports]:visible');
    await p.locator('[data-act=car-heavy]:visible').click(); await p.waitForTimeout(200); say.push(`${name}: heavy ${await car()}`);
    if (touch) await b.tap(); else await b.click(); await p.waitForTimeout(250); say.push(`first press ${await car()}, open ${await b.getAttribute('aria-expanded')}`); await p.screenshot({ path: `${out}/menu-${name}.jpg`, type: 'jpeg', quality: 90 });
    if (touch) await p.locator('[data-act=car-porsche]:visible').tap(); else { await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); } await p.waitForTimeout(250); say.push(`picked ${await car()}, open ${await b.getAttribute('aria-expanded')}, focus ${await p.evaluate(() => document.activeElement?.dataset?.act)}`);
    await p.locator('[data-act=car-hatchback]:visible').click(); await b.click(); await p.waitForTimeout(150); say.push(`back to sports ${await car()}`); await p.keyboard.press('Escape'); await p.waitForTimeout(100); say.push(`Escape: open ${await b.getAttribute('aria-expanded')}`);
    await b.click(); await p.waitForTimeout(100); await b.click(); await p.waitForTimeout(100); say.push(`twice: open ${await b.getAttribute('aria-expanded')}`);
    if (!touch) { await p.locator('.settings-gear').click(); await p.getByRole('tab', { name: 'Driving' }).click(); await p.waitForTimeout(200); await p.locator('[role=dialog] [data-act=car-sports], dialog [data-act=car-sports]').click().catch(() => {}); await p.waitForTimeout(250); await p.screenshot({ path: `${out}/menu-settings.jpg`, type: 'jpeg', quality: 90 }); }
  }
} catch (e) { console.log('ERROR', String(e).slice(0, 500)); } finally { console.log(say.join('\n')); console.log(errors.size ? [...errors].join('\n') : 'no errors'); await browser.close(); }
