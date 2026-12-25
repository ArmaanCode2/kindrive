import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA;
export const out = 'temp/tools/out/review'; mkdirSync(out, { recursive: true });
export const base = 'http://127.0.0.1:5173';
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
export const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio', '--touch-events=enabled', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
export const errors = [];
export const context = (W, H, extra = {}) => browser.newContext({ viewport: { width: W, height: H }, ...extra });
export const page = async (who, W = 1600, H = 900, extra = {}) => { const c = await context(W, H, extra), p = await c.newPage(); p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); return p; };
export const shot = async (p, n) => { await p.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 88 }); };
/** What of the open panel is seen, and where its main buttons are. */
export const measure = async (p, label) => {
  const r = await p.evaluate(() => {
    const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
    const panel = [...document.querySelectorAll('.panel')].find(seen); if (!panel) return null;
    const b = panel.getBoundingClientRect(), W = innerWidth, H = innerHeight;
    const items = [...panel.querySelectorAll('button,input,select')].filter(seen).map((e) => { const r = e.getBoundingClientRect(); const hidden = r.bottom > Math.min(b.bottom, H) + 1 || r.top < Math.max(b.top, 0) - 1; return { n: e.dataset.act || e.placeholder || e.getAttribute('aria-label') || e.textContent, y: Math.round(r.top), h: Math.round(r.height), w: Math.round(r.width), cut: hidden, off: e.disabled }; });
    return { panel: [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)], scroll: `${panel.scrollHeight}/${panel.clientHeight}`, win: `${W}x${H}`, wide: document.documentElement.scrollWidth, items };
  });
  if (!r) { console.log(label, 'no panel'); return; }
  console.log(`## ${label} ${r.win} panel ${r.panel.join(',')} scroll ${r.scroll}${r.wide > parseInt(r.win) ? ` WIDE ${r.wide}` : ''}`);
  const main = r.items.filter((i) => /^(solo|create|join|join-code|back|ready|leave|copy|mode|results|pause|close-menu|make|What friends|retry|reload|menu|role)/.test(i.n));
  console.log('   ', main.map((i) => `${i.n}@${i.y}${i.cut ? ' CUT' : ''}${i.off ? ' off' : ''}`).join(' | '));
  return r;
};
export const tabs = async (p, n, label) => { const seen = []; for (let i = 0; i < n; i++) { await p.keyboard.press('Tab'); seen.push(await p.evaluate(() => { const a = document.activeElement; return a === document.body ? 'BODY' : (a.dataset.act || a.placeholder || a.getAttribute('aria-label') || a.textContent || a.tagName).slice(0, 26); })); } console.log(`tabs ${label}:`, seen.map((s, i) => `${i + 1} ${s}`).join(' > ')); };
export const focus = (p) => p.evaluate(() => { const a = document.activeElement; return a === document.body ? 'BODY' : (a.dataset.act || a.placeholder || a.getAttribute('aria-label') || a.textContent || a.tagName).slice(0, 40); });
export const SIZES = [[1600, 900], [1280, 720], [1024, 640]];
