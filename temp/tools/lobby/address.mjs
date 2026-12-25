// The address of a new room in a real browser: empty until the maker is in, one step from the menu; Back and a reload before that, a room
// server that is not there. node temp/tools/lobby/address.mjs
import { launch, page, errors, base } from './kit.mjs';
let bad = 0, hold = 0, cut = false; const ok = (n, y, x = '') => { if (!y) bad++; console.log(`${y ? 'ok  ' : 'BAD '} ${n}${x === '' ? '' : `: ${JSON.stringify(x)}`}`); };
const b = await launch();
try {
  const p = await page(b, 1024, 640);
  await p.routeWebSocket(/\/ws\//, async (ws) => { if (cut) { ws.close({ code: 1011 }); return; } if (hold) await new Promise((r) => setTimeout(r, hold)); ws.connectToServer(); });
  const see = () => p.evaluate(() => ({ path: location.pathname, steps: history.length, home: !!document.querySelector('[data-act=create]')?.getClientRects().length, said: [...document.querySelectorAll('.panel.menu [role=status]')].filter((e) => e.getClientRects().length).map((e) => e.textContent).join(' ').trim(), lobby: !!document.querySelector('.panel.lobby:not([hidden])'), title: document.querySelector('.panel.lobby:not([hidden]) .sign-title')?.textContent ?? '' }));
  const home = () => p.waitForFunction(() => document.querySelector('[data-act=create]')?.getClientRects().length), create = () => p.evaluate(() => document.querySelector('[data-act=create]').click()), asks = () => p.waitForFunction(() => window.__app.currentSession);
  await p.goto(`${base}/?tier=low&sky=clear-day`); await home(); await p.waitForTimeout(2500); await p.getByPlaceholder('What friends call you').fill('Ann'); const from = (await see()).steps;
  hold = 4000; await create(); await asks(); let s = await see(); ok('on the way in: no code in the address, one step more', s.path === '/' && s.steps === from + 1, s);
  await p.goBack(); await home(); s = await see(); ok('Back in those seconds: the menu, no error', s.path === '/' && s.home && !s.lobby && s.said === '', s); await p.waitForTimeout(5000); s = await see(); ok('and it stays so', s.path === '/' && s.home && !s.lobby, s);
  await create(); await asks(); await p.reload(); await home(); s = await see(); ok('a reload in those seconds: the menu, no error', s.path === '/' && s.home && !s.lobby && s.said === '', s); await p.waitForTimeout(2500);
  hold = 0; await create(); await p.waitForURL(/\/r\/[A-Z0-9]{6}$/); s = await p.evaluate(() => { const t = window.__app.currentSession.state; return { in: t.you >= 0, leads: !!t.room?.players.find((q) => q.id === t.you)?.leader }; }); ok('at the first sight of the code we are in, and lead', s.in && s.leads, s);
  const at = (await see()).path; await p.goBack(); await home(); s = await see(); ok('one step back from the room: the menu', s.path === '/' && s.home && !s.lobby, s);
  await p.goForward(); await p.waitForTimeout(500); s = await see(); ok('and forward: it asks to join', s.path === at && !s.home && !s.lobby, s);
  await p.goto(`${base}/?tier=low&sky=clear-day`); await home(); await p.waitForTimeout(2500); cut = true; await create(); await p.waitForFunction(() => document.querySelector('.panel.lobby [data-act=retry]')?.getClientRects().length, null, { timeout: 100000 }); s = await see(); ok('the room cannot be reached: said in the panel, nothing in the address', s.path === '/' && s.lobby, s);
  await p.evaluate(() => document.querySelector('.panel.lobby [data-act=menu]').click()); await home(); s = await see(); ok('Back to menu: the menu, no error', s.path === '/' && s.home && !s.lobby && s.said === '', s);
  await p.route(/\/api\/rooms$/, (r) => r.abort()); await create(); await p.waitForFunction(() => /reach the room server/.test(document.querySelector('.panel.menu').textContent)); s = await see(); ok('no room can be made: the menu says so, nothing in the address', s.path === '/' && s.home, s);
} catch (e) { bad++; console.log('ERROR', String(e.stack).slice(0, 700)); } finally { console.log('page errors:', [...new Set(errors)].filter((e) => !/Failed to load resource|WebSocket|ERR_FAILED/.test(e)).slice(0, 4).join('\n') || 'none'); console.log(bad ? `END ${bad} BAD` : 'END all ok'); await b.close(); }
