// Shared by the lobby's picture scripts: Brave without a window, a page in a real room, and made-up rooms shown in it.
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href);
export const { chromium } = m.default ?? m;
export const base = process.env.BASE ?? 'http://127.0.0.1:5173';
export const errors = [];
export const launch = () => chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
export const page = async (b, w, h, extra = {}) => { const p = await (await b.newContext({ viewport: { width: w, height: h }, ...extra })).newPage(); p.setDefaultTimeout(150000); p.on('pageerror', (e) => errors.push(e.stack?.slice(0, 500) ?? e.message)); p.on('console', (e) => { if (e.type() === 'error') errors.push(e.text().slice(0, 300)); }); return p; };
/** The computed styles of all that is to be seen in the panels: kept beside each picture, to compare the finished game with the development page. */
const looks = (p) => p.evaluate(() => [...document.querySelectorAll('#ui *')].filter((e) => e.getClientRects().length).map((e) => {
  const c = getComputedStyle(e), r = e.getBoundingClientRect(), o = {}; for (const k of c) if (!/^(-webkit-locale|perspective-origin|transform-origin|(max-|min-)?(block|inline)-size|width|height|inset.*|top|left|right|bottom)$/.test(k)) o[k] = c.getPropertyValue(k);
  return { name: `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).trim().replace(/\s+/g, '.')}${e.dataset?.act ? `[${e.dataset.act}]` : ''}`, box: [r.x, r.y, r.width, r.height].map(Math.round), o };
}));
export const shot = async (p, f) => { mkdirSync(f.replace(/[^/\\]+$/, ''), { recursive: true }); const l = await looks(p); await p.screenshot({ path: f, type: 'jpeg', quality: 90, timeout: 150000 }); writeFileSync(f.replace(/jpg$/, 'json'), JSON.stringify(l)); };
export const still = (p) => p.evaluate(() => { __game.frame = () => {}; });
/** (`stop`: nothing is drawn any more from the menu on, so that the page answers at once. A click by script: Playwright's own waits for pictures.) */
const click = (p, act) => p.evaluate((act) => [...document.querySelectorAll(`[data-act=${act}]`)].find((e) => e.offsetParent).click(), act);
export const create = async (p, name, query = '?tier=low', stop = true) => { await p.goto(`${base}/${query}`); await p.locator('[data-act=solo]:visible').waitFor(); if (stop) await still(p); await p.getByPlaceholder('What friends call you').fill(name); for (let i = 0; i < 4 && !p.url().includes('/r/'); i++) { await click(p, 'create'); await p.waitForFunction(() => location.pathname.startsWith('/r/') || document.querySelector('.menu-status.error'), null, { polling: 300 }); } await p.locator('[data-act=ready]:visible').waitFor(); return p.url().split('/r/')[1].split('?')[0]; };
export const join = async (p, code, name, query = '?tier=low', stop = true) => { await p.goto(`${base}/r/${code}${query}`); await p.locator('[data-act=join]:visible').waitFor(); if (stop) await still(p); await p.getByPlaceholder('What friends call you').fill(name); await click(p, 'join'); await p.locator('[data-act=ready]:visible').waitFor(); };
/** A friend without a page: a socket that says hello and what one tells it. */
export const friend = (code, nickname, ...say) => new Promise((ok, no) => {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws/${code}`), clientId = 'bot' + Math.random().toString(36).slice(2).padEnd(20, 'x');
  ws.onopen = () => { ws.send(JSON.stringify({ t: 'hello', v: 21, nickname, clientId, build: process.env.BUILD ?? 'dev' })); };
  ws.onmessage = (e) => { if (typeof e.data !== 'string') return; const msg = JSON.parse(e.data); if (msg.t === 'welcome') { for (const s of say) ws.send(JSON.stringify(typeof s === 'function' ? s(msg) : s)); ok({ ws, you: msg.you, say: (o) => ws.send(JSON.stringify(o)) }); } if (msg.t === 'error') no(new Error(e.data)); };
  ws.onerror = () => no(new Error('socket'));
  setInterval(() => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'ping', t1: 1 })); }, 2000).unref();
});
