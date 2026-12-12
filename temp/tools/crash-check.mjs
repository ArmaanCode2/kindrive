// P4 render check in Brave against the crash harness (crash-harness.html) on a local Vite server.
// Usage: node crash-check.mjs [baseUrl] [outDir]   (default http://127.0.0.1:5182, out/crash)
// Screenshots: ragdoll camera mid-flight and landed, an overview with 8 ragdolls, chips and ghost wrecks,
// the shattered windshield from outside, cracked and shattered from the cockpit, the Low tier. Measures
// the world-pass draw calls each piece adds, and the crash frame in a real-time run (warm and cold).
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PW = 'C:/Users/armaa/AppData/Local/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js';
const BRAVE = 'C:/Users/armaa/AppData/Local/BraveSoftware/Brave-Browser/Application/brave.exe';
const pwMod = await import(pathToFileURL(PW).href);
const { chromium } = pwMod.default ?? pwMod;

const base = process.argv[2] ?? 'http://127.0.0.1:5182';
const out = process.argv[3] ?? 'out/crash';
mkdirSync(out, { recursive: true });
const page0 = `${base}/temp/tools/crash-harness.html`;
const result = { shots: [], measures: {}, timing: {}, logs: [] };

const browser = await chromium.launch({ executablePath: BRAVE, headless: false, args: ['--use-angle=d3d11'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') result.logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => result.logs.push(`[pageerror] ${e.message}`));
  const open = async (query) => {
    await page.goto(`${page0}?${query}`);
    await page.waitForFunction(() => !!window.__crash, null, { timeout: 30000 });
  };
  const advanceTo = (t) => page.evaluate((t) => window.__crash.advance(t - window.__crash.stats().t), t);
  const shot = async (name, query, t, measure = false) => {
    await open(query);
    await advanceTo(t);
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(out, name) });
    const stats = await page.evaluate(() => window.__crash.stats());
    result.shots.push({ name, query, stats });
    if (measure) result.measures[name] = await page.evaluate(() => window.__crash.measure());
    console.log(name, JSON.stringify(stats), measure ? JSON.stringify(result.measures[name]) : '');
  };

  await shot('01-ragdoll-cam-flight.png', 'view=ragdoll&paused', 0.7);
  await shot('02-ragdoll-cam-landed.png', 'view=ragdoll&paused', 3.0);
  await shot('03-overview-mid.png', 'view=overview&paused', 0.45, true);
  await shot('04-overview-landed.png', 'view=overview&paused', 3.5, true);
  await shot('05-chase-shattered.png', 'view=chase&paused', 0.3);
  await shot('06-cockpit-cracked.png', 'view=cockpit&paused&glass=cracked', 0.2);
  await shot('07-cockpit-shattered.png', 'view=cockpit&paused', 0.4);
  await shot('08-overview-low.png', 'view=overview&paused&tier=low', 0.45, true);
  await shot('08b-overview-low-8.png', 'view=overview&paused&tier=low&cap=8', 0.45, true);
  await shot('09-before-crash.png', 'view=overview&paused', -0.1, true);
  await shot('10-front-cracked.png', 'view=front&paused&glass=cracked', 0.2);
  await shot('11-front-shattered.png', 'view=front&paused', 0.12);

  // Real-time runs: the frame at the crash, with and without warming at load.
  for (const q of ['view=ragdoll', 'view=ragdoll&nowarm', 'view=ragdoll&tier=low']) {
    await open(q);
    await page.waitForFunction(() => window.__crash.stats().t > 2.5, null, { timeout: 30000 });
    result.timing[q] = await page.evaluate(() => window.__crash.stats());
    console.log('timing', q, JSON.stringify(result.timing[q]));
  }
} finally {
  writeFileSync(join(out, 'crash-result.json'), JSON.stringify(result, null, 2));
  await browser.close();
}
console.log('logs', JSON.stringify(result.logs));
