// The words while one drives, at their longest, in many windows: does anything lie on anything else, or outside the picture? No game runs, only the style sheets with the same boxes.
// node temp/tools/lines.mjs. Needs the page server. About 10 s. Pictures: temp/tools/out/lines/.
import { pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, out = 'temp/tools/out/lines', base = process.env.BASE ?? 'http://127.0.0.1:5173';
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m; mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true });
const SIZES = [[1920, 1080], [1600, 860], [1366, 768], [1280, 720], [1151, 700], [1100, 700], [1000, 640], [901, 600], [800, 600], [640, 480], [390, 780]];
const LONG = ['Maximilian der Große', 'Konstantinopolitan', 'Ann', 'Bartholomew Smith', 'Ekaterina Petrowna', 'Ben', 'WWWWWWWWWWWWWWWWWWWW', 'Christopher Lee Jr'];
const d = (c, html, tag = 'div') => `<${tag} class="${c}">${html}</${tag}>`, s = (c, h) => d(c, h, 'span'), b = (c, h) => d(c, h, 'b'), i = (c, h = '') => d(c, h, 'i');
const heart = '<svg viewBox="0 0 24 24"><path d="M12 21C7 17 3 14 3 9a5 5 0 0 1 9-2 5 5 0 0 1 9 2c0 5-4 8-9 12z"/></svg>';
const race = (note = '') => d('run-race', d('race-line', b('race-place', '7th') + s('race-of', 'of 8') + s('race-left', '4.97 km to go') + s('race-time', '12:03.2')) + (note ? d('race-note', note) : ''));
const chase = d('run-race', d('race-line', b('race-place', 'Runner') + s('race-of', '') + s('race-left', '9.83 km to the gate') + s('race-time', 'police 1,120 m behind')));
const warn = (x, y) => d('mode-warn', b('mode-big', x) + s('mode-small', y)), toast = (x, y) => d('hud-toast', b('', x) + s('', y));
const bomb = d('bomb-sign', '<svg class="bomb-icon" viewBox="0 0 24 24"><circle cx="10" cy="14" r="7"/></svg>' + b('bomb-time', '27') + d('bomb-words', b('bomb-who', `${LONG[6]} has the bomb`) + s('bomb-where', '1,280 m behind you')) + i('bomb-bar', i('bomb-fill')));
const duo = d('duo', d('duo-team', s('duo-hearts', heart.repeat(3)) + s('duo-line', `${LONG[4]} is gone: 8 s`) + d('duo-rows', d('duo-row', s('duo-turning', '<svg class="duo-wheel" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>') + b('duo-name', LONG[0])) + d('duo-row', s('duo-pedals', s('duo-pedal', s('duo-word', 'Brake')) + s('duo-pedal', s('duo-word', 'Gas'))) + b('duo-name', LONG[4])))));
const crash = d('duo-crash', b('duo-crash-title', 'One team, two ideas') + s('duo-crash-line', `${LONG[4]}: gas 100 %`) + s('duo-crash-line', `${LONG[0]}: wheel hard left`));
const blind = d('blind', d('blind-team', s('blind-hearts', heart.repeat(3)) + s('blind-line', 'You guide. Arrow keys: a tap')));
const notes = d('blind-notes', b('blind-note', 'Sharp left bend') + s('blind-after', '20 m, then sharp right bend in 420 m'));
const list = (n) => d('run-panel', d('run-roster', LONG.slice(0, n).map((x, k) => d(`run-player${k === 5 ? ' offline' : ''}`, s('place', String(k + 1)) + s('swatch', '') + s('name', x) + s('gap', '-1,240 m') + s('tag', k === 5 ? 'offline' : ''), 'li')).join(''), 'ul') + d('run-restart', 'R: vote to start it'));
const chaseBar = d('chase-extra', s('chase-text', 'Close passes fill the boost') + i('chase-bar', i('chase-fill'))), count = d('run-countdown', '3');
const CASES = {
  race: { top: race('Close behind you') + toast('Slipstream', 'Catch up, then pull out'), run: '' }, start: { top: race() + toast('You are the guide', `${LONG[4]} sees nothing. Say it early!`) + notes, run: count + blind },
  chase: { top: chase + warn('Police behind you', 'You join them in 6') + toast(`${LONG[6]} was caught`, '2 are still free'), run: chaseBar }, last: { top: race('Close behind you') + warn('You are last', `Pass ${LONG[6]}: 24 m, 40 s left`) + toast(`${LONG[0]} is out`, '3 cars left'), run: '' },
  bomb: { top: bomb + toast(`${LONG[6]} blew up`, `It came from ${LONG[4]}. 6 are left`), run: '' }, duo: { top: race() + toast(`${LONG[4]} is gone`, 'The game stops unless they come back') + crash, run: duo }, copilot: { top: race() + notes + toast('A heart is gone', '2 are left'), run: blind },
};
mkdirSync(out, { recursive: true }); const css = ['bomb', 'duo', 'blind', 'chase'].map((f) => readFileSync(`src/ui/${f}.css`, 'utf8')).join('\n'); let bad = 0;
try {
  await Promise.all(SIZES.map(async ([w, h]) => {
    const p = await browser.newPage({ viewport: { width: w, height: h } }); await p.goto(base); await p.locator('.settings-gear').waitFor({ timeout: 40000 }); await p.addStyleTag({ content: css });
    await p.evaluate(() => { for (const id of ['app', 'ui', 'overlay', 'boot']) document.getElementById(id)?.remove(); document.body.style.background = '#8fa3b0'; });
    for (const [name, c] of Object.entries(CASES)) for (const n of [2, 8]) {
      const hits = await p.evaluate(([top, run]) => {
        const hud = document.getElementById('hud'); hud.hidden = false; hud.style.cssText = ''; document.getElementById('top').innerHTML = top; document.getElementById('run').innerHTML = run;
        const parts = [...document.querySelectorAll('#top > *, #run > :not(.duo, .blind), .duo > *, .blind > *, .settings-gear, .hud-panel')].filter((e) => e.checkVisibility()).map((e) => ({ n: String(e.className).split(' ')[0], r: e.getBoundingClientRect(), wide: e.scrollWidth > e.clientWidth + 1 && !/hud-panel|run-countdown/.test(e.className) })), out = [];
        parts.forEach((a, i) => { if (a.r.left < -1 || a.r.right > innerWidth + 1 || a.r.bottom > innerHeight + 1) out.push(`${a.n} outside`); if (a.wide) out.push(`${a.n} runs over its box`); for (const b of parts.slice(i + 1)) if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 1) out.push(`${a.n} x ${b.n}`); });
        const t = document.getElementById('top').getBoundingClientRect(); return { out, low: Math.round((t.bottom / innerHeight) * 100) };
      }, [c.top, c.run + list(n)]);
      if (hits.out.length) { bad++; console.log(`BAD ${w}x${h} ${name}, ${n} players: ${hits.out.join('; ')}`); } if (n === 8) console.log(`${w}x${h} ${name}: the lines end at ${hits.low} % of the height`);
      if (n === 8 && [1280, 1000, 640, 390].includes(w)) await p.screenshot({ path: `${out}/${w}-${name}.jpg`, type: 'jpeg', quality: 80 });
    }
    await p.close();
  }));
} catch (e) { bad++; console.log('ERROR', String(e?.stack ?? e).slice(0, 600)); } finally { console.log(bad ? `${bad} BAD` : 'all ok'); await browser.close(); }
