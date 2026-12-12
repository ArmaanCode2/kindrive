// Two-player browser check in Brave against the local servers (npm run server:dev and npm run dev).
// Usage: node mp.mjs [baseUrl] [outDir]
// Player A creates a room from the menu, player B joins by link, both ready, drive, A hides its tab,
// both vote restart, then the room is filled with headless clients and a third browser gets "full".
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PW = 'C:/Users/armaa/AppData/Local/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js';
const BRAVE = 'C:/Users/armaa/AppData/Local/BraveSoftware/Brave-Browser/Application/brave.exe';
const pwMod = await import(pathToFileURL(PW).href);
const { chromium } = pwMod.default ?? pwMod;

const base = process.argv[2] ?? 'http://127.0.0.1:5173';
const out = process.argv[3] ?? 'out/mp';
mkdirSync(out, { recursive: true });
const wsBase = base.replace(/^http/, 'ws');

const browser = await chromium.launch({
  executablePath: BRAVE, headless: false,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--force_low_power_gpu',
    // Two windows overlap; keep both rendering (Windows occlusion would otherwise hide one).
    '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling'],
});
const result = { steps: [], logs: {} };
const step = (name, value) => { result.steps.push({ name, value }); console.log(name, JSON.stringify(value)); };

async function player(name) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const page = await ctx.newPage();
  result.logs[name] = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') result.logs[name].push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => result.logs[name].push(`[pageerror] ${e.message}`));
  return page;
}
const text = (p) => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 600));
const shot = (p, f) => p.screenshot({ path: join(out, f) });
async function hold(p, key, ms) { await p.keyboard.down(key); await p.waitForTimeout(ms); await p.keyboard.up(key); }

try {
  const a = await player('A');
  await a.goto(`${base}/`);
  await a.getByPlaceholder('What friends call you').fill('Ann');
  await a.getByRole('button', { name: 'Create room' }).click();
  await a.waitForURL(/\/r\/[A-Z0-9]{6}/, { timeout: 15000 });
  const code = new URL(a.url()).pathname.split('/').pop();
  step('room created', code);

  const b = await player('B');
  await b.goto(`${base}/r/${code}`);
  const nick = b.getByPlaceholder('What friends call you');
  if (await nick.isVisible().catch(() => false)) await nick.fill('Ben');
  await b.getByRole('button', { name: 'Join', exact: true }).click();
  await b.getByText('Ann').first().waitFor({ timeout: 15000 });
  await a.getByText('Ben').first().waitFor({ timeout: 15000 });
  step('lobby A', await text(a));
  step('lobby B', await text(b));
  await shot(a, '01-lobby-A.png');
  await shot(b, '01-lobby-B.png');

  await a.getByRole('button', { name: 'Ready' }).click();
  await b.getByRole('button', { name: 'Ready' }).click();
  await a.waitForTimeout(1200);
  step('countdown A', await text(a));
  await shot(a, '02-countdown-A.png');
  await a.waitForTimeout(3000);

  // Both hold W straight for 7 s; sample speeds every second.
  const speed = (p) => p.evaluate(() => (document.body.innerText.match(/(\d+)\s*km\/h/) ?? [])[1]);
  await a.keyboard.down('w'); await b.keyboard.down('w');
  const samples = [];
  for (let i = 0; i < 7; i++) {
    await a.waitForTimeout(1000);
    samples.push({ t: i + 1, A: await speed(a), B: await speed(b) });
    if (i === 1) { await shot(a, '03a-A.png'); await shot(b, '03a-B.png'); }
  }
  await a.keyboard.up('w'); await b.keyboard.up('w');
  step('speeds holding W', samples);
  await shot(a, '03-driving-A.png');
  await shot(b, '03-driving-B.png');
  if (process.env.DRIVE_ONLY) throw new Error('drive-only run done');
  // A hides its tab for 4 s.
  const setHidden = (h) => a.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, h);
  await setHidden(true);
  await b.waitForTimeout(2500);
  step('B while A hidden', await text(b));
  await shot(b, '04-A-hidden-seen-by-B.png');
  await b.waitForTimeout(1500);
  await setHidden(false);
  await a.waitForTimeout(1500);
  step('A after resume', await text(a));

  // Restart vote: A presses, B sees 1 of 2; B presses, a new run counts down.
  await a.keyboard.press('r');
  await b.waitForTimeout(1000);
  step('B after A votes', await text(b));
  await shot(b, '05-vote-B.png');
  await b.keyboard.press('r');
  await a.waitForTimeout(1200);
  step('A after both vote', await text(a));
  await shot(a, '06-new-run-A.png');
  await a.waitForTimeout(3500);

  // Fill the room with headless clients, then a third browser must see the room as full.
  const fillers = [];
  // Fillers must send the site's build id (a deployed room refuses 'dev').
  const build = await fetch(`${base}/build-id.txt`).then((r) => (r.ok ? r.text() : 'dev')).catch(() => 'dev');
  for (let i = 0; i < 6; i++) {
    const ws = new WebSocket(`${wsBase}/ws/${code}`);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.send(JSON.stringify({ t: 'hello', v: 1, nickname: `Filler${i}`, clientId: `filler-${i}-${Date.now()}`, build: build.trim() }));
    fillers.push(ws);
  }
  await a.waitForTimeout(1000);
  const c = await player('C');
  await c.goto(`${base}/r/${code}`);
  const nickC = c.getByPlaceholder('What friends call you');
  if (await nickC.isVisible().catch(() => false)) await nickC.fill('Cat');
  await c.getByRole('button', { name: 'Join', exact: true }).click();
  await c.waitForTimeout(3000);
  step('C when room is full', await text(c));
  await shot(c, '07-full-C.png');
  for (const ws of fillers) ws.close();
} catch (e) {
  step('ERROR', String(e?.stack ?? e));
} finally {
  writeFileSync(join(out, 'mp-result.json'), JSON.stringify(result, null, 2));
  await browser.close();
}
