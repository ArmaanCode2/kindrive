// Phase 3 end-to-end check in Brave against the local servers (npm run server:dev, npm run dev):
// a driver (Ann), a passenger in Ann's seat 1 (Ben) and a spectator (Cat) in one room.
// Usage: node p3check.mjs [baseUrl] [outDir]
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PW = 'C:/Users/armaa/AppData/Local/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js';
const BRAVE = 'C:/Users/armaa/AppData/Local/BraveSoftware/Brave-Browser/Application/brave.exe';
const pwMod = await import(pathToFileURL(PW).href);
const { chromium } = pwMod.default ?? pwMod;
const base = process.argv[2] ?? 'http://127.0.0.1:5173';
const out = process.argv[3] ?? 'out/p3';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: BRAVE, headless: false,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--force_low_power_gpu',
    '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--autoplay-policy=no-user-gesture-required'],
});
const result = { steps: [], logs: {} };
const step = (name, value) => { result.steps.push({ name, value }); console.log(name, JSON.stringify(value).slice(0, 400)); };
const text = (p) => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 500));
const km = (p) => p.evaluate(() => Number((document.body.innerText.match(/·\s*([\d.]+)\s*km(?!\/)/) ?? [])[1] ?? NaN));
const shot = (p, f) => p.screenshot({ path: join(out, f) });

async function player(name) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const page = await ctx.newPage();
  result.logs[name] = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') result.logs[name].push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => result.logs[name].push(`[pageerror] ${e.message}`));
  return page;
}
async function joinRoom(page, code, nick) {
  await page.goto(`${base}/r/${code}`);
  const n = page.getByPlaceholder('What friends call you');
  if (await n.isVisible().catch(() => false)) await n.fill(nick);
  await page.getByRole('button', { name: 'Join', exact: true }).click();
}

try {
  const a = await player('Ann');
  await a.goto(`${base}/`);
  await a.getByPlaceholder('What friends call you').fill('Ann');
  await a.getByRole('button', { name: 'Create room' }).click();
  await a.waitForURL(/\/r\/[A-Z0-9]{6}/, { timeout: 15000 });
  const code = new URL(a.url()).pathname.split('/').pop();
  step('room', code);

  const b = await player('Ben');
  await joinRoom(b, code, 'Ben');
  await b.locator('button[data-car="0"][data-seat="1"]').click({ timeout: 15000 });
  const c = await player('Cat');
  await joinRoom(c, code, 'Cat');
  await c.getByRole('button', { name: 'Spectate' }).first().click({ timeout: 15000 });
  await a.waitForTimeout(1500);
  step('lobby Ann', await text(a));
  await shot(a, '01-lobby-Ann.png');
  await shot(b, '01-lobby-Ben.png');

  for (const p of [a, b, c]) await p.getByRole('button', { name: /ready/i }).first().click();
  await a.waitForTimeout(4500);
  step('run Ann', await text(a));
  step('run Ben', await text(b));
  step('run Cat', await text(c));

  await a.keyboard.down('w');
  await a.waitForTimeout(3000);
  await b.keyboard.press('g'); // hazards from the back seat
  await b.keyboard.press('h'); // horn
  await a.waitForTimeout(2500);
  await shot(a, '02-driving-Ann.png');
  await shot(b, '02-riding-Ben.png');
  await shot(c, '02-spectating-Cat.png');
  await c.keyboard.press('c');
  await c.waitForTimeout(800);
  await shot(c, '03-spectating-Cat-cam2.png');
  await c.keyboard.press('c');
  await c.waitForTimeout(800);
  await shot(c, '04-spectating-Cat-cam3.png');
  await b.keyboard.press('c');
  await b.waitForTimeout(800);
  await shot(b, '03-riding-Ben-chase.png');
  const before = await km(a);
  step('Ann km before reload', before);
  await a.keyboard.up('w');

  // Ann reloads mid-run: the car must come back where it was, not at the start.
  await a.reload();
  await a.waitForTimeout(6000);
  const after = await km(a);
  step('Ann km after reload', after);
  step('Ann after reload', await text(a));
  await shot(a, '05-Ann-after-reload.png');

  await b.keyboard.press('Escape');
  await b.waitForTimeout(600);
  step('Ben run menu', await text(b));
  await shot(b, '06-Ben-run-menu.png');
  await b.keyboard.press('Escape');
} catch (e) {
  step('ERROR', String(e?.stack ?? e));
} finally {
  writeFileSync(join(out, 'p3-result.json'), JSON.stringify(result, null, 2));
  await browser.close();
}
