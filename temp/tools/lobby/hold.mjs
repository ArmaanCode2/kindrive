// The folded groups under a real mouse, on the harness page (temp/tools/lobby-harness.html): the button must stay under it, and a double
// click must press nothing else. Also how much room the names have. node temp/tools/lobby/hold.mjs <folder>
import { launch, page, shot, errors, base } from './kit.mjs';
const out = process.argv[2], SIZES = [[1280, 720], [1024, 640], [1920, 1080], [960, 600], [900, 1000], [800, 600], [390, 844], [375, 600]];
const TEAMS = { 2: { 1: [0, 1] }, 4: { 1: [0, 1], 3: [2, 1] }, 8: { 1: [0, 1], 3: [2, 1], 5: [4, 1], 7: [6, 1] } };
const b = await launch(); let bad = 0, clicks = 0;
/** What is under the mouse, and where the button is. */
const look = (p, act, at) => p.evaluate(([act, at]) => { const h = document.querySelector(`.lobby [data-act=${act}]`), r = h.getBoundingClientRect(), [x, y] = at ?? [r.x + 60, r.y + r.height / 2], e = document.elementFromPoint(x, y); return { x, y, top: r.top, open: h.getAttribute('aria-expanded') === 'true', on: h.contains(e), under: e ? `${e.tagName}.${e.className} ${e.textContent.slice(0, 24)}` : '', log: __log.length }; }, [act, at]);
try {
  const p = await page(b, 1280, 720); await p.goto(`${base}/temp/tools/lobby-harness.html`); await p.waitForFunction(() => window.__show); await p.evaluate(() => document.fonts.ready); await p.addStyleTag({ content: '* { transition: none !important }' });
  let room = 0;
  for (const [w, h] of SIZES) {
    await p.setViewportSize({ width: w, height: h });
    for (const n of [2, 4, 8]) for (const mode of ['cruise', 'chase', 'copilot']) for (const lead of [true, false]) {
      await p.evaluate((s) => __show(s), { n, mode, km: mode === 'cruise' ? 0 : 5, lead, seats: mode === 'copilot' ? TEAMS[n] : {}, code: `ROOM${String(++room).padStart(2, '0')}` });
      for (const act of ['fold-seat', 'fold-road']) {
        const name = `${w}x${h} ${n} ${mode} ${lead ? 'leader' : 'guest'} ${act}`;
        await p.evaluate((act) => document.querySelector(`.lobby [data-act=${act}]`).scrollIntoView({ block: 'center' }), act);
        if ((await look(p, act)).open) await p.evaluate((act) => document.querySelector(`.lobby [data-act=${act}]`).click(), act); // (Co-pilot has the seats open)
        await p.evaluate((act) => document.querySelector(`.lobby [data-act=${act}]`).scrollIntoView({ block: 'center' }), act);
        const was = await look(p, act), at = [was.x, was.y]; if (!was.on) { bad++; console.log('BAD ', name, 'cannot be clicked:', was.under); continue; }
        await p.mouse.move(...at);
        for (const step of ['open', 'close', 'double', 'open again']) {
          if (step === 'double') await p.mouse.dblclick(...at); else await p.mouse.click(...at);
          clicks++; const now = await look(p, act, at);
          if (!now.on || now.log !== was.log || Math.abs(now.top - was.top) > 4) /* (a pixel or two is rounding) */ { bad++; console.log('BAD ', name, step, 'moved', Math.round(now.top - was.top), 'under the mouse:', now.under, now.log !== was.log ? 'PRESSED' : ''); }
          if (now.open !== step.startsWith('open')) { bad++; console.log('BAD ', name, step, 'is', now.open ? 'open' : 'closed'); }
        }
        if (out && n !== 2 && mode === 'cruise' && lead && w !== 375) await shot(p, `${out}/${act}-${n}-${w}.jpg`);
        if ((await look(p, act, at)).open) await p.mouse.click(...at);
      }
    }
  }
  console.log(`${clicks} clicks, ${bad} BAD`);
  for (const [w, h] of [[960, 600], [1024, 640], [1200, 700], [1280, 720], [1400, 800], [390, 844]]) for (const n of [2, 6, 7, 8]) {
    await p.setViewportSize({ width: w, height: h });
    await p.evaluate((s) => __show(s), { n, names: ['Maximilian Müll.', 'Alexandra Berger', 'محمد عبد الرحمن', 'WWWWWWWWWWWWWWWW', 'Jonathan', 'Émilie-Charlotte', 'ŁukaszŻółćŚwięty', 'Hiro'], ready: [1], away: [2], wins: { 0: 12, 1: 3 } });
    const names = await p.evaluate(() => [...document.querySelectorAll('.lobby .name')].map((e) => [e.textContent, e.clientWidth, e.scrollWidth, e.closest('.roster-row').offsetHeight]));
    console.log(`${w} with ${n}: narrowest place ${Math.min(...await p.evaluate(() => [...document.querySelectorAll('.lobby .roster-line:not(.more)')].map((e) => Math.round(e.clientWidth - e.lastElementChild.offsetWidth - 6))))} px, cut: ${names.filter(([, a, c]) => c > a).map(([t, a, c]) => `${t} ${a}/${c}`).join(', ') || 'none'}, rows ${Math.max(...names.map((x) => x[3]))} px`);
    if (out && (w === 960 || w === 1200) && n > 6) await shot(p, `${out}/names-${n}-${w}.jpg`);
  }
} catch (e) { bad++; console.log('ERROR', String(e.stack).slice(0, 900)); } finally { console.log([...new Set(errors)].slice(0, 6).join('\n') || 'no errors', bad ? `${bad} BAD` : 'all ok'); await b.close(); }
