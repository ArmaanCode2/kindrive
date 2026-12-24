// The lobby, the run menu and the results over made-up rooms, in windows of several sizes: node menus.mjs name
import { pathToFileURL } from 'node:url'; import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'm', out = process.env.OUT, base = 'http://127.0.0.1:5343', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m; mkdirSync(out, { recursive: true });
for (let i = 0; i < 60; i++) { try { if ((await fetch('http://127.0.0.1:5343/')).ok && (await fetch('http://127.0.0.1:8847/api/status')).status < 500) break; } catch {} await new Promise((r) => setTimeout(r, 2000)); } // (until my page server and my room server are up)
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio'] });
const sizes = (process.env.SIZES ?? '1280x720,1280x560,375x667,820x600').split(',').map((s) => s.split('x').map(Number));
try {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 400)));
  await p.goto(`${base}/?tier=low`); await p.getByPlaceholder('What friends call you').waitFor({ timeout: 60000 }); await p.waitForTimeout(800);
  await p.evaluate(async () => {
    const S = await import('/src/ui/lobbyState.ts'), P = await import('/src/net/protocol.ts'), R = await import('/src/game/race.ts'), C = await import('/src/world/conditions.ts');
    const names = ['Ann', 'Bartholomew-Max', 'Cy', 'Dee', 'Elisabeth von X', 'Fay', 'Gus', 'Wwwwwwwwwwwwwwww'];
    window.__room = (n, over = {}, room = {}) => ({ code: 'ABC234', phase: 'lobby', build: P.BUILD_ID, run: null, sky: C.RANDOM_SKY, race: R.CRUISE, results: null, players: Array.from({ length: n }, (_, id) => ({ id, nickname: names[id], connected: true, ready: false, restart: false, status: 'lobby', leader: id === 0, away: false, role: 'driver', seat: null, hazards: false, car: 'fortuner', ...over[id] })), ...room });
    window.__state = (room, you) => S.lobbyReducer(S.initialLobbyState('ABC234'), { type: 'message', msg: { t: 'welcome', you, room, now: 0 } });
    window.__show = (room, you) => { __app.menu.hide(); __app.runMenu.close(); __app.results.hide(); const v = S.lobbyView(window.__state(room, you)); __app.lobby.render(v, room.sky, room.race, false); return v; };
    window.__run = (room, you) => { __app.menu.hide(); __app.lobby.hide(); __app.runMenu.close(); const v = S.lobbyView(window.__state(room, you)); __app.runMenu.open(v); return v; };
    window.__look = (sel) => { const e = document.querySelector(sel); if (!e || e.hidden) return 'hidden'; const r = e.getBoundingClientRect(), vis = (x) => x.offsetParent !== null; const btn = [...e.querySelectorAll('button')].filter(vis), lit = btn.filter((x) => x.classList.contains('primary')).map((x) => x.textContent), out = btn.filter((x) => { const q = x.getBoundingClientRect(); return q.right > innerWidth + 0.5 || q.left < -0.5; }).map((x) => x.textContent), wait = [...e.querySelectorAll('.lobby-wait')].filter(vis).map((x) => { const q = x.getBoundingClientRect(); return `${x.textContent} [${q.top | 0}..${q.bottom | 0} of ${innerHeight}]`; }); const act = btn.find((x) => x.dataset.act === 'ready' || x.dataset.act === 'results-ready'), q = act?.getBoundingClientRect(); return { wide: e.scrollWidth > e.clientWidth + 1, panel: [r.left | 0, r.top | 0, r.right | 0, r.bottom | 0], lit, out, wait, ready: q ? `${act.textContent} [${q.top | 0}..${q.bottom | 0}]` : '-' }; };
    window.__R = R;
  });
  const all = {
    'one': ['lobby', () => __show(__room(1), 0)],
    'one-ready': ['lobby', () => __show(__room(1, { 0: { ready: true } }), 0)],
    'one-watches': ['lobby', () => __show(__room(1, { 0: { role: 'spectator' } }), 0)],
    'two-other-away': ['lobby', () => __show(__room(2, { 1: { away: true } }), 0)],
    'two-other-offline': ['lobby', () => __show(__room(2, { 1: { connected: false } }), 0)],
    'two-ready-waits': ['lobby', () => __show(__room(2, { 0: { ready: true } }), 0)],
    'two-last': ['lobby', () => __show(__room(2, { 0: { ready: true } }), 1)],
    'five-three-wait': ['lobby', () => __show(__room(5, { 0: { ready: true }, 2: { ready: true } }), 0)],
    'eight': ['lobby', () => __show(__room(8, { 0: { ready: true }, 7: { away: true } }), 0)],
    'eight-copilot': ['lobby', () => __show(__room(8, { 1: { role: 'passenger', seat: { car: 0, seat: 1 } } }, { race: __R.choiceOf('copilot', 5) }), 3)],
    'nobody-drives': ['lobby', () => __show(__room(2, { 0: { ready: true, role: 'spectator' }, 1: { ready: true, role: 'spectator' } }), 1)],
    'run-out-8': ['run', () => __run(__room(8, { 0: { status: 'driving' }, 1: { status: 'driving' }, 2: { status: 'driving' }, 3: { status: 'driving' }, 4: { status: 'driving' }, 5: { status: 'driving' }, 6: { status: 'driving' }, 7: { status: 'out' } }, { phase: 'running', run: { runId: 1, seed: 1, t0: 0, sky: { time: 'random', weather: 'random' }, cars: Array(8).fill(null), race: __R.CRUISE } }), 7)],
    'run-late': ['run', () => __run(__room(2, { 0: { status: 'driving' }, 1: { status: 'waiting' } }, { phase: 'running', run: { runId: 1, seed: 1, t0: 0, sky: { time: 'random', weather: 'random' }, cars: Array(8).fill(null), race: __R.CRUISE } }), 1)],
    'run-drives': ['run', () => __run(__room(2, { 0: { status: 'driving' }, 1: { status: 'driving' } }, { phase: 'running', run: { runId: 1, seed: 1, t0: 0, sky: { time: 'random', weather: 'random' }, cars: Array(8).fill(null), race: __R.CRUISE } }), 1)],
  };
  const want = process.env.ONLY?.split(',');
  for (const [w, h] of sizes) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(250);
    for (const [k, [kind, f]] of Object.entries(all)) { if (want && !want.includes(k)) continue; await p.evaluate(f); await p.waitForTimeout(60); const r = await p.evaluate((s) => window.__look(s), kind === 'run' ? '.panel.run-menu' : '.panel.lobby'); console.log(`${w}x${h} ${k}: ${JSON.stringify(r)}`); if (process.env.PICS !== '0') await p.screenshot({ path: `${out}/${name}-${k}-${w}x${h}.jpg`, type: 'jpeg', quality: 80 }); } }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 700)); } finally { await b.close(); }
