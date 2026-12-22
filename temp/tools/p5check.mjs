// Phase 5 check in Brave against the local servers (npm run server:dev, npm run dev) or a deployed address:
// several players in one room; which pairs are linked directly, how long it took, the lobby, a reload.
// Usage: node temp/tools/p5check.mjs [baseUrl] [players] [outDir]
// RELAY=1: the last player's browser never uses the addresses it is given, like two strict networks: that player
// must turn to "relayed" after the first try (20 s), and the check stops there.
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const local = process.env.LOCALAPPDATA;
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href);
const { chromium } = m.default ?? m;
const base = process.argv[2] ?? 'http://127.0.0.1:5173', count = Number(process.argv[3] ?? 3), out = process.argv[4] ?? 'temp/tools/out/p5';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: false,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling'],
});
const NAMES = ['Ann', 'Ben', 'Cat', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal'];
const logs = {};
const redact = (s) => s.replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, 'IPv4');
async function player(i) {
  const page = await (await browser.newContext({ viewport: { width: 900, height: 620 } })).newPage();
  logs[NAMES[i]] = [];
  if (process.env.RELAY && i === count - 1) await page.addInitScript(() => { RTCPeerConnection.prototype.addIceCandidate = async () => {}; const send = RTCPeerConnection.prototype.setRemoteDescription; RTCPeerConnection.prototype.setRemoteDescription = function (d) { return send.call(this, { type: d.type, sdp: d.sdp.replace(/a=ice-pwd:.*/, 'a=ice-pwd:aaaaaaaaaaaaaaaaaaaaaaaa') }); }; });
  page.on('console', (e) => logs[NAMES[i]].push(`[${e.type()}] ${redact(e.text())}`));
  page.on('pageerror', (e) => logs[NAMES[i]].push(`[pageerror] ${e.message}`));
  return page;
}
const phases = (p) => p.evaluate(() => { const c = window.__app?.currentSession?.conn ?? window.__game?.session?.conn; const s = []; for (let i = 0; i < 8; i++) s.push(c?.mesh?.phase(i) ?? '-'); return s.join(' '); });
const lobby = (p) => p.evaluate(() => [...document.querySelectorAll('.roster-row')].map((r) => r.innerText.replace(/\s+/g, ' ')));
const allOpen = async (pages) => (await Promise.all(pages.map(phases))).every((s) => s.split(' ').filter((x) => x === 'open').length === pages.length - 1);
async function untilOpen(pages, ms = 25000) { const t = Date.now(); while (Date.now() - t < ms) { if (await allOpen(pages)) return Date.now() - t; await pages[0].waitForTimeout(50); } return -1; }
try {
  const pages = [await player(0)];
  await pages[0].goto(`${base}/?tier=low`);
  await pages[0].getByPlaceholder('What friends call you').fill('Ann');
  await pages[0].getByRole('button', { name: 'Create room' }).click();
  await pages[0].waitForURL(/\/r\/[A-Z0-9]{6}/, { timeout: 20000 });
  const code = new URL(pages[0].url()).pathname.split('/').pop();
  for (let i = 1; i < count; i++) {
    const p = await player(i); pages.push(p);
    await p.goto(`${base}/r/${code}?tier=low`);
    await p.getByPlaceholder('What friends call you').fill(NAMES[i]);
    await p.getByRole('button', { name: 'Join', exact: true }).click();
  }
  await pages[count - 1].locator('.roster-row').nth(count - 1).waitFor({ timeout: 20000 });
  if (process.env.RELAY) {
    for (let i = 0; i < 6; i++) { await pages[0].waitForTimeout(5000); console.log(`${5 * (i + 1)} s`, JSON.stringify((await lobby(pages[0])).slice(1)), JSON.stringify((await lobby(pages[count - 1])).slice(0, -1))); }
    await pages[0].screenshot({ path: join(out, 'lobby-relayed.png') });
    throw new Error('(end of the relay check)');
  }
  console.log(`all ${count} linked directly after`, await untilOpen(pages), 'ms (-1: not all)');
  for (let i = 0; i < count; i++) console.log(NAMES[i], '|', await phases(pages[i]), '|', JSON.stringify(await lobby(pages[i])));
  await pages[0].waitForTimeout(2500);
  for (let i = 0; i < Math.min(count, 3); i++) await pages[i].screenshot({ path: join(out, `lobby-${NAMES[i]}.png`) });
  console.log('lobby after 2.5 s', JSON.stringify(await lobby(pages[0])));
  // Keyboard focus stays on the same button while the lights change.
  await pages[0].locator('[data-act="remove"]').first().focus();
  await pages[0].evaluate(() => { window.__focusLost = 0; document.addEventListener('focusout', () => window.__focusLost++, true); });
  const texts = new Set(); for (let i = 0; i < 6; i++) { texts.add(JSON.stringify(await lobby(pages[0]))); await pages[0].waitForTimeout(600); }
  console.log('focus:', await pages[0].evaluate(() => `${document.activeElement?.dataset.act}, lost ${window.__focusLost} times`), '| different lobby texts meanwhile:', texts.size);
  await pages[1].reload();
  await pages[1].locator('.roster-row').first().waitFor({ timeout: 20000 });
  console.log('after a reload of Ben, all linked again after', await untilOpen(pages), 'ms');
  await pages[count - 1].close();
  await pages[0].waitForTimeout(1500);
  console.log('after', NAMES[count - 1], 'closed the window:', await phases(pages[0]), JSON.stringify(await lobby(pages[0])));
} catch (e) { console.log('ERROR', redact(String(e?.stack ?? e)).slice(0, 600)); } finally {
  for (const [n, l] of Object.entries(logs)) { const bad = l.filter((x) => /error|warning/i.test(x) && !/GPU stall|GL Driver/i.test(x)); const links = l.filter((x) => x.includes('[links]')); console.log(n, 'errors or warnings:', bad.length ? bad.slice(0, 5) : 'none'); for (const x of links.slice(-3)) console.log('  ', x); }
  await browser.close();
}
