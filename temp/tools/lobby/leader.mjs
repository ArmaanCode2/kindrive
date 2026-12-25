// Who leads a room, and what the one who made it can do and reads: three pages, the friends join by the link as fast as they can.
// ROUNDS="10 3": so many times with the friends sent off when the address has the code (as scripts do it), and when the maker's lobby
// shows the link (as people do it). FRESH=1: a new browser for every round: the first page of one stands still for seconds after the
// room is made, later ones do not. PROFILE=1 (or the word profile as an argument: one such round): where the maker's page spends its time.
// node temp/tools/lobby/leader.mjs; TIER
import { launch, page, errors, base } from './kit.mjs';
const tier = process.env.TIER ?? 'low', profile = !!process.env.PROFILE || process.argv.includes('profile'), fresh = !!process.env.FRESH || profile, [early, late] = (profile ? '1 0' : process.env.ROUNDS ?? '10 3').split(' ').map(Number), sum = {}; let b = null;
/** In every page from its first moment on: when it first shows the room, and the longest time in which it did nothing. */
const watch = () => { let last = Date.now(); const w = (window.__seen = { lobby: 0, welcome: 0, freeze: 0, at: 0, url: 0 }); setInterval(() => { const now = Date.now(); if (now - last > w.freeze) { w.freeze = now - last; w.at = last; } last = now; if (!w.url && location.pathname.startsWith('/r/')) w.url = now; const s = window.__app?.currentSession?.state; if (!w.welcome && s && s.you >= 0) w.welcome = now; if (!w.lobby && document.querySelector('.panel.lobby:not([hidden]) .roster-row')) w.lobby = now; }, 20); };
const name = (p, n) => p.getByPlaceholder('What friends call you').fill(n);
/** What took longest: by function alone, and with all it calls. */
const costs = ({ nodes, samples, timeDeltas }) => {
  const by = new Map(nodes.map((n) => [n.id, n])), up = new Map(), own = new Map(), all = new Map(), add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v); for (const n of nodes) for (const c of n.children ?? []) up.set(c, n.id);
  const called = (n) => `${n.callFrame.functionName || '(no name)'} ${n.callFrame.url.replace(/^.*\/(src|node_modules)\//, '').replace(/\?.*$/, '')}:${n.callFrame.lineNumber + 1}`;
  samples.forEach((id, i) => { const ms = timeDeltas[i] / 1000, seen = new Set(); add(own, called(by.get(id)), ms); for (let k = id; k !== undefined; k = up.get(k)) { const c = called(by.get(k)); if (!seen.has(c)) { seen.add(c); add(all, c, ms); } } });
  const top = (m, n) => [...m].sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => `   ${Math.round(v)} ms  ${k}`).join('\n'); return `by itself:\n${top(own, 14)}\nwith all it calls:\n${top(all, 34)}`;
};
for (let i = 0; i < early + late; i++) {
  const scripted = i < early, kind = scripted ? 'as a script' : 'as people do'; const pages = [];
  try {
    if (fresh && b) { await b.close(); b = null; }
    b ??= await launch();
    for (const [w, h] of [[1280, 720], [800, 600], [800, 600]]) { const p = await page(b, w, h); await p.addInitScript(watch); pages.push(p); }
    const [ann, ben, cem] = pages;
    await ann.goto(`${base}/?tier=${tier}&sky=clear-day`); await name(ann, 'Ann');
    const cdp = profile ? await ann.context().newCDPSession(ann) : null; if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 2000 }); await cdp.send('Profiler.start'); }
    await ann.locator('[data-act=create]').click(); await ann.waitForURL(/\/r\//); const code = ann.url().match(/\/r\/([A-Z0-9]+)/)[1], first = await ann.evaluate(() => { const t = window.__app.currentSession?.state; return t?.room ? 'in already' : 'NOT in yet'; });
    if (!scripted) await ann.waitForFunction((c) => document.querySelector('.panel.lobby:not([hidden]) .share-link')?.value.includes(c), code);
    await Promise.all([[ben, 'Ben'], [cem, 'Cem']].map(async ([p, n]) => { await p.goto(`${base}/r/${code}?tier=${tier}`); await p.locator('[data-act=join]:visible').waitFor(); await name(p, n); await p.locator('[data-act=join]').click(); await p.waitForFunction(() => window.__seen.lobby > 0); }));
    await ann.waitForFunction(() => window.__app.currentSession?.state.room?.players.length === 3);
    await ann.waitForTimeout(1500);
    const s = await ann.evaluate(() => { const t = window.__app.currentSession.state, m = document.querySelector('.lobby [data-act=mode]'); return { you: t.you, order: t.room.players.map((p) => `${p.nickname}${p.leader ? '*' : ''}`).join(' '), leads: !!t.room.players.find((p) => p.id === t.you)?.leader, open: !m.disabled, shown: m.getClientRects().length > 0, reads: document.querySelector('.lobby .sign-line').textContent }; });
    const [a, x, y] = await Promise.all(pages.map((p) => p.evaluate(() => window.__seen))), t0 = a.url;
    let did = 'not tried: locked';
    if (s.open) { try { await ann.locator('.lobby [data-act=mode]').selectOption('copilot', { timeout: 20000 }); await ann.locator('.lobby [data-act=make-teams]').click({ timeout: 20000 }); await ann.waitForFunction(() => window.__app.currentSession.state.room.race.mode === 'copilot' && window.__app.currentSession.state.room.players.some((p) => p.role === 'passenger'), null, { timeout: 20000 }); did = 'Co-pilot and teams: done'; } catch (e) { did = `FAILED ${String(e).slice(0, 160)}`; } }
    const k = `${kind}: maker ${s.leads ? 'leads' : 'does NOT lead'}, choices ${s.open ? 'open' : 'locked'}, ${did}`; sum[k] = (sum[k] ?? 0) + 1;
    console.log(`${i + 1} ${kind}: in the room in this order: ${s.order} | maker's mode ${s.shown ? 'shown' : 'HIDDEN'}, ${s.open ? 'open' : 'locked'} | reads "${s.reads}" | after the address had the code: Ann in after ${a.welcome - t0} ms, Ben ${x.welcome - t0}, Cem ${y.welcome - t0} | at the first sight of the address Ann was ${first} | Ann's page stood still ${a.freeze} ms at ${a.at - t0} ms | ${did}`);
    if (cdp) console.log(costs((await cdp.send('Profiler.stop')).profile));
  } catch (e) { const k = `${kind}: ERROR`; sum[k] = (sum[k] ?? 0) + 1; console.log(`${i + 1} ${kind} ERROR ${String(e).slice(0, 300)}`); } finally { for (const p of pages) await p.context().close(); }
}
console.log(Object.entries(sum).map(([k, n]) => `${n} x ${k}`).join('\n')); console.log([...new Set(errors)].slice(0, 4).join('\n') || 'no errors'); console.log('END'); await b?.close();
