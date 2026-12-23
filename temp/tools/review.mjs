// What the two reviews of 2026-12-23 found, played in Brave. Needs 5173 and 8787. node temp/tools/review.mjs
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, out = 'temp/tools/out/ui', base = 'http://127.0.0.1:5173', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = [], shots = []; let bad = 0; const ok = (n, y, x = '') => { if (!y) bad++; console.log(`${y ? 'ok  ' : 'BAD '} ${n}${x === '' ? '' : ': ' + x}`); };
const page = async (who, w = 1200, h = 675) => { const p = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage(); p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); p.on('console', (e) => { if (e.type() === 'error') errors.push(`${who}: ${e.text().slice(0, 200)}`); }); return p; };
let taken = 0; const shot = async (p, label) => { const f = `${out}/review-${taken++}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 86 }); shots.push([label, f]); };
const name = (p, n) => p.getByPlaceholder('What friends call you').fill(n, { timeout: 40000 });
const ready = (p) => p.waitForFunction(() => window.__game?.lastFrame > 0 && !document.querySelector('.notice'), null, { timeout: 40000 });
const join = async (p, url, n) => { await p.goto(url); await p.locator('[data-act=join]:visible').waitFor({ timeout: 40000 }); await name(p, n); await p.locator('[data-act=join]').click(); await p.locator('[data-act=ready]').waitFor({ timeout: 20000 }); };
const only = process.argv[2]?.split(',');
const parts = {
  /** The page's own style comes late: does the loading screen stay until then? (The built game on the live site.) */
  async style() {
    const p = await page('style'); let came = 0;
    await p.route(/assets\/main-[^/]*\.css/, async (r) => { await new Promise((f) => setTimeout(f, 5000)); came = Date.now(); await r.continue(); });
    await p.goto(process.env.LIVE, { waitUntil: 'commit' }); await p.waitForFunction(() => !document.getElementById('boot') && document.querySelector('[data-act=solo]'), null, { timeout: 40000, polling: 50 });
    ok('the loading screen stays until the style is there', came > 0 && Date.now() >= came && await p.evaluate(() => [...document.querySelectorAll('link[rel=stylesheet]')].every((l) => l.sheet)), `gone ${Date.now() - came} ms after it`);
  },
  async lobby() {
    const [ann, ben, cleo] = await Promise.all(['Ann', 'Ben', 'Cleo'].map((n) => page(n)));
    await ann.goto(`${base}/?tier=low`); await name(ann, 'Ann'); await ready(ann); await ann.locator('[data-act=create]').click(); await ann.waitForURL(/\/r\//); const link = ann.url() + '?tier=low';
    await join(ben, link, 'Ben'); await join(cleo, link, 'Cleo'); await cleo.evaluate(() => __app.currentSession.chooseRole('passenger', { car: 1, seat: 1 })); await cleo.waitForTimeout(900);
    const cars = () => cleo.evaluate(() => JSON.stringify([__game.carView.root.visible, ...__game.remoteViews.map((v, i) => (v?.root.visible ? [i, Math.round(v.root.position.z + __game.originZ)] : null)).filter(Boolean)]));
    ok('riding with Ben: his car in front, Ann behind', await cars() === '[false,[0,13],[1,20]]', await cars()); await ben.context().close(); await cleo.waitForTimeout(1500);
    ok('Ben is away: Ann stands in front, nothing is empty', await cars() === '[false,[0,20]]', await cars()); await shot(cleo, 'Low: the driver Cleo rides with is away');
    // A page that is busy for 7 s right when it connects.
    const dan = await page('Dan'); await dan.goto(link); await dan.locator('[data-act=join]:visible').waitFor({ timeout: 40000 }); await ready(dan); await name(dan, 'Dan');
    await dan.evaluate(() => { document.querySelector('[data-act=join]').click(); const t = performance.now(); while (performance.now() - t < 7000); });
    await dan.locator('[data-act=ready]').waitFor({ timeout: 20000 }).catch(() => {}); ok('busy for 7 s while joining: gets in by itself', await dan.evaluate(() => __app.currentSession?.state.you >= 0 && !__app.currentSession.state.failure)); await shot(dan, 'joined after 7 busy seconds');
    // Both pressed restart within the gap after the start.
    await cleo.evaluate(() => __app.currentSession.chooseRole('driver')); await cleo.waitForTimeout(500); for (const p of [ann, cleo, dan]) await p.locator('[data-act=ready]').click();
    await Promise.all([ann, cleo, dan].map((p) => p.waitForFunction(() => __app.currentSession?.driving && __app.currentSession.runMs() > 200, null, { timeout: 20000 }))); for (const p of [ann, cleo, dan]) await p.keyboard.press('r'); await ann.waitForTimeout(700); await shot(ann, 'all pressed R right after the start');
  },
  async settings() {
    const p = await page('settings'); await p.goto(`${base}/?tier=low`); await ready(p); await p.locator('button[aria-haspopup=dialog], .settings-gear, button[aria-label*=ettings]').first().click(); await p.waitForTimeout(300);
    const open = await p.evaluate(() => !!document.querySelector('dialog[open]')); await p.evaluate(() => __game.renderer.getContext().getExtension('WEBGL_lose_context').loseContext()); await p.waitForTimeout(500);
    ok('graphics driver lost with the settings open: they close, Reload has the focus', open && await p.evaluate(() => !document.querySelector('dialog[open]') && document.activeElement?.textContent === 'Reload')); await shot(p, 'driver lost with the settings open');
    const b = await page('back'); await b.goto(`${base}/?tier=low`); await ready(b); await name(b, 'Bo'); await b.route('**/api/rooms', async (r) => { await new Promise((f) => setTimeout(f, 1500)); await r.continue(); });
    await b.evaluate(() => history.pushState(null, '', '/r/ABC234')); await b.locator('[data-act=create]').click(); await b.waitForTimeout(300); await b.goBack(); await b.waitForTimeout(2500);
    ok('Back while a room is being made: stays in the menu', await b.evaluate(() => __app.currentSession === null && !location.pathname.startsWith('/r/') && !document.querySelector('[data-act=create]').disabled));
  },
  async check() {
    const p = await page('check'); await p.goto(base); await p.locator('.notice', { hasText: 'Checking' }).waitFor({ timeout: 40000 }); await p.waitForFunction(() => __game.benchmark?.works.length >= 32, null, { timeout: 5000, polling: 'raf' }); const n = await p.evaluate(() => { const n = __game.benchmark?.works.length; document.querySelector('[data-act=solo]').click(); return n; }); await p.waitForTimeout(600);
    ok('half a graphics check is not kept', await p.evaluate(() => localStorage.getItem('kindrive.graphicsCheck') === null && __game.mode === 'solo'), `${n} frames`);
  },
  async half() {
    for (const [w, h] of [[960, 1000], [1280, 1360]]) {
      const p = await page('half', w, h); await p.goto(`${base}/?tier=mid&sky=clear-day`); await ready(p); await p.waitForTimeout(700); await shot(p, `menu ${w} x ${h}`);
      if (w === 960) { await name(p, 'Ann'); await p.locator('[data-act=create]').click(); await p.waitForURL(/\/r\//); const q = await page('friend'); await join(q, p.url() + '?tier=low', 'Ben'); await p.waitForTimeout(2500); await shot(p, 'lobby with a friend, 960 x 1000'); }
    }
  },
  async town() {
    const p = await page('town', 1600, 900); await p.goto(`${base}/?solo&tier=high&seed=7&sky=clear-night`); await ready(p);
    const z = await p.evaluate(async () => { const g = __game, r = g.sim.road, m = await import('/src/world/regions.ts'); for (let n = 1; n < 40; n++) if (m.kindOf(r.seed, n) === m.TOWN) return m.regionStart(n) + 500; return -1; }); console.log('town at', z);
    await p.evaluate((z) => { const g = __game, r = g.sim.road, at = r.levelAt(z, -5), yaw = Math.atan(r.lateralSlope(z)); g.sim.restoreCar({ px: at.x, py: at.y + 0.6, pz: z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), vx: 0, vy: 0, vz: 25, wx: 0, wy: 0, wz: 0 }); g.afterRestart(); }, z);
    await p.waitForTimeout(2500); await shot(p, 'town at night, High'); await p.keyboard.press('c'); await p.waitForTimeout(900); await shot(p, 'from the seat');
  },
};
try {
  await Promise.all((only ?? ['style', 'settings', 'check']).map((k) => parts[k]().catch((e) => { bad++; console.log('ERROR', k, String(e?.stack ?? e).slice(0, 400)); })));
  if (!only) { await parts.lobby().catch((e) => { bad++; console.log('ERROR lobby', String(e?.stack ?? e).slice(0, 400)); }); await parts.half().catch((e) => { bad++; console.log('ERROR half', String(e?.stack ?? e).slice(0, 400)); }); }
} finally {
  const sheet = await (await browser.newContext()).newPage(); await sheet.setViewportSize({ width: 1920, height: 200 });
  await sheet.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(3,632px);gap:4px">${shots.map(([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}"><figcaption>${t}</figcaption></figure>`).join('')}</body>`);
  await sheet.screenshot({ path: `${out}/sheet-review.jpg`, type: 'jpeg', quality: 86, fullPage: true }); console.log(errors.length ? [...new Set(errors)].slice(0, 8).join('\n') : 'no errors', bad ? `${bad} BAD` : 'all ok'); await browser.close();
}
