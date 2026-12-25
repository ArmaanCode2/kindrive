import { browser, page, shot, errors, base } from './lib.mjs';
const name = (p) => p.getByPlaceholder('What friends call you');
const run = (p) => p.evaluate(() => { const r = __app.currentSession?.state.room; return r && { phase: r.phase, run: r.run?.runId, plays: r.run?.race.mode ?? (r.run?.race.km ? 'race' : 'cruise'), next: r.race.mode ?? (r.race.km ? 'race' : 'cruise') }; });
try {
  const p = await page('Ann', 1280, 720); await p.goto(`${base}/?tier=low`); await p.waitForFunction(() => window.__game?.mode === 'menu', null, { timeout: 90000 }); await p.waitForTimeout(3000); await name(p).fill('Ann'); await p.locator('[data-act=create]').click(); await p.locator('[data-act=ready]:visible').waitFor({ timeout: 30000 }); await p.locator('[data-act=ready]').click();
  await p.waitForFunction(() => __app.currentSession?.driving && __app.currentSession.runMs() > 1500, null, { timeout: 40000 }); console.log('in a run', JSON.stringify(await run(p)));
  // The page has no control for it during a run; the room takes it all the same.
  await p.evaluate(() => { const s = document.querySelector('.lobby [data-act=mode]'); s.value = 'last'; s.dispatchEvent(new Event('change')); }); await p.waitForTimeout(1500); console.log('the leader picked Last one out', JSON.stringify(await run(p)));
  await p.waitForTimeout(3000); await p.keyboard.press('r'); await p.waitForTimeout(5500); console.log('after R', JSON.stringify(await run(p))); await shot(p, 'midrun-mode-changed');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300); await p.locator('.run-menu [data-act=leave]').click(); await p.waitForTimeout(800); console.log('address after Leave room:', new URL(p.url()).pathname, '| the code on the menu:', await p.evaluate(() => document.querySelector('.menu input.code').value || 'none'));
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 700)); } finally { console.log(errors.length ? errors.slice(0, 4).join('\n') : 'no page errors'); await browser.close(); }
