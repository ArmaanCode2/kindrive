// The start of the built game (dist, served by the room server on 8787): slow line, a file that does not come, a second visit, a driver reset. node temp/tools/loading.mjs
import { pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, out = 'temp/tools/out/ui', base = process.env.BASE ?? 'http://127.0.0.1:8787'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const shots = [], say = (...a) => console.log(...a);
const open = async (ctx, who) => { const p = await ctx.newPage(); p.on('pageerror', (e) => say(who, 'ERROR', e.message)); p.on('console', (e) => { if (e.type() === 'error' || e.type() === 'warning') say(who, e.type(), e.text().slice(0, 160)); }); return p; };
let taken = 0; const shot = async (p, label) => { const f = `${out}/load-${taken++}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 88 }); shots.push([label, f]); };
const view = { viewport: { width: 1200, height: 675 } };
const slow = async () => {
  const ctx = await browser.newContext(view), p = await open(ctx, 'slow'), cdp = await ctx.newCDPSession(p);
  await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: 2.2e6, uploadThroughput: 1e6 });
  await p.goto(base, { waitUntil: 'commit' });
  const texts = new Set(); for (let i = 0; i < 80; i++) { const t = await p.evaluate(() => document.getElementById('boot-text')?.textContent ?? null).catch(() => ''); if (t === null) { await shot(p, 'menu before the road is ready'); break; } if (t && !texts.has(t)) { texts.add(t); if (texts.size === 1 || texts.size === 4) await shot(p, `slow line: ${t}`); } await p.waitForTimeout(60); }
  await p.locator('.notice', { hasText: 'Checking' }).waitFor({ timeout: 30000 }).then(() => p.waitForTimeout(700)).then(() => shot(p, 'first visit: the graphics check')).catch(() => say('no graphics check seen'));
  say('slow line said:', [...texts].join(' | ')); 
  await p.waitForFunction(() => window.__game?.mode === 'menu' && !document.querySelector('.notice'), null, { timeout: 40000 }); await p.waitForTimeout(1500);
  say('kept check:', await p.evaluate(() => localStorage.getItem('kindrive.graphicsCheck')?.replace(/"where":"[^"]*"/, '"where":...'))); say('car level', await p.evaluate(() => [__game.tier.name, __game.heroLevel, __game.finerOwed]));
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const seen = []; await p.exposeFunction('__saw', (t) => { if (!seen.includes(t)) seen.push(t); }); await p.addInitScript(() => { new MutationObserver(() => document.querySelectorAll('.notice').forEach((n) => window.__saw(n.textContent))).observe(document, { childList: true, subtree: true }); });
  await p.reload(); await p.waitForFunction(() => window.__game && !document.querySelector('.notice') && __game.lastFrame > 0, null, { timeout: 40000 }); await p.waitForTimeout(600); say('second visit showed:', seen.join(' | ')); await shot(p, 'second visit');
  await p.evaluate(() => { const g = __game.renderer.getContext(); window.__lose = g.getExtension('WEBGL_lose_context'); __lose.loseContext(); }); await p.waitForTimeout(500); await shot(p, 'graphics driver reset');
  const again = p.waitForEvent('load', { timeout: 8000 }).then(() => 'reloaded by itself', () => 'no reload'); await p.evaluate(() => __lose.restoreContext()); say('driver back:', await again); await ctx.close();
};
const missing = async () => {
  const ctx = await browser.newContext(view), p = await open(ctx, 'missing'); let asked = 0;
  await p.route(/assets\/cars-/, (r) => { asked++; return r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' }); }); await p.goto(base, { waitUntil: 'commit' });
  await p.locator('#boot-again').waitFor({ state: 'visible', timeout: 15000 }).catch(() => say('no button')); say('missing file: asked', asked, 'times'); await shot(p, 'a file did not come');
  await p.unroute(/assets\/cars-/); await p.locator('#boot-again').click(); await p.locator('[data-act=solo]:visible').waitFor({ timeout: 30000 }); say('Try again works'); await ctx.close();
};
try {
  await Promise.all([slow().catch((e) => say('slow', String(e).slice(0, 300))), missing().catch((e) => say('missing', String(e).slice(0, 300)))]);
  const sheet = await (await browser.newContext()).newPage(); await sheet.setViewportSize({ width: 1920, height: 200 });
  await sheet.setContent(`<body style="margin:4px;background:#555;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(3,632px);gap:4px">${shots.map(([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}"><figcaption>${t}</figcaption></figure>`).join('')}</body>`);
  await sheet.screenshot({ path: `${out}/sheet-loading.jpg`, type: 'jpeg', quality: 86, fullPage: true }); say(`${out}/sheet-loading.jpg`);
} finally { await browser.close(); }
