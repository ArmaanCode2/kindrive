// The lobby's file does not come (a bad line): what one sees and hears, how often it is asked for, and that it goes on once the line is
// back. In a real room. node temp/tools/lobby/door.mjs <folder>
import { launch, page, shot, errors, base } from './kit.mjs';
const out = process.argv[2]; let bad = 0, asked = 0, down = true;
const ok = (n, y, x = '') => { if (!y) bad++; console.log(`${y ? 'ok  ' : 'BAD '} ${n}${x === '' ? '' : `: ${JSON.stringify(x)}`}`); };
const b = await launch();
try {
  const p = await page(b, 1280, 720);
  await p.route(/lobbyScreen/, (r) => { asked++; return down ? r.abort() : r.continue(); });
  await p.goto(`${base}/?tier=low&sky=clear-day`); await p.locator('[data-act=solo]:visible').waitFor(); await p.waitForTimeout(12000);
  ok('behind the menu it is asked for once', asked === 1, asked);
  await p.getByPlaceholder('What friends call you').fill('Ann'); await p.evaluate(() => document.querySelector('[data-act=create]').click());
  await p.waitForFunction(() => /did not load/.test(document.querySelector('#ui > .panel:not([hidden]) .sign-title')?.textContent ?? '')); const from = asked; await p.waitForTimeout(12500);
  ok('in the room about every 4 seconds', asked - from >= 2 && asked - from <= 4, asked - from);
  const see = await p.evaluate(() => { const e = [...document.querySelectorAll('#ui > .panel')].find((e) => !e.hidden); return { said: e.querySelector('[role=status]')?.textContent, buttons: [...e.querySelectorAll('.btn')].filter((b) => b.getClientRects().length).map((b) => b.textContent) }; });
  ok('it says so and offers two ways', see.buttons.join() === 'Reload,Back to menu' && /did not load/.test(see.said), see); if (out) { await shot(p, `${out}/door-1280.jpg`); await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(500); await shot(p, `${out}/door-390.jpg`); await p.setViewportSize({ width: 1280, height: 720 }); }
  await p.evaluate(() => [...document.querySelectorAll('#ui > .panel:not([hidden]) .btn')].find((e) => e.textContent === 'Back to menu').focus());
  down = false; await p.waitForFunction(() => document.querySelector('.panel.lobby:not([hidden]) .roster-row')); const after = asked;
  ok('the line is back: the lobby is there and has the focus', await p.evaluate(() => document.activeElement.closest('.panel.lobby') !== null), await p.evaluate(() => document.activeElement.textContent));
  await p.waitForTimeout(9000); ok('and nobody asks again', asked === after, asked - after); if (out) await shot(p, `${out}/door-back.jpg`);
} catch (e) { bad++; console.log('ERROR', String(e.stack).slice(0, 700)); } finally { console.log('page errors:', [...new Set(errors)].filter((e) => !/Failed to load resource|lobbyScreen|net::ERR_FAILED/.test(e)).slice(0, 4).join('\n') || 'none', bad ? `${bad} BAD` : 'all ok'); await b.close(); }
