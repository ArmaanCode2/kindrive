// How much traffic there is, in a real room in Brave: the leader picks the most, everybody has the same cars on the road: drivers, a watcher, whoever
// comes late or reloads. Then the run menu: the next mode is picked during the run, R and the button vote for it, and the run after it has another level.
// Needs the page and the room server. BASE= OUT= node temp/tools/traffic.mjs. About a minute.
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, out = process.env.OUT ?? 'temp/tools/out/traffic', base = process.env.BASE ?? 'http://127.0.0.1:5173', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m; mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion,WebRtcHideLocalIpsWithMdns', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = []; let bad = 0; const ok = (n, y, x = '') => { if (!y) bad++; console.log(`${y ? 'ok  ' : 'BAD '} ${n}: ${x}`); };
const page = async (who) => { const p = await (await browser.newContext({ viewport: { width: 1024, height: 640 } })).newPage(); p.setDefaultTimeout(120000); p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); p.on('console', (e) => { if (e.type() === 'error' || /THREE/.test(e.text())) errors.push(`${who}: ${e.text().slice(0, 200)}`); }); return p; };
/** Four games at once are much for one computer: a page draws its road only for a picture. Everything else in it goes on. */
const dark = (p) => p.evaluate(() => { const r = __game.renderer; window.__draw ??= r.render; r.render = () => {}; });
const shot = async (p, name) => { await p.evaluate(() => new Promise((done) => { __game.renderer.render = window.__draw; requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))); })); await p.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 87 }); await dark(p); };
const join = async (p, url, name) => { await p.goto(url); await p.locator('[data-act=join]:visible').waitFor(); await p.waitForTimeout(1500); await dark(p); await p.getByPlaceholder('What friends call you').fill(name); await p.keyboard.press('Enter'); await p.waitForFunction(() => __app.currentSession?.state.room, null, { timeout: 30000 }); };
const run = (p, id, ms) => p.waitForFunction(([id, ms]) => { const s = __app.currentSession; return s.timelineRunId === id && s.presentRunMs() > ms; }, [id, ms], { timeout: 120000 });
/** What this page has: the level its own traffic is set to, and a number for all cars between 1 and 4 km at run time 60 s, worked out by the code that draws them. */
const has = (p) => p.evaluate(async () => {
  const { carsInRange, trafficLevel } = await import('/src/traffic/conveyor.ts'), s = __app.currentSession, cars = [], n = carsInRange(s.timelineSeed, 60, 1000, 4000, cars); let sum = n;
  for (const c of cars.slice(0, n)) for (const v of [c.id, c.z, c.x ?? c.offset ?? 0, c.model]) sum = (Math.imul(sum, 31) + Math.round(v * 1000)) >>> 0;
  return { level: trafficLevel(), run: s.timelineRunId, mode: s.viewMode, n, sum };
});
const same = async (what, ps, level) => { const all = await Promise.all(ps.map(has)); ok(what, all.every((h) => h.level === level && h.n === all[0].n && h.sum === all[0].sum && h.n > 20), `${all[0].n} cars, ${all.map((h) => `${h.mode} ${h.level} ${h.sum}`).join(' | ')}`); };
const ready = (ps) => Promise.all(ps.map((p) => p.locator('[data-act=ready]:visible').click()));
const me = (p) => p.evaluate(() => { const s = __app.currentSession, r = s.state.room; return { vote: r.players.find((q) => q.id === s.you).restart, next: `${r.race.mode ?? (r.race.km ? 'race' : 'cruise')} ${r.race.km}`, shown: document.querySelector('[data-act=next-mode]')?.value, focus: document.activeElement?.dataset?.act ?? '', open: document.querySelector('.run-menu').offsetParent !== null }; });
const hud = (p) => p.evaluate(() => document.querySelector('.run-restart').textContent);
try {
  const names = ['Ann', 'Ben', 'Cem', 'Dan'], q = '?tier=low&sky=clear-day', [ann, ben, cem, dan] = await Promise.all(names.map(page));
  await ann.goto(`${base}/${q}`); await ann.locator('[data-act=create]:visible').waitFor(); await ann.waitForTimeout(1500); await dark(ann); await ann.getByPlaceholder('What friends call you').fill('Ann'); await ann.locator('[data-act=create]').click(); await ann.waitForURL(/\/r\//); const link = ann.url() + q;
  await join(ben, link, 'Ben'); await join(cem, link, 'Cem');
  await ann.locator('.lobby [data-act=traffic]').selectOption('packed'); await Promise.all([ben, cem].map((p) => p.waitForFunction(() => document.querySelector('.lobby [data-act=traffic]').value === 'packed', null, { timeout: 30000 })));
  ok('the others see it and cannot change it', await ben.evaluate(() => { const s = document.querySelector('.lobby [data-act=traffic]'); return s.disabled && /Rush hour/.test(document.querySelector('.lobby .traffic-line').textContent); }));
  await ready([ann, ben, cem]); await Promise.all([ann, ben, cem].map((p) => run(p, 1, 500))); await same('three drivers', [ann, ben, cem], 'packed');
  await join(dan, link, 'Dan'); await cem.evaluate(() => __app.currentSession.leaveCar()); await run(dan, 1, 0); await cem.waitForFunction(() => __app.currentSession.viewMode === 'spectate', null, { timeout: 30000 }); await same('one who came late, one who watches', [ann, ben, cem, dan], 'packed');
  await ben.reload(); await ben.waitForFunction(() => window.__app?.currentSession?.driving && __game.sim.trafficSeed === __app.currentSession.timelineSeed); await dark(ben); await same('one who reloaded', [ann, ben, cem, dan], 'packed');
  // The run menu of the leader: another mode for the next run.
  await dan.keyboard.press('Escape'); await ann.keyboard.press('Escape'); await ann.waitForTimeout(200); await shot(ann, '1-leader'); await ann.locator('[data-act=next-mode]').selectOption('chase'); await ann.waitForTimeout(500);
  let a = await me(ann); ok('picked during the run, and the focus is back', a.next === 'chase 10' && a.focus === 'close-menu', JSON.stringify(a)); await shot(ann, '2-picked');
  await ann.locator('[data-act=next-mode]').focus(); await ann.keyboard.press('r'); await ann.waitForTimeout(500); a = await me(ann); ok('R in the list is the vote, not the race', a.vote && a.next === 'chase 10' && a.shown === 'chase', JSON.stringify(a));
  await ann.waitForTimeout(600); await ann.locator('.run-menu [data-act=vote]').click(); await ann.waitForTimeout(500); a = await me(ann); ok('the button takes it back', !a.vote && a.focus === 'close-menu', JSON.stringify(a)); await ann.keyboard.press('r'); await ann.waitForTimeout(500); a = await me(ann); ok('R from the menu votes', a.vote, JSON.stringify(a));
  ok('the others read what comes', /^Next run: Police chase, 10 km\. 1 of 4 pressed restart/.test(await hud(ben)), await hud(ben)); await shot(ben, '3-hud'); await shot(ann, '4-voted');
  await ann.locator('[data-act=next-mode]').focus(); await ann.keyboard.press('Escape'); await ann.waitForTimeout(200); ok('Esc closes it from a list too', !(await me(ann)).open);
  await ben.keyboard.press('Escape'); await ben.waitForTimeout(200); await shot(ben, '5-guest'); const picks = await ben.evaluate(() => document.querySelector('[data-act=next-mode]').offsetParent !== null); ok('the choice is the leader\'s alone', !picks); await ben.locator('.run-menu [data-act=vote]').click(); await shot(dan, '6-late');
  await cem.keyboard.press('r'); await dan.keyboard.press('r'); await Promise.all([ann, ben, cem, dan].map((p) => run(p, 2, 300))); await same('the chase after it', [ann, ben, cem, dan], 'packed'); ok('it is a chase', (await me(ann)).next === 'chase 10' && await ben.evaluate(() => __app.currentSession.timelineRace.mode === 'chase'), await hud(ben));
  // Everybody out: the lobby again, and the lightest traffic for the next one.
  await Promise.all([ann, ben, cem, dan].map((p) => p.evaluate(() => __app.currentSession.leaveCar()))); await Promise.all([ann, ben, cem, dan].map((p) => p.locator('[data-act=results-ready]:visible').waitFor({ timeout: 60000 }))); await ann.evaluate(() => __app.currentSession.chooseTraffic('calm')); await ann.waitForTimeout(400);
  await Promise.all([ann, ben, cem, dan].map((p) => p.keyboard.press('r'))); await Promise.all([ann, ben, cem, dan].map((p) => run(p, 3, 300))); await same('the lightest', [ann, ben, cem, dan], 'calm');
} catch (e) { bad++; console.log('ERROR', String(e?.stack ?? e).slice(0, 900)); } finally { console.log(errors.length ? [...new Set(errors)].slice(0, 6).join('\n') : 'no errors', bad ? `${bad} BAD` : 'all ok'); await browser.close(); }
