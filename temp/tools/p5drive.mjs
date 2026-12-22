// Phase 5: two or three players drive in Brave against the local servers (or a deployed address): how positions
// arrive, how many go to the room, what a dead link does. Usage: node temp/tools/p5drive.mjs [baseUrl] [players]
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA;
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href);
const { chromium } = m.default ?? m;
const base = process.argv[2] ?? 'http://127.0.0.1:5173', count = Number(process.argv[3] ?? 2);
const browser = await chromium.launch({
  executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: false,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling'],
});
const NAMES = ['Ann', 'Ben', 'Cat']; const logs = {}; const redact = (s) => s.replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, 'IPv4');
async function player(i) {
  const page = await (await browser.newContext({ viewport: { width: 800, height: 500 } })).newPage(); logs[NAMES[i]] = [];
  page.on('console', (e) => logs[NAMES[i]].push(`[${e.type()}] ${redact(e.text())}`)); page.on('pageerror', (e) => logs[NAMES[i]].push(`[pageerror] ${e.message}`));
  // Count what goes to the room.
  await page.addInitScript(() => { window.__room = { car: 0, head: 0 }; const send = WebSocket.prototype.send; WebSocket.prototype.send = function (d) { if (d.byteLength === 38) window.__room.car++; if (d.byteLength === 4) window.__room.head++; return send.call(this, d); }; });
  return page;
}
/** For `ms`: room frames a second, and how far the other cars' newest positions are behind the run clock. */
const watch = (p, ms) => p.evaluate(async (ms) => {
  const s = __app.currentSession, r0 = { ...__room }, late = []; const end = performance.now() + ms;
  const other = s.state.room.players.find((x) => x.id !== s.you).id;
  while (performance.now() < end) { const t = s.trackers[other]; if (t) late.push(s.presentRunMs() - t.lastRunMs); await new Promise((r) => setTimeout(r, 25)); }
  late.sort((a, b) => a - b); const q = (x) => Math.round(late[Math.floor(x * (late.length - 1))] ?? NaN);
  return `room: ${((__room.car - r0.car) / ms * 1000).toFixed(1)} positions/s, ${((__room.head - r0.head) / ms * 1000).toFixed(1)} heads/s | newest position of the other car is ${q(0.5)} ms old (median), ${q(0.95)} (p95) | largest correction ${s.trackers[other]?.largestCorrectionM?.toFixed(2)} m | status ${s.state.room.players.map((x) => x.status).join()}`;
}, ms);
try {
  const pages = [await player(0)];
  await pages[0].goto(`${base}/?tier=low`);
  await pages[0].getByPlaceholder('What friends call you').fill('Ann');
  await pages[0].getByRole('button', { name: 'Create room' }).click();
  await pages[0].waitForURL(/\/r\/[A-Z0-9]{6}/, { timeout: 20000 });
  const code = new URL(pages[0].url()).pathname.split('/').pop();
  for (let i = 1; i < count; i++) { const p = await player(i); pages.push(p); await p.goto(`${base}/r/${code}?tier=low`); await p.getByPlaceholder('What friends call you').fill(NAMES[i]); await p.getByRole('button', { name: 'Join', exact: true }).click(); }
  await pages[count - 1].locator('.roster-row').nth(count - 1).waitFor({ timeout: 20000 });
  await pages[0].waitForTimeout(3000);
  for (const p of pages) await p.getByRole('button', { name: /ready/i }).first().click();
  await pages[0].waitForTimeout(5500);
  for (const p of pages) await p.keyboard.down('w');
  await pages[0].waitForTimeout(2500);
  console.log('direct    ', await watch(pages[0], 5000));
  // The link dies: every direct message is lost from here on, as when a network goes away.
  await pages[1].evaluate(() => { RTCDataChannel.prototype.send = () => {}; RTCPeerConnection.prototype.addIceCandidate = async () => {}; });
  await pages[0].waitForTimeout(4000);
  console.log('link dead ', await watch(pages[0], 4000));
  for (const p of pages) { await p.keyboard.up('w'); await p.keyboard.press('Escape'); await p.waitForTimeout(300); await p.getByRole('button', { name: 'Leave car' }).first().click(); await p.waitForTimeout(250); await p.locator('button.danger', { hasText: 'Leave car' }).click(); }
  await pages[0].waitForTimeout(5000);
  console.log('results:', await pages[0].evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 200)));
} catch (e) { console.log('ERROR', redact(String(e?.stack ?? e)).slice(0, 700)); } finally {
  for (const [n, l] of Object.entries(logs)) { const bad = l.filter((x) => /error|warning/i.test(x) && !/GPU stall|GL Driver/i.test(x)); console.log(n, 'errors or warnings:', bad.length ? bad.slice(0, 5) : 'none'); for (const x of l.filter((y) => y.includes('[links]'))) console.log('  ', x); }
  await browser.close();
}
