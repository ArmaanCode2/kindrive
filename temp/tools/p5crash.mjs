// Phase 5: a crash in Brave, seen by a friend with a direct link: how long after the crash the friend's screen
// throws the ragdolls, and how long until the room confirms. SLOW=ms delays everything a player gets from the room
// (default 1000), as on the way over Europe. Usage: node temp/tools/p5crash.mjs [baseUrl] [outDir]
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, slow = Number(process.env.SLOW ?? 1000);
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href);
const { chromium } = m.default ?? m;
const base = process.argv[2] ?? 'http://127.0.0.1:5173', out = process.argv[3] ?? 'temp/tools/out/p5-crash'; mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: false,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const NAMES = ['Ann', 'Ben', 'Cat'], logs = {}; const redact = (s) => s.replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, 'IPv4');
async function player(i) {
  const page = await (await browser.newContext({ viewport: { width: 800, height: 500 } })).newPage(); logs[NAMES[i]] = [];
  page.on('console', (e) => logs[NAMES[i]].push(`[${e.type()}] ${redact(e.text())}`)); page.on('pageerror', (e) => logs[NAMES[i]].push(`[pageerror] ${e.message}`));
  await page.addInitScript((slow) => { // what the room says arrives late, in order
    const d = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'onmessage');
    Object.defineProperty(WebSocket.prototype, 'onmessage', { set(f) { d.set.call(this, f && ((e) => setTimeout(() => f.call(this, e), slow))); }, get() { return d.get.call(this); } });
    window.__seen = []; const wait = setInterval(() => { const g = window.__game; if (!g?.crash) return; clearInterval(wait); const sim = g.crashSim, eject = sim.ejectOccupants.bind(sim);
      sim.ejectOccupants = (c, seed, seats, own) => { __seen.push({ at: Date.now(), what: 'ragdolls', seed, seats: [...seats].join(), own }); return eject(c, seed, seats, own); };
      const s = () => __app.currentSession; let had = false; setInterval(() => { const p = s()?.state.room?.players.find((x) => x.id === 0); if (!had && p?.status === 'out') { had = true; __seen.push({ at: Date.now(), what: 'room says out' }); } }, 5); }, 50);
  }, slow);
  return page;
}
try {
  const a = await player(0), b = await player(1), c = await player(2), pages = [a, b, c];
  await a.goto(`${base}/?tier=low`); await a.getByPlaceholder('What friends call you').fill('Ann'); await a.getByRole('button', { name: 'Create room' }).click();
  await a.waitForURL(/\/r\/[A-Z0-9]{6}/, { timeout: 20000 }); const code = new URL(a.url()).pathname.split('/').pop();
  for (const [i, p] of [[1, b], [2, c]]) { await p.goto(`${base}/r/${code}?tier=low`); await p.getByPlaceholder('What friends call you').fill(NAMES[i]); await p.getByRole('button', { name: 'Join', exact: true }).click(); }
  await c.locator('button[data-car="0"][data-seat="1"]').click({ timeout: 20000 });
  await a.waitForTimeout(3000 + slow);
  for (const p of pages) await p.getByRole('button', { name: /ready/i }).first().click();
  await a.waitForTimeout(4500 + 2 * slow);
  await a.keyboard.down('w'); await b.keyboard.down('w'); await a.waitForTimeout(4500); await a.keyboard.down('a'); await a.waitForFunction(() => __seen.some((x) => x.own), null, { timeout: 15000 });
  await b.waitForTimeout(300); await b.screenshot({ path: `${out}/Ben-0.3s-after.png` }); await c.screenshot({ path: `${out}/Cat-rider-0.5s-after.png` });
  await a.keyboard.up('a'); await a.keyboard.up('w'); await b.waitForTimeout(3500 + slow);
  const seen = await Promise.all(pages.map((p) => p.evaluate(() => __seen))); const t0 = seen[0].find((x) => x.own).at;
  seen.forEach((s, i) => console.log(NAMES[i], s.map((x) => `${x.what}${x.seats !== undefined ? ` (seed ${x.seed}, seats ${x.seats})` : ''} after ${x.at - t0} ms`).join(' | ')));
  await c.screenshot({ path: `${out}/Cat-later.png` });
} catch (e) { console.log('ERROR', redact(String(e?.stack ?? e)).slice(0, 700)); } finally {
  for (const [n, l] of Object.entries(logs)) { const bad = l.filter((x) => /error|warning/i.test(x) && !/GPU stall|GL Driver/i.test(x)); console.log(n, 'errors or warnings:', bad.length ? bad.slice(0, 5) : 'none'); }
  await browser.close();
}
