// Cold crash-frame timing on the crash harness: every case in its own Brave launch (fresh profile and
// GPU process, GPU shader and program caches off), so nothing compiled by an earlier page is reused.
// Usage: node crash-timing.mjs [baseUrl] [outDir]   (default http://127.0.0.1:5182, out/crash)
// Each case runs the harness in real time: 1.2 s of driving (base scene compiled), then the crash frame,
// which shows ragdolls, chips, the shattered overlays and ghost wrecks for the first time.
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
const cases = ['view=ragdoll&tier=low', 'view=ragdoll&tier=low&nowarm', 'view=ragdoll', 'view=ragdoll&nowarm', 'view=ragdoll&tier=high'];
const runs = Number(process.argv[4] ?? 2);
const result = {};

for (let r = 0; r < runs; r++) {
  for (const q of cases) {
    const browser = await chromium.launch({
      executablePath: BRAVE, headless: false,
      args: ['--use-angle=d3d11', '--disable-gpu-shader-disk-cache', '--disable-gpu-program-cache'],
    });
    try {
      const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
      const logs = [];
      page.on('pageerror', (e) => logs.push(e.message));
      await page.goto(`${base}/temp/tools/crash-harness.html?${q}`);
      await page.waitForFunction(() => window.__crash && window.__crash.stats().t > 2.5, null, { timeout: 30000 });
      const s = await page.evaluate(() => window.__crash.stats());
      (result[q] ??= []).push({ crashFrameMs: +s.crashFrameMs.toFixed(1), maxFrameMs: +s.maxFrameMs.toFixed(1), ragdolls: s.ragdolls, chips: s.chips, logs });
      console.log(q, JSON.stringify(result[q].at(-1)));
    } finally {
      await browser.close();
    }
  }
}
writeFileSync(join(out, 'crash-timing.json'), JSON.stringify(result, null, 2));
