// The words on the screen while one drives, in every mode, from outside and inside: pictures, and what of it stands over the road or how much of the picture it takes.
// W=1280 H=720 SKY=clear-day MODES=race,last,chase,copilot,bomb,duo node temp/tools/words.mjs name. Needs the page server and the room (8787) of the same commit. About 10 s a mode.
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const name = process.argv[2] ?? 'a', tier = process.env.TIER ?? 'high', sky = process.env.SKY ?? 'clear-day', local = process.env.LOCALAPPDATA, out = 'temp/tools/out/words', W = Number(process.env.W ?? 1280), H = Number(process.env.H ?? 720), modes = (process.env.MODES ?? 'race,last,chase,copilot,bomb,duo').split(','), base = process.env.BASE ?? 'http://127.0.0.1:5173';
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m; mkdirSync(out, { recursive: true });
const args = ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args });
const errors = [], pics = []; let bad = 0; const ok = (n, y, x = '') => { if (!y) bad++; console.log(`${y ? 'ok  ' : 'BAD '} ${n}: ${x}`); };
const page = async (who, size) => { const p = await (await browser.newContext({ viewport: size, reducedMotion: process.env.CALM ? 'reduce' : 'no-preference' })).newPage(); p.on('pageerror', (e) => errors.push(`${who}: ${e.stack?.slice(0, 400)}`)); p.on('console', (e) => { if (e.type() === 'error' || /THREE/.test(e.text())) errors.push(`${who}: ${e.text().slice(0, 200)}`); }); return p; };
const shot = async (p, n) => { const f = `${out}/${name}-${n}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 88 }); pics.push(f); };
/** Drives along `lane` (metres beside the middle) at __v; with __to, after that car and into it. */
const autopilot = (p, lane) => p.evaluate((lane) => { const g = __game, s = g.sim, r = s.road, step = s.step.bind(s); window.__v = 28; window.__lane = lane; window.__to = -1;
  s.step = (input) => { const c = s.car.body.translation(), q = s.car.body.rotation(), z = c.z + s.physics.originZ, l = s.car.body.linvel(), sp = Math.hypot(l.x, l.z), t = window.__to >= 0 ? __app.currentSession.remotes[window.__to] : null; let off = window.__lane, v = window.__v;
    if (t?.visible) { off = r.offsetAt(t.pose.px, t.pose.pz); v = Math.hypot(t.pose.vx, t.pose.vz) + 3 + 0.3 * Math.max(0, t.pose.pz - z - 5); }
    const to = r.pointAt(z + 12 + 0.6 * sp, off), h = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); let e = Math.atan2(to.x - c.x, to.z - z) - h; if (e > Math.PI) e -= 2 * Math.PI; if (e < -Math.PI) e += 2 * Math.PI;
    const d = v - sp; step({ ...input, steer: Math.max(-1, Math.min(1, e * 3)), throttle: Math.max(0, Math.min(1, 0.25 + 0.4 * d)), brake: d < -2 ? 0.4 : 0, analog: true }); }; }, lane);
const bomb = (p) => p.evaluate(() => { const s = __app.currentSession, b = s.bomb; return { t: Math.round(s.runMs()), you: s.you, holder: s.holder, left: __game.bombKit ? Math.round(__game.bombKit.show.left) : null, passes: b?.passes, n: b?.n, holds: b?.holds.length, sign: document.querySelector('.bomb-words')?.parentElement.innerText.replace(/\s+/g, ' '), toast: document.querySelector('.hud-toast').hidden ? '' : document.querySelector('.hud-toast').innerText.replace(/\s+/g, ' ') }; });
const until = (p, f, arg, ms = 40000) => p.waitForFunction(f, arg, { timeout: ms, polling: 30 });
/** What stands on the picture: every box with words or a colour of its own, in pixels. */
const boxes = (p) => p.evaluate(() => { const list = []; const go = (e) => { if (!e.checkVisibility?.({ opacityProperty: true, visibilityProperty: true })) return; const s = getComputedStyle(e), r = e.getBoundingClientRect(), own = [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()), painted = s.backgroundColor !== 'rgba(0, 0, 0, 0)' && !/, 0\)$/.test(s.backgroundColor);
    if ((own || painted) && r.width > 2 && r.height > 2 && r.width < innerWidth * 0.95) { list.push({ n: String(e.className?.baseVal ?? e.className) || e.tagName, x: r.x, y: r.y, w: r.width, h: r.height, t: e.textContent.replace(/\s+/g, ' ').slice(0, 60) }); return; } for (const c of e.children) go(c); };
  for (const id of ['hud', 'run']) { const e = document.getElementById(id); if (e) for (const c of e.children) go(c); } return list.filter((b) => !/^(hud-dial|dial|aid)/.test(b.n)); });
/** The road from behind the car or over the wheel: the middle of the picture, from under the signs down. */
const overRoad = (b) => b.x + b.w > W * 0.25 && b.x < W * 0.75 && b.y + b.h > Math.max(H * 0.16, 112);
const report = async (p, what) => { const list = await boxes(p), over = list.filter(overRoad), share = list.reduce((n, b) => n + b.w * b.h, 0) / (W * H) * 100; console.log(`${what}: ${share.toFixed(1)} % of the picture${over.length ? `, OVER THE ROAD: ${over.map((b) => `${b.n} "${b.t}" ${Math.round(b.y)}-${Math.round(b.y + b.h)}`).join('; ')}` : ''}`); for (const [i, a] of list.entries()) for (const b of list.slice(i + 1)) if (Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 2 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 2) console.log(`  on top of each other: ${a.n} and ${b.n}`); if (over.length) bad++; };
const WORDS = { race: ['Slipstream', 'Less wind behind another car: catch up, then pull out'], last: ['Cid is out', '3 cars left'], chase: ['You caught Ann!', '2 are still free'], copilot: ['A heart is gone', '2 are left. Back on the road in a moment'], duo: ['A heart is gone', '2 are left. Back on the road in a moment'] };
try {
  const size = { width: W, height: H }, [ann, ben] = await Promise.all([page('Ann', size), page('Ben', size)]);
  await ann.goto(`${base}/?tier=${tier}&sky=${sky}`); await ann.getByPlaceholder('What friends call you').fill('Ann', { timeout: 60000 }); await ann.locator('[data-act=create]').click(); await ann.waitForURL(/\/r\//);
  await ben.goto(ann.url() + `?tier=low&sky=${sky}`); await ben.locator('[data-act=join]:visible').waitFor({ timeout: 40000 }); await ben.getByPlaceholder('What friends call you').fill('Ben'); await ben.locator('[data-act=join]').click(); await ben.locator('[data-act=ready]:visible').waitFor({ timeout: 40000 });
  for (const mode of modes) {
    await ann.locator('[data-act=mode]').selectOption(mode); await until(ben, (m) => document.querySelector('[data-act=mode]')?.value === m, mode, 25000);
    const before = await ann.evaluate(() => __app.currentSession.state.room.run?.runId ?? -1);
    await Promise.all([ann, ben].map((p) => p.locator('[data-act=ready]:visible, [data-act=results-ready]:visible').first().click({ timeout: 20000 })));
    await Promise.all([ann, ben].map((p) => until(p, (id) => { const s = __app.currentSession; return s.state.room.run && s.state.room.run.runId !== id && s.runMs() > 300; }, before, 60000)));
    if (mode === modes[0]) await Promise.all([autopilot(ann, -2.9), autopilot(ben, -6.2)]);
    await Promise.all([ann, ben].map((p) => p.keyboard.down('w')));
    await until(ann, (ms) => __app.currentSession.runMs() > ms, mode === 'bomb' ? 5400 : 3000);
    await Promise.all([ann, ben].map((p) => p.evaluate((w) => { if (w) __game.hud.tell(w[0], w[1]); }, WORDS[mode]))); await ann.waitForTimeout(250);
    for (const [p, who] of [[ann, 'Ann'], [ben, 'Ben']]) { await shot(p, `${mode}-${who}`); await report(p, `${mode} ${who}`); }
    if (mode === 'race') { await ann.evaluate(() => __game.hud.pass(250, 2, 1250)); await ann.waitForTimeout(200); await shot(ann, 'pass'); await report(ann, 'close pass'); }
    if (!['copilot', 'duo'].includes(mode)) { await ann.evaluate(() => __game.rig.setMode?.('cockpit')); await ann.waitForTimeout(400); await shot(ann, `${mode}-in`); await report(ann, `${mode} inside`); await ann.evaluate(() => __game.rig.setMode?.('chase')); }
    await Promise.all([ann, ben].map((p) => p.keyboard.up('w')));
    await Promise.all([ann, ben].map((p) => p.evaluate(() => __app.currentSession.driving && __app.currentSession.leaveCar()))); await until(ann, () => __app.currentSession.state.room.phase === 'lobby', null, 30000);
    await Promise.all([ann, ben].map((p) => p.locator('.panel.results:visible').waitFor({ timeout: 25000 }))); await ann.getByText('Back to the lobby').first().click(); await ben.getByText('Back to the lobby').first().click(); await ann.locator('[data-act=mode]:visible').waitFor({ timeout: 20000 });
  }
} catch (e) { bad++; console.log('ERROR', String(e?.stack ?? e).slice(0, 700)); } finally { console.log(errors.length ? [...new Set(errors)].slice(0, 8).join('\n') : 'no errors', bad ? `${bad} BAD` : 'all ok'); console.log(`${pics.length} pictures`); await browser.close(); }
