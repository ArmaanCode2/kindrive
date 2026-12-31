// A look at a finished build as players get it: nothing of the game can be reached from outside there, so all of it goes through buttons and keys.
// Serve it first: npx wrangler dev --port 8787 --ip 127.0.0.1. Then BASE=http://127.0.0.1:8787 CARS=alto,wrangler,nano,ferrari node temp/tools/finished.mjs [parts]
//   parts: first (the first start on Low with an empty profile: how long, the longest standstill), cars (each car alone on High: from outside and from the seat), room (a police chase of two, High and Medium; ROOM=amg,m4: their cars), bomb (a round of two to its end), duo (one car). The first three if none is named.
// Pictures: temp/tools/out/finished/. Fails on any error in the console, any answer from 400 on.
import { pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:8787', parts = (process.argv[2] ?? 'first,cars,room').split(','), cars = (process.env.CARS ?? 'alto,wrangler,nano,ferrari').split(','), out = 'temp/tools/out/finished'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, KIND = { swift: 'hatchback', alto: 'hatchback', fortuner: 'heavy', scorpio: 'heavy', wrangler: 'heavy', brz: 'sports', porsche: 'sports', m8: 'sports', nano: 'sports', ferrari: 'sports', m4: 'sports', amg: 'sports' };
const launch = () => chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = new Set(), sheet = [];
const page = async (b, name, W = 1280, H = 720) => {
  const p = await (await b.newContext({ viewport: { width: W, height: H } })).newPage(); p.setDefaultTimeout(60000);
  p.on('pageerror', (e) => errors.add(`${name}: ${e.message.slice(0, 300)}`)); p.on('console', (e) => { if (e.type() === 'error') errors.add(`${name}: ${e.text().slice(0, 300)}`); }); p.on('response', (r) => { if (r.status() >= 400) errors.add(`${name}: ${r.status()} ${r.url()}`); });
  await p.addInitScript(() => { let last = 0; window.__gap = 0; const go = (t) => { if (last) window.__gap = Math.max(window.__gap, t - last); last = t; requestAnimationFrame(go); }; requestAnimationFrame(go); }); return p;
};
const shot = async (p, label) => { sheet.push([label, (await p.screenshot({ path: `${out}/${label.replace(/[^a-zA-Z]+/g, '-')}.jpg`, type: 'jpeg', quality: 92 })).toString('base64')]); };
const gap = (p) => p.evaluate(() => { const g = Math.round(window.__gap); window.__gap = 0; return g; });
const pick = async (p, id) => { const b = p.locator(`[data-act=car-${KIND[id]}]:visible`).first(); await b.waitFor(); await b.click(); await p.waitForTimeout(150); if (await b.getAttribute('aria-expanded') !== 'true') await b.click(); await p.locator(`[data-act=car-${id}]:visible`).first().click(); };
const jobs = {
  first: async (b) => {
    const p = await page(b, 'first start'), t = Date.now(); await p.goto(`${base}/?tier=low`); await p.locator('[data-act=solo]:visible').waitFor(); const menu = Date.now() - t; await p.waitForTimeout(1500); console.log(`first start on Low: menu after ${menu} ms, longest standstill ${await gap(p)} ms`);
    const s = Date.now(); await p.locator('[data-act=solo]:visible').click(); await p.keyboard.down('w'); await p.waitForFunction(() => /[1-9]\d* ?km\/h|km\/h\s*[1-9]/i.test(document.body.innerText)).catch(() => errors.add('first start: no speed is shown')); console.log(`  drives ${Date.now() - s} ms after "Solo drive"`); await p.waitForTimeout(5000); console.log(`  longest standstill of the drive ${await gap(p)} ms`); await shot(p, 'first start on Low');
  },
  cars: async (b) => {
    // (AT_ONCE=1 for the times: two side by side slow each other down.)
    const queue = [...cars]; await Promise.all(Array.from({ length: Number(process.env.AT_ONCE ?? 2) }, async () => { for (let id = queue.shift(); id; id = queue.shift()) {
      const p = await page(b, id); await p.goto(`${base}/?tier=high&sky=clear-day`); await p.locator('[data-act=solo]:visible').waitFor(); await pick(p, id); await p.waitForTimeout(3500); const menu = await gap(p); await shot(p, `${id}, menu`); await gap(p);
      await p.locator('[data-act=solo]:visible').click(); await p.keyboard.down('w'); await p.waitForFunction(() => /[1-9]\d* ?km\/h|km\/h\s*[1-9]/i.test(document.body.innerText)).catch(() => errors.add(`${id}: no speed is shown`)); const start = await gap(p); await p.waitForTimeout(4500); const drive = await gap(p); await shot(p, `${id}, driving`); await gap(p); await p.keyboard.press('c'); await p.waitForTimeout(250); await p.keyboard.press('c'); /* (far, then the seat) */ await p.waitForTimeout(900); const seat = await gap(p); await shot(p, `${id}, from the seat`); console.log(`${id}: longest standstill in the menu ${menu} ms, at the start ${start}, on the drive ${drive}, on the way to the seat ${seat}`); await p.context().close();
    } }));
  },
  room: async (b) => {
    const ann = await page(b, 'Ann'), ben = await page(b, 'Ben'); await ann.goto(`${base}/?tier=high`); await ann.locator('[data-act=create]:visible').waitFor(); await pick(ann, process.env.ROOM?.split(',')[0] ?? 'ferrari'); await ann.getByPlaceholder('What friends call you').fill('Ann'); await ann.locator('[data-act=create]').click(); await ann.waitForURL(/\/r\//);
    await ben.goto(`${ann.url().split('?')[0]}?tier=mid`); await ben.locator('[data-act=join]:visible').waitFor(); await pick(ben, process.env.ROOM?.split(',')[1] ?? 'wrangler'); await ben.getByPlaceholder('What friends call you').fill('Ben'); await ben.locator('[data-act=join]').click(); await ben.locator('[data-act=ready]').waitFor();
    await ann.locator('[data-act=mode]').selectOption('chase'); await ben.waitForFunction(() => document.querySelector('[data-act=mode]')?.value === 'chase'); await ann.waitForTimeout(3500); await shot(ann, 'lobby, chase');
    for (const p of [ann, ben]) await p.locator('[data-act=ready]').click(); await ann.waitForTimeout(5500); await Promise.all([ann, ben].map((p) => p.keyboard.down('w'))); await ann.waitForTimeout(7000); await shot(ann, 'chase, Ann'); await shot(ben, 'chase, Ben'); await ann.waitForTimeout(6000); await shot(ann, 'chase, Ann, later'); await shot(ben, 'chase, Ben, later');
    console.log(`room: a chase of two; longest standstill Ann ${await gap(ann)} ms, Ben ${await gap(ben)} ms`);
  },
  bomb: async (b) => {
    const [ann, ben] = await two(b, 'bomb'); await Promise.all([ann, ben].map((p) => p.keyboard.down('w'))); const says = (re, ms) => ann.waitForFunction((re) => new RegExp(re).test(document.body.innerText), re, { timeout: ms, polling: 50 });
    await says('ou have the bomb|has the bomb', 25000); await ann.waitForTimeout(500); await shot(ann, 'bomb, Ann'); await shot(ben, 'bomb, Ben');
    await says('went off|blew up', 75000); await Promise.all([shot(ann, 'bang, Ann'), shot(ben, 'bang, Ben')]); await ann.locator('.panel.results:visible').waitFor({ timeout: 25000 }); await shot(ann, 'bomb, results');
    console.log(`bomb: a round of two to its end; longest standstill Ann ${await gap(ann)} ms, Ben ${await gap(ben)} ms`);
  },
  duo: async (b) => {
    const [ann, ben] = await two(b, 'duo'); await shot(ann, 'duo, Ann, start'); await shot(ben, 'duo, Ben, start'); await Promise.all([ann, ben].map((p) => p.keyboard.down('w'))); await ann.waitForTimeout(9000); await Promise.all([shot(ann, 'duo, Ann'), shot(ben, 'duo, Ben')]);
    console.log(`duo: one car, two drivers; longest standstill Ann ${await gap(ann)} ms, Ben ${await gap(ben)} ms`);
  },
};
/** Ann (High) and Ben (Medium) in a room, ready in this mode, right before its start. */
async function two(b, mode) {
  const ann = await page(b, 'Ann'), ben = await page(b, 'Ben'); await ann.goto(`${base}/?tier=high`); await ann.getByPlaceholder('What friends call you').fill('Ann'); await ann.locator('[data-act=create]:visible').click(); await ann.waitForURL(/\/r\//);
  await ben.goto(`${ann.url().split('?')[0]}?tier=mid`); await ben.locator('[data-act=join]:visible').waitFor(); await ben.getByPlaceholder('What friends call you').fill('Ben'); await ben.locator('[data-act=join]').click(); await ben.locator('[data-act=ready]').waitFor();
  await ann.locator('[data-act=mode]').selectOption(mode); await ben.waitForFunction((m) => document.querySelector('[data-act=mode]')?.value === m, mode); await ann.waitForTimeout(3000); await shot(ann, `lobby, ${mode}`); await gap(ann); await gap(ben);
  for (const p of [ann, ben]) await p.locator('[data-act=ready]').click(); await ann.waitForTimeout(2500); return [ann, ben];
}
for (const k of parts) { const b = await launch(); try { await jobs[k](b); } catch (e) { errors.add(`${k}: ${String(e?.stack ?? e).slice(0, 400)}`); } finally { await b.close(); } }
const b = await launch(); try { const s = await (await b.newContext({ viewport: { width: 1920, height: 200 } })).newPage(); await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:14px sans-serif;display:grid;grid-template-columns:repeat(3,1fr);gap:4px">${sheet.map(([t, d]) => `<div><img style="width:100%;display:block" src="data:image/jpeg;base64,${d}">${t}</div>`).join('')}`); const f = `${out}/${parts.join('-')}.jpg`; await s.screenshot({ path: f, type: 'jpeg', quality: 88, fullPage: true }); console.log(f, readFileSync(f).length); } finally { await b.close(); }
console.log(errors.size ? `ERRORS\n${[...errors].slice(0, 10).join('\n')}` : 'no errors'); process.exitCode = errors.size ? 1 : 0;
