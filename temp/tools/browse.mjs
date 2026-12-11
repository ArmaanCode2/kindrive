// Drive Brave (through playwright-core from the npx cache) against the local dev server.
// Usage: node browse.mjs <url> <waitForText|-> <outDir> [lowPower] [actions.json]
import { pathToFileURL } from 'node:url';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PW = 'C:/Users/armaa/AppData/Local/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js';
// The user's Brave, launched by Playwright with a fresh temporary profile (their own profile is untouched).
const CHROME = 'C:/Users/armaa/AppData/Local/BraveSoftware/Brave-Browser/Application/brave.exe';
const pwMod = await import(pathToFileURL(PW).href);
const { chromium } = pwMod.default ?? pwMod;

const [, , url, waitText, outDir, lowPower = '0', actionsFile] = process.argv;
// lowPower: '1' = prefer the integrated GPU, 'plain' = launch with no GPU flags at all.
const args = lowPower === 'plain' ? [] : ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'];
if (lowPower === '1') args.push('--force_low_power_gpu');

const browser = await chromium.launch({ executablePath: CHROME, headless: false, args });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(url);
if (waitText && waitText !== '-') await page.getByText(waitText, { exact: false }).first().waitFor({ timeout: 120000 });

const gpu = await page.evaluate(() => {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2');
  if (!gl) return 'no webgl2';
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
});

const results = { gpu, steps: [] };
if (actionsFile) {
  const actions = JSON.parse(readFileSync(actionsFile, 'utf8'));
  for (const a of actions) {
    if (a.wait) await page.waitForTimeout(a.wait);
    if (a.down) await page.keyboard.down(a.down);
    if (a.up) await page.keyboard.up(a.up);
    if (a.press) await page.keyboard.press(a.press);
    if (a.eval) results.steps.push({ name: a.name ?? a.eval.slice(0, 40), value: await page.evaluate(a.eval) });
    if (a.shot) await page.screenshot({ path: join(outDir, a.shot) });
  }
}
results.text = await page.evaluate(() => document.body.innerText.slice(0, 4000));
results.logs = logs;
writeFileSync(join(outDir, 'browse-result.json'), JSON.stringify(results, null, 2));
await browser.close();
console.log(JSON.stringify({ gpu, logCount: logs.length }));
