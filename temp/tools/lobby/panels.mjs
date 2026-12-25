// The panels on the harness page (temp/tools/lobby-harness.html): made-up rooms, no 3D. node temp/tools/lobby/panels.mjs <folder>
// CASES: file with [name, w, h, call, state, act]; TABLE="1024x640 1280x720": what fits, for every mode and number of players. ORDER=1: nothing may look
// otherwise when style.css stands behind the lobby's file (the built game) or before it (while one develops).
import { existsSync, readFileSync } from 'node:fs';
import { launch, page, shot, errors, base } from './kit.mjs';
const out = process.argv[2], back = process.env.BACK ?? ''; // (BACK: a folder with pictures of the cars, cars-<2|4|8>-<width>.jpg from cars.mjs, to lay behind the panels)
const fits = (p) => p.evaluate(() => {
  const panel = [...document.querySelectorAll('.panel')].find((e) => e.offsetParent || e.getClientRects().length), pb = panel.getBoundingClientRect(), people = panel.querySelector('.lobby-people'), game = panel.querySelector('.lobby-game'), foot = panel.querySelector('.lobby > .lobby-actions') ?? [...panel.querySelectorAll('.lobby-actions')].at(-1), out = [], r = { panel: Math.round(pb.height) };
  const see = (name, e, top, low) => { if (!e || !e.getClientRects().length) { out.push(`${name}: none`); return; } const q = e.getBoundingClientRect(); if (q.bottom > low + 1 || q.top < top - 1) out.push(`${name} ${Math.round(q.bottom - low)}`); };
  if (people?.getClientRects().length) {
    const wide = getComputedStyle(people).position === 'absolute', qb = people.getBoundingClientRect(), low = foot.getBoundingClientRect().top, qlow = wide ? qb.bottom : low, qtop = wide ? qb.top : pb.top;
    see('players', people.querySelector('.roster li:last-child'), qtop, qlow); see('seat', people.querySelector('.fold-head'), qtop, qlow); see('mode', panel.querySelector('[data-act=mode]'), pb.top, low); if (panel.querySelector('.car-row').getClientRects().length) see('car', panel.querySelector('.car-row'), pb.top, low); see('driver', panel.querySelector('.look-row'), pb.top, low); see('road', game.querySelector('.fold-head'), pb.top, low); see('wait', panel.querySelector('.lobby-wait'), pb.top, pb.bottom); see('ready', panel.querySelector('[data-act=ready]'), pb.top, pb.bottom);
    if (wide && (qb.top < 0 || qb.right > innerWidth + 1)) out.push('PEOPLE OUTSIDE');
    Object.assign(r, { people: Math.round(qb.height), from: Math.round(qb.top), hid: wide ? `${game.scrollHeight - game.clientHeight}/${people.scrollHeight - people.clientHeight}` : `${panel.scrollHeight - panel.clientHeight}` });
  } else r.hid = `${panel.scrollHeight - panel.clientHeight}`;
  if (pb.top < 0 || pb.bottom > innerHeight + 1 || pb.right > innerWidth + 1 || document.documentElement.scrollWidth > innerWidth) out.push('OUTSIDE');
  const cut = [...panel.querySelectorAll('.btn:not(.small), .fold-line, .name, .field-label, .lobby-wait, .role, .room, .tag, .role-car-title, .sign-line')].filter((e) => e.getClientRects().length && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => `${e.className}:${e.textContent.slice(0, 24)}`);
  const amber = [...panel.querySelectorAll('.btn')].filter((e) => e.getClientRects().length && getComputedStyle(e).backgroundColor === 'rgb(242, 178, 51)').map((e) => e.textContent);
  return { ...r, out, cut, amber };
});
const line = (n, f) => console.log(`${n}: ${f.panel}${f.people ? ` people ${f.people} from ${f.from}` : ''} hid ${f.hid} [${f.amber}] ${f.out.join('; ')}${f.cut.length ? ` CUT ${f.cut.join(' | ')}` : ''}`);
const b = await launch();
try {
  const p = await page(b, 1280, 720); await p.goto(`${base}/temp/tools/lobby-harness.html`); await p.waitForFunction(() => document.documentElement.dataset.up === '1' && document.fonts.status === 'loaded', null, { polling: 200 });
  await p.evaluate(() => document.fonts.ready);
  // As in the built game: style.css behind the files that come later (vite.config.ts puts it at the end of the page). `place` false: as while one develops.
  const place = (built) => p.evaluate((built) => new Promise((ok) => { const l = document.querySelector('link[href*="style.css"]'); l.onload = () => ok(0); if (built) document.body.append(l); else document.head.prepend(l); }), built);
  const styles = () => p.evaluate(() => { const panel = [...document.querySelectorAll('.panel')].find((e) => e.getClientRects().length); return [panel.parentElement, panel, ...panel.querySelectorAll('*')].map((e) => { const c = getComputedStyle(e), o = { name: `${e.tagName.toLowerCase()}.${String(e.className).replace(/ /g, '.')}` }; for (const k of c) if (!/^(-webkit-locale|perspective-origin|transform-origin|block-size|inline-size|width|height)$/.test(k)) o[k] = c.getPropertyValue(k); return o; }); });
  let differs = 0;
  /** What looks otherwise when the two files stand the other way round: nothing may. */
  const order = async (name) => { const built = await styles(); await place(false); const dev = await styles(); await place(true); const seen = new Set(); built.forEach((a, i) => { for (const k in a) if (a[k] !== dev[i]?.[k] && !seen.has(a.name + k)) { seen.add(a.name + k); differs++; console.log(`  ORDER ${name}: ${a.name} ${k}: built ${a[k]}, dev ${dev[i]?.[k]}`); } }); };
  await place(true); await p.addStyleTag({ content: '* { transition: none !important }' });
  if (process.env.CASES) for (const [name, w, h, call, s, act] of JSON.parse(readFileSync(process.env.CASES, 'utf8'))) {
    const f = `${back}cars-${s.n > 5 ? 8 : s.n > 2 ? 4 : 2}-${w}.jpg`; // (what one saw there before, under the new panels)
    await p.setViewportSize({ width: w, height: h });
    await p.evaluate((d) => { const a = document.getElementById('app').style; a.backgroundImage = d ? `url(${d})` : ''; }, existsSync(f) ? `data:image/jpeg;base64,${readFileSync(f).toString('base64')}` : '');
    await p.evaluate(([call, s]) => window[call](s), [call, s]);
    await p.evaluate(() => { for (const e of document.querySelectorAll('.lobby-game, .lobby-people, .panel')) e.scrollTop = 0; document.activeElement?.blur?.(); });
    if (act) await p.evaluate(act);
    await p.waitForTimeout(300); line(`${name} ${w}`, await fits(p)); if (out) await shot(p, `${out}/${name}-${w}.jpg`); if (process.env.ORDER) await order(`${name} ${w}`);
  }
  if (process.env.ORDER) console.log(`order of the files: ${differs} differences`);
  for (const [w, h] of (process.env.TABLE ?? '').split(' ').filter(Boolean).map((s) => s.split('x').map(Number))) {
    await p.setViewportSize({ width: w, height: h }); await p.evaluate(() => __show({ n: 1, code: 'NEWONE' }));
    for (const [mode, m] of [['cruise', {}], ['race', { mode: 'race', km: 10 }], ['last', { mode: 'last' }], ['chase', { mode: 'chase', km: 5 }], ['copilot', { mode: 'copilot', km: 5 }], ['party', { party: 0 }]]) for (const n of [1, 2, 4, 5, 8]) for (const lead of n > 1 ? [true, false] : [true]) {
      const seats = mode === 'copilot' && n >= 2 ? Object.fromEntries(Array.from({ length: Math.floor(n / 2) }, (_, i) => [2 * i + 1, [2 * i, 1]])) : undefined;
      await p.evaluate((s) => __show(s), { ...m, n, lead, seats, ready: n > 2 ? [2, 3] : [] }); line(`${w} ${mode} ${n} ${lead ? 'leader' : 'guest'}`, await fits(p));
    }
  }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 900)); } finally { console.log([...new Set(errors)].slice(0, 6).join('\n') || 'no errors'); await b.close(); }
