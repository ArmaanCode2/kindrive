import { browser, page, shot, measure, tabs, focus, errors, base, SIZES } from './lib.mjs';
const phone = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const ready = async (p, act) => { await p.locator(`[data-act=${act}]:visible`).waitFor({ timeout: 90000 }); await p.waitForTimeout(1800); };
try {
  // A second visit: a name and a record are there.
  const p = await page('second', 1280, 720); await p.addInitScript(() => { if (!localStorage.getItem('kindrive.nickname')) { localStorage.setItem('kindrive.nickname', 'Ann'); localStorage.setItem('kindrive.best', JSON.stringify({ distance: 8450, points: 1240 })); } });
  await p.goto(`${base}/?tier=low`); await ready(p, 'solo'); console.log('second visit, focus', await focus(p));
  for (const [w, h] of SIZES) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(400); await shot(p, `menu-second-${w}x${h}`); await measure(p, 'menu second'); }
  // A friend opens the link: with a name from last time, and without.
  await p.setViewportSize({ width: 1280, height: 720 }); await p.goto(`${base}/r/ABC234?tier=low`); await ready(p, 'join'); console.log('link, name known: focus', await focus(p)); await shot(p, 'link-known-1280x720'); await measure(p, 'link known'); await p.keyboard.press('Enter'); await p.waitForTimeout(800); console.log('Enter without focus: still the join panel?', await p.locator('[data-act=join]:visible').count()); await tabs(p, 16, 'link known');
  const q = await page('new friend', 1280, 720); await q.goto(`${base}/r/ABC234?tier=low`); await ready(q, 'join'); console.log('link, new: focus', await focus(q)); for (const [w, h] of SIZES) { await q.setViewportSize({ width: w, height: h }); await q.waitForTimeout(400); await shot(q, `link-new-${w}x${h}`); await measure(q, 'link new'); }
  // The settings.
  await p.goto(`${base}/?tier=low`); await ready(p, 'solo'); for (const [w, h] of [[1280, 720], [1024, 640]]) { await p.setViewportSize({ width: w, height: h }); await p.locator('.settings-gear').click(); await p.waitForTimeout(300); const t = p.locator('.settings [role=tab]'), n = await t.count(); for (let i = 0; i < n; i++) { await t.nth(i).click(); await p.waitForTimeout(150); await shot(p, `settings-${i + 1}-${w}x${h}`); console.log(`settings ${w}x${h}`, await t.nth(i).textContent(), await p.evaluate(() => { const b = document.querySelector('.settings-body'), d = document.querySelector('.settings').getBoundingClientRect(); return `scroll ${b.scrollHeight}/${b.clientHeight}, box ${Math.round(d.width)}x${Math.round(d.height)}`; })); } await p.keyboard.press('Escape'); await p.waitForTimeout(200); }
  // The phone.
  for (const [w, h] of [[390, 844], [844, 390]]) {
    const f = await page('phone', w, h, phone); await f.goto(`${base}/?tier=low`); await ready(f, 'solo'); await shot(f, `phone-menu-${w}x${h}`); await measure(f, 'phone menu'); console.log('coarse', await f.evaluate(() => [matchMedia('(pointer: coarse)').matches, matchMedia('(any-pointer: fine)').matches]));
    await f.goto(`${base}/r/ABC234?tier=low`); await ready(f, 'join'); await shot(f, `phone-link-${w}x${h}`); await measure(f, 'phone link'); await f.locator('.settings-gear').tap(); await f.waitForTimeout(400); await shot(f, `phone-settings-${w}x${h}`); await f.context().close();
  }
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 700)); } finally { console.log(errors.length ? errors.slice(0, 6).join('\n') : 'no page errors'); await browser.close(); }
