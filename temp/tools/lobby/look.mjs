// Menu and lobby at three sizes, and what comes late: on the development page or on the finished game (BASE). node temp/tools/lobby/look.mjs <folder>
import { launch, page, create, friend, shot, errors, base } from './kit.mjs';
const out = process.argv[2], sizes = [[1280, 720], [1024, 640], [390, 844]], b = await launch(), friends = [];
const all = async (p, name) => { for (const [w, h] of sizes) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(900); await shot(p, `${out}/${name}-${w}.jpg`); } await p.setViewportSize({ width: 1280, height: 720 }); };
const mode = (p, m) => p.evaluate((m) => { const s = document.querySelector('.lobby [data-act=mode]'); s.value = m; s.dispatchEvent(new Event('change')); }, m);
try {
  const p = await page(b, 1280, 720); await p.goto(`${base}/?tier=high&sky=clear-day`); await p.locator('[data-act=solo]:visible').waitFor(); await p.waitForTimeout(6000); await all(p, 'menu');
  const code = await create(p, 'Ann', '?tier=high&sky=clear-day', false);
  friends.push(await friend(code, 'Ben', { t: 'car', car: 'porsche' }, { t: 'look', look: 'jett' }), await friend(code, 'Cem', { t: 'car', car: 'swift' }, { t: 'ready', ready: true }));
  await p.waitForFunction(() => document.querySelectorAll('.lobby .roster-row').length === 3); await p.waitForTimeout(15000); await all(p, 'lobby-3');
  await p.evaluate(() => document.querySelector('.lobby [data-act=fold-road]').click()); await all(p, 'open'); await p.evaluate(() => document.querySelector('.lobby [data-act=fold-road]').click());
  for (const m of ['copilot', 'chase']) { await mode(p, m); await p.waitForTimeout(3000); await all(p, m); }
  const files = await p.evaluate(() => performance.getEntriesByType('resource').map((r) => [r.name.replace(location.origin, ''), r.responseStatus]));
  console.log('files:', files.length, 'failed:', JSON.stringify(files.filter(([, s]) => s >= 400)), '\nlate:', files.map(([n]) => n).filter((n) => /lobbyScreen|lobby\.css|plates|settings|chase|blind|porsche|swift|brz|Fine|Mid/i.test(n)).join(' '));
  console.log('sheets:', JSON.stringify(await p.evaluate(() => [...document.styleSheets].map((s) => `${s.ownerNode.parentNode.nodeName} ${(s.href ?? s.ownerNode.dataset?.viteDevId ?? 'inline').split('/').pop()}`))));
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 900)); } finally { console.log([...new Set(errors)].slice(0, 8).join('\n') || 'no errors'); for (const f of friends) f.ws.close(); await b.close(); process.exit(0); }
