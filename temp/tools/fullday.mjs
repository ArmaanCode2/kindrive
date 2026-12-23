// What a player sees when the day is full, the new line in the lobby, and how many messages a second go to the room.
// Needs vite on 5173 and the room server on 8787. node temp/tools/fullday.mjs; pictures in temp/tools/out/fullday
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, base = 'http://127.0.0.1:5173', out = 'temp/tools/out/fullday'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--mute-audio', '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const errors = [], page = async (name) => { const p = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); p.on('pageerror', (e) => errors.push(`${name}: ${e}`)); p.on('websocket', (ws) => { p.sent = { n: 0, bytes: 0 }; ws.on('framesent', (f) => { if (typeof f.payload !== 'string') { p.sent.n++; p.sent.bytes += f.payload.length; } }); }); return p; };
const shot = (p, n) => p.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 88 }), nick = 'What friends call you';
try {
  const full = await page('full'); await full.route('**/api/status', (r) => r.fulfill({ json: { open: true, rooms: false } })); await full.route('**/api/rooms', (r) => r.fulfill({ status: 503, json: { error: 'x', code: 'DAY_FULL' } }));
  await full.goto(`${base}/?tier=low`); await full.getByPlaceholder(nick).waitFor({ timeout: 40000 }); await full.waitForTimeout(600); console.log('menu:', await full.locator('.menu-status').textContent()); await shot(full, '1-menu'); await full.close();
  const ann = await page('Ann'), ben = await page('Ben');
  await ann.goto(`${base}/?tier=low`); await ann.getByPlaceholder(nick).fill('Ann', { timeout: 40000 }); await ann.getByRole('button', { name: 'Create room' }).click(); await ann.waitForURL(/\/r\//);
  await ben.goto(`${ann.url()}?tier=low`); await ben.getByPlaceholder(nick).fill('Ben', { timeout: 40000 }); await ben.locator('[data-act=join]').click(); await ben.locator('[data-act=ready]').waitFor({ timeout: 25000 }); await ben.waitForTimeout(700); await shot(ann, '2-lobby');
  for (const p of [ann, ben]) await p.locator('[data-act=ready]').click();
  await ann.waitForTimeout(4500); await ann.keyboard.down('w'); await ben.keyboard.down('w'); await ann.waitForTimeout(3000);
  const before = [ann, ben].map((p) => ({ ...p.sent })); await ann.waitForTimeout(8000);
  [ann, ben].forEach((p, i) => console.log(i ? 'Ben' : 'Ann', 'to the room:', ((p.sent.n - before[i].n) / 8).toFixed(1), 'messages a second,', Math.round((p.sent.bytes - before[i].bytes) / 8), 'bytes a second'));
} catch (e) { console.log('ERROR', String(e).slice(0, 400)); } finally { console.log('errors:', errors.length ? errors.slice(0, 6).join('\n') : 'none'); await browser.close(); }
