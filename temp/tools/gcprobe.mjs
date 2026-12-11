// Drive for N seconds while recording a Chrome trace of V8 garbage-collection events.
// Usage: node gcprobe.mjs <url> <seconds> <outDir>
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PW = 'C:/Users/armaa/AppData/Local/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js';
// The user's Brave, launched by Playwright with a fresh temporary profile (their own profile is untouched).
const CHROME = 'C:/Users/armaa/AppData/Local/BraveSoftware/Brave-Browser/Application/brave.exe';
const pwMod = await import(pathToFileURL(PW).href);
const { chromium } = pwMod.default ?? pwMod;
const [, , url, secondsArg = '60', outDir] = process.argv;
const seconds = Number(secondsArg);

const browser = await chromium.launch({ executablePath: CHROME, headless: false, args: ['--use-angle=d3d11', '--force_low_power_gpu'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(url);
await page.waitForFunction(() => (window).__game, null, { timeout: 30000 });
await page.waitForTimeout(1000);

const cdp = await page.context().newCDPSession(page);
const events = [];
cdp.on('Tracing.dataCollected', (e) => events.push(...e.value));
const done = new Promise((r) => cdp.on('Tracing.tracingComplete', r));
await cdp.send('Tracing.start', { categories: 'v8,disabled-by-default-v8.gc,devtools.timeline', transferMode: 'ReportEvents' });

const heapStart = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? -1);
await page.keyboard.down('KeyW');
const steerKeys = ['KeyA', 'KeyD'];
for (let s = 0; s < seconds; s += 2) {
  // Gentle weaving every few seconds to exercise traffic promotion and the cockpit pass.
  if (s % 8 === 0) await page.keyboard.press('KeyC');
  const k = steerKeys[(s / 2) % 2];
  await page.keyboard.down(k);
  await page.waitForTimeout(150);
  await page.keyboard.up(k);
  await page.waitForTimeout(1850);
  const crashed = await page.evaluate(() => Math.abs((window).__game.car.speed) < 3);
  if (crashed) await page.keyboard.press('KeyR');
}
await page.keyboard.up('KeyW');
const heapEnd = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? -1);
const stats = await page.evaluate(() => JSON.stringify((window).__game.stats()));
await cdp.send('Tracing.end');
await done;

const gcNames = new Set(['MinorGC', 'MajorGC', 'V8.GC_SCAVENGER', 'V8.GC_MARK_COMPACTOR', 'V8.GCScavenger', 'V8.GCFinalizeMC', 'V8.GCIncrementalMarking']);
const gc = events.filter((e) => e.ph === 'X' && (gcNames.has(e.name) || /^(Minor|Major)GC$/.test(e.name)) && typeof e.dur === 'number');
const mainThreadGc = gc.filter((e) => e.name === 'MinorGC' || e.name === 'MajorGC');
const durs = (mainThreadGc.length ? mainThreadGc : gc).map((e) => e.dur / 1000).sort((a, b) => b - a);
const result = {
  seconds, heapStartMb: heapStart / 1048576, heapEndMb: heapEnd / 1048576,
  gcEvents: durs.length, gcOver5ms: durs.filter((d) => d > 5).length, gcMaxMs: durs[0] ?? 0,
  gcTop5: durs.slice(0, 5), names: [...new Set(gc.map((e) => e.name))], stats: JSON.parse(stats),
};
writeFileSync(join(outDir, 'gcprobe.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
await browser.close();
