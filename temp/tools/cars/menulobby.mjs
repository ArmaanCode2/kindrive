// The list of cars in the start menu and in the lobby, on big, small and phone windows: is every car in sight, can it be picked, does it stand there afterwards? And a lobby of eight with the newest cars.
// Needs the page and the room server (8787). LOBBY=1: the lobby alone; FRIENDS=3: with so many. BASE=http://127.0.0.1:5173 node temp/tools/cars/menulobby.mjs: one sheet, temp/tools/out/cars/menulobby.jpg
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:5173', out = 'temp/tools/out/cars'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = new Set(), shots = [], KINDS = { hatchback: ['swift', 'alto'], heavy: ['fortuner', 'scorpio', 'wrangler'], sports: ['brz', 'porsche', 'm8', 'nano', 'ferrari', 'm4', 'amg'] };
const page = async (width, height, hasTouch = false) => { const p = await (await browser.newContext({ viewport: { width, height }, hasTouch })).newPage(); p.setDefaultTimeout(60000); p.on('pageerror', (e) => errors.add(e.message.slice(0, 300))); p.on('console', (e) => { if (e.type() === 'error') errors.add(e.text().slice(0, 200)); }); return p; };
const shot = async (p, label) => { shots.push([label, (await p.screenshot({ type: 'jpeg', quality: 88 })).toString('base64')]); };
/** Opens a list and says which of its cars do not lie whole in the window, or under something else. */
const open = async (p, kind) => {
  const b = p.locator(`[data-act=car-${kind}]:visible`).first(); await b.scrollIntoViewIfNeeded(); if (await b.getAttribute('aria-expanded') !== 'true') { await b.click(); await p.waitForTimeout(150); }
  if (await b.getAttribute('aria-expanded') !== 'true') { await b.click(); await p.waitForTimeout(150); }
  return p.evaluate((ids) => ids.filter((id) => { const e = [...document.querySelectorAll(`[data-act=car-${id}]`)].find((x) => x.offsetParent !== null || x.closest(':popover-open')); if (!e) return true; const r = e.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth || r.height < 20 || !(top === e || e.contains(top)); }), KINDS[kind]);
};
try {
  for (const [name, w, h, touch] of process.env.LOBBY ? [] : [['1280 x 720', 1280, 720], ['1024 x 640', 1024, 640], ['phone', 390, 780, true], ['phone, lying', 844, 390, true]]) {
    const p = await page(w, h, touch); await p.goto(`${base}/?tier=low&sky=clear-day`); await p.waitForFunction(() => window.__game?.mode === 'menu'); await p.waitForTimeout(600);
    for (const kind of Object.keys(KINDS)) {
      const hidden = await open(p, kind); console.log(`${name}, ${kind}: ${hidden.length ? `NOT IN SIGHT ${hidden}` : 'all in sight'}`); if (kind === 'sports') await shot(p, `menu, ${name}`);
      for (const id of KINDS[kind]) { await open(p, kind); await p.locator(`[data-act=car-${id}]:visible`).first().click(); const is = await p.evaluate(() => __store.get().driving.car); if (is !== id) console.log(`${name}: picked ${id}, got ${is}`); await p.waitForFunction((x) => __game.carView.carId === x, id, { timeout: 20000 }).catch(() => console.log(`${name}: ${id} is not shown after 20 s`)); }
    }
    await p.context().close();
  }
  const ann = await page(1024, 640); await ann.goto(`${base}/?tier=high`); await ann.locator('[data-act=solo]:visible').waitFor(); await ann.getByPlaceholder('What friends call you').fill('Ann'); await ann.locator('[data-act=create]').click(); await ann.waitForURL(/\/r\//);
  const cars = ['alto', 'm4', 'nano', 'amg', 'm4', 'amg', 'wrangler'], kindOf = (id) => Object.keys(KINDS).find((k) => KINDS[k].includes(id));
  for (const [i, id] of cars.slice(0, Number(process.env.FRIENDS ?? 7)).entries()) { const p = await page(480, 320); await p.goto(ann.url() + '?tier=low'); await p.locator('[data-act=join]:visible').waitFor(); await open(p, kindOf(id)); await p.locator(`[data-act=car-${id}]:visible`).first().click(); await p.getByPlaceholder('What friends call you').fill(['Ben', 'Cleo', 'Dan', 'Eva', 'Finn', 'Gus', 'Hana'][i]); await p.locator('[data-act=join]').click(); await p.locator('[data-act=ready]').waitFor(); }
  const hidden = await open(ann, 'sports'); console.log(`lobby 1024 x 640, sports: ${hidden.length ? `NOT IN SIGHT ${hidden}` : 'all in sight'}`); await shot(ann, 'lobby, 1024 x 640, the list open');
  await ann.locator('[data-act=car-amg]:visible').first().click(); await ann.waitForTimeout(9000); await shot(ann, 'lobby of eight, 1024 x 640'); await ann.setViewportSize({ width: 1600, height: 900 }); await ann.waitForTimeout(1500); await shot(ann, 'lobby of eight, 1600 x 900');
  const sheet = await page(1920, 200); await sheet.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:flex;flex-wrap:wrap;gap:4px">${shots.map(([t, d]) => `<figure style="margin:0"><img style="height:520px;display:block" src="data:image/jpeg;base64,${d}"><figcaption>${t}</figcaption></figure>`).join('')}</body>`);
  await sheet.screenshot({ path: `${out}/menulobby.jpg`, type: 'jpeg', quality: 88, fullPage: true }); console.log(`${out}/menulobby.jpg`);
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 700)); } finally { console.log(errors.size ? [...errors].slice(0, 8).join('\n') : 'no errors'); await browser.close(); }
