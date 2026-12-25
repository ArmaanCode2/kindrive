import { browser, page, shot, measure, tabs, focus, errors, base, SIZES } from './lib.mjs';
const name = (p) => p.getByPlaceholder('What friends call you');
const all = [], stir = async () => { for (const p of all) await p.mouse.move(5 + Math.random() * 20, 5 + Math.random() * 20).catch(() => {}); };
const beat = setInterval(stir, 15000);
const join = async (p, url, who) => { all.push(p); await p.goto(url); await p.locator('[data-act=join]:visible').waitFor({ timeout: 90000 }); await name(p).fill(who); await p.locator('[data-act=join]').click(); await p.locator('[data-act=ready]:visible').waitFor({ timeout: 30000 }); };
const sizes = async (p, label) => { for (const [w, h] of SIZES) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(350); await shot(p, `${label}-${w}x${h}`); await measure(p, label); } await p.setViewportSize({ width: 1280, height: 720 }); await p.waitForTimeout(250); };
const text = (p) => p.evaluate(() => document.querySelector('.panel.lobby').innerText.replace(/\n+/g, ' / '));
try {
  const ann = await page('Ann', 1280, 720); all.push(ann); await ann.goto(`${base}/?tier=low`); await ann.locator('[data-act=solo]:visible').waitFor({ timeout: 90000 }); await name(ann).fill('Ann');
  const t = Date.now(); await ann.locator('[data-act=create]').click(); await ann.locator('[data-act=ready]:visible').waitFor({ timeout: 30000 }); console.log('room made in', Date.now() - t, 'ms; focus', await focus(ann)); await ann.waitForTimeout(800);
  await sizes(ann, 'lobby-1'); await tabs(ann, 26, 'lobby alone'); console.log(await text(ann));
  const url = ann.url() + '?tier=low';
  const ben = await page('Ben', 1280, 720); await join(ben, url, 'Ben'); console.log('guest: focus after joining', await focus(ben)); await ann.waitForTimeout(1500);
  await sizes(ann, 'lobby-2-leader'); await sizes(ben, 'lobby-2-guest'); console.log('guest text:', await text(ben)); await tabs(ben, 22, 'lobby guest');
  // Copying the link: what one sees.
  await ann.locator('[data-act=copy]').click(); await ann.waitForTimeout(300); await shot(ann, 'lobby-copied'); console.log('copy says', await ann.locator('[data-act=copy]').textContent());
  // The modes: where the button is, how much there is to scroll.
  for (const mode of ['cruise', 'race', 'last', 'chase', 'copilot', 'party']) { await ann.locator('[data-act=mode]').selectOption(mode); await ben.waitForFunction((m) => document.querySelector('.lobby [data-act=mode]').value === m, mode, { timeout: 15000 }); await ann.waitForTimeout(300); await measure(ann, `2 players, ${mode}, leader`); await shot(ann, `lobby-2-${mode}-leader-1280x720`); await shot(ben, `lobby-2-${mode}-guest-1280x720`); }
  await ann.locator('[data-act=mode]').selectOption('cruise'); await ann.waitForTimeout(500);
  // Ready, one of two.
  await ben.locator('[data-act=ready]').click(); await ann.waitForTimeout(500); await shot(ben, 'lobby-2-guest-ready'); await shot(ann, 'lobby-2-leader-other-ready'); console.log('Ben, ready:', await text(ben)); console.log('Ann, not ready:', await text(ann)); await ben.locator('[data-act=ready]').click();
  // Five players.
  for (const [i, who] of ['Cleo', 'Dan', 'Eva'].entries()) { const p = await page(who, 480, 320); await join(p, url, who); console.log(i, 'here'); }
  await ann.waitForTimeout(1500); await sizes(ann, 'lobby-5-leader'); await sizes(ben, 'lobby-5-guest');
  for (const mode of ['chase', 'copilot', 'party']) { await ann.locator('[data-act=mode]').selectOption(mode); await ben.waitForFunction((m) => document.querySelector('.lobby [data-act=mode]').value === m, mode, { timeout: 15000 }); await ann.waitForTimeout(300); await measure(ann, `5 players, ${mode}, leader`); await shot(ann, `lobby-5-${mode}-leader-1280x720`); }
  await ann.locator('[data-act=mode]').selectOption('copilot'); await ann.waitForTimeout(400); await ann.evaluate(() => document.querySelector('.panel.lobby').scrollTo(0, 420)); await ann.waitForTimeout(200); await shot(ann, 'lobby-5-copilot-scrolled'); await ann.locator('[data-act=make-teams]').click(); await ann.waitForTimeout(800); await ann.evaluate(() => document.querySelector('.panel.lobby').scrollTo(0, 0)); await shot(ann, 'lobby-5-copilot-teams'); console.log('teams:', await text(ann)); await ann.evaluate(() => document.querySelector('.panel.lobby').scrollTo(0, 9999)); await shot(ann, 'lobby-5-copilot-bottom');
  // Everybody ready but Ann.
  await ann.locator('[data-act=mode]').selectOption('cruise'); await ann.waitForTimeout(400); for (const p of all.slice(1)) await p.locator('[data-act=ready]').click(); await ann.waitForTimeout(600); await shot(ann, 'lobby-5-four-ready-leader'); await shot(ben, 'lobby-5-four-ready-guest'); console.log('Ann, all others ready:', (await text(ann)).slice(0, 400));
  await ben.setViewportSize({ width: 390, height: 844 }); await ben.waitForTimeout(400); await shot(ben, 'lobby-5-guest-390x844'); await measure(ben, 'narrow guest'); await ben.setViewportSize({ width: 844, height: 390 }); await ben.waitForTimeout(400); await shot(ben, 'lobby-5-guest-844x390'); await measure(ben, 'low guest');
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 900)); } finally { clearInterval(beat); console.log(errors.length ? errors.slice(0, 6).join('\n') : 'no page errors'); await browser.close(); }
