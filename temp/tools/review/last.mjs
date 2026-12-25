import { pathToFileURL } from 'node:url';
import { out, base } from './lib.mjs';
import { browser as unused } from './lib.mjs';
await unused.close();
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const page = async (W, H) => (await browser.newContext({ viewport: { width: W, height: H } })).newPage();
const shot = (p, n) => p.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 88 });
const name = (p) => p.getByPlaceholder('What friends call you');
const join = async (p, url, who) => { await p.goto(url); await p.locator('[data-act=join]:visible').waitFor({ timeout: 90000 }); await name(p).fill(who); await p.locator('[data-act=join]').click(); };
const state = (p) => p.evaluate(() => { const s = __app.currentSession; return s && s.state.room ? { phase: s.state.room.phase, view: s.viewMode, players: s.state.room.players.map((q) => `${q.nickname}:${q.role}:${q.status}:${q.connected ? 'on' : 'off'}`).join(' ') } : null; });
try {
  const ann = await page(1280, 720); await ann.goto(`${base}/?tier=low`); await ann.waitForFunction(() => window.__game?.mode === 'menu', null, { timeout: 90000 }); await ann.waitForTimeout(3000); await name(ann).fill('Ann'); await ann.locator('[data-act=create]').click(); await ann.locator('[data-act=ready]:visible').waitFor({ timeout: 30000 }); await ann.waitForTimeout(500); await shot(ann, 'scrollbar-lobby-1'); const url = ann.url() + '?tier=low';
  const t = Date.now(); await ann.locator('[data-act=ready]').click(); await ann.waitForFunction(() => __app.currentSession?.driving, null, { timeout: 20000 }); console.log('alone and ready: the run is there after', Date.now() - t, 'ms', JSON.stringify(await state(ann)));
  await ann.waitForTimeout(4000); const ben = await page(1280, 720); await join(ben, url, 'Ben'); await ben.waitForFunction(() => __app.currentSession?.state.room?.phase === 'running', null, { timeout: 30000 }); await ben.waitForTimeout(1500); await shot(ben, 'friend-comes-too-late'); console.log('friend:', JSON.stringify(await state(ben)));
  // He does nothing in the menu, only votes: does he drive?
  await ben.keyboard.press('Escape'); await ben.waitForTimeout(300); await ann.keyboard.press('r'); await ben.keyboard.press('r'); await ben.waitForTimeout(6000); console.log('after both voted:', JSON.stringify(await state(ben))); await shot(ben, 'friend-next-run');
  const t2 = Date.now(); await ben.keyboard.press('Escape'); await ben.waitForTimeout(300); await ben.locator('.run-menu [data-act=leave]').click(); await ben.waitForTimeout(800); await shot(ben, 'after-leave-room'); console.log('left the room with one press:', await ben.locator('[data-act=solo]:visible').count() === 1);
  await ann.waitForFunction(() => !__app.currentSession.state.room.players.some((q) => q.nickname === 'Ben'), null, { timeout: 90000 }).then(() => console.log('his place is free after', Date.now() - t2, 'ms'), () => console.log('his place is still taken after 90 s'));
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 900)); } finally { await browser.close(); }
