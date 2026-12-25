import { browser, page, shot, measure, tabs, focus, errors, base, SIZES } from './lib.mjs';
const name = (p) => p.getByPlaceholder('What friends call you');
try {
  const p = await page('first', 1600, 900);
  const t0 = Date.now();
  await p.goto(`${base}/?tier=mid`); await p.locator('[data-act=solo]:visible').waitFor({ timeout: 120000 }); console.log('menu after', Date.now() - t0, 'ms (dev server)'); await p.waitForTimeout(2500);
  console.log('focus at the start:', await focus(p));
  for (const [w, h] of SIZES) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(700); await shot(p, `menu-first-${w}x${h}`); await measure(p, 'menu first'); }
  await p.setViewportSize({ width: 1280, height: 720 }); await p.waitForTimeout(300);
  await tabs(p, 20, 'menu');
  await p.locator('[data-act=create]').click(); await p.waitForTimeout(400); await shot(p, 'menu-create-noname-1280x720'); await measure(p, 'create without a name');
  console.log('error seen:', await p.evaluate(() => { const e = document.querySelector('.menu-status'), r = e.getBoundingClientRect(), b = e.parentElement.getBoundingClientRect(); return [e.textContent, Math.round(r.top), Math.round(r.bottom), 'panel bottom', Math.round(b.bottom)]; }), 'focus', await focus(p));
  await name(p).fill('Ann'); await name(p).press('Enter'); await p.waitForTimeout(600); console.log('Enter in the name on the menu: url', p.url(), 'busy', await p.locator('.menu-status').first().textContent());
  // The car button: what a press does.
  await p.setViewportSize({ width: 1600, height: 900 }); await p.waitForTimeout(300);
  const cars = await p.evaluate(() => [...document.querySelectorAll('.menu .car-choice')].map((b) => [b.dataset.act, b.getAttribute('aria-label'), b.classList.contains('selected')])); console.log('cars', JSON.stringify(cars));
  for (const [act] of cars) { await p.locator(`.menu [data-act=${act}]`).click(); await p.waitForTimeout(900); await shot(p, `menu-${act}`); console.log(act, 'list open:', await p.evaluate(() => [...document.querySelectorAll('.car-list:popover-open')].map((l) => { const r = l.getBoundingClientRect(); const under = [...document.querySelectorAll('.menu button, .menu select, .menu .role-title')].filter((b) => { const q = b.getBoundingClientRect(); return !b.closest('.car-list') && q.top < r.bottom && q.bottom > r.top && q.left < r.right && q.right > r.left; }).map((b) => b.dataset.act || b.textContent); return { items: l.innerText.replace(/\n/g, ', '), covers: under }; }))); await p.keyboard.press('Escape'); }
  await p.locator('[data-act=join-code]').click(); await p.waitForTimeout(400); console.log('join: focus', await focus(p)); for (const [w, h] of SIZES) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(400); await shot(p, `menu-join-${w}x${h}`); await measure(p, 'join with code'); }
  await p.locator('[data-act=join]').click(); await p.waitForTimeout(300); await shot(p, 'menu-join-nocode'); console.log('join with no code:', await p.locator('.menu-status').textContent());
  await p.locator('input.code').fill('ZZZ999'); await p.locator('[data-act=join]').click(); await p.waitForTimeout(2500); await shot(p, 'join-wrong-code'); await measure(p, 'wrong code'); console.log(await p.evaluate(() => document.querySelector('.panel.lobby').innerText));
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 700)); } finally { console.log(errors.length ? errors.slice(0, 6).join('\n') : 'no page errors'); await browser.close(); }
