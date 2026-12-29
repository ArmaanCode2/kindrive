// The question about saved data in a finished build, by its buttons alone: asked, saved, not asked twice, and in the settings. BASE=http://127.0.0.1:8787 node temp/tools/keepbuilt.mjs
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:8787', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, errors = new Set(); let bad = 0;
const ok = (what, yes, said = '') => { if (!yes) bad++; console.log(`${yes ? 'ok  ' : 'BAD '} ${what}${said ? `: ${said}` : ''}`); };
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
try {
  const c = await b.newContext({ viewport: { width: 1280, height: 720 } }), p = await c.newPage(); p.setDefaultTimeout(40000); p.on('pageerror', (e) => errors.add(e.message.slice(0, 300))); p.on('console', (e) => { if (e.type() === 'error') errors.add(e.text().slice(0, 200)); });
  await p.goto(`${base}/?tier=low&keep`); const s = p.locator('dialog.keep [data-act=keep]'); await s.waitFor(); ok('asked, one week to begin with', await s.inputValue() === '1w', (await s.locator('option').allTextContents()).join(', '));
  await s.selectOption('2w'); await p.locator('[data-act=keep-save]').click(); const saved = await p.evaluate(() => localStorage.getItem('kindrive.keep')); ok('saved', /"2w"/.test(saved ?? ''), saved);
  await p.reload(); await p.locator('.settings-gear').waitFor(); await p.waitForTimeout(1500); ok('not asked twice', await p.locator('dialog.keep').count() === 0);
  await p.locator('.settings-gear').click(); await p.getByRole('tab', { name: 'Display' }).click(); ok('in the settings', await p.locator('dialog.settings [data-act=keep]').inputValue() === '2w');
  await p.getByRole('tab', { name: 'Controls' }).click(); const g = p.getByLabel('Steering sensitivity'); await g.focus(); await p.keyboard.press('End'); ok('the steering goes to', await g.getAttribute('aria-valuetext') === '200 percent', await g.getAttribute('aria-valuetext')); await p.keyboard.press('Escape');
  await p.locator('[data-act=solo]:visible').click(); await p.keyboard.down('w'); await p.waitForFunction(() => /[1-9]\d* ?km\/h|km\/h\s*[1-9]/i.test(document.body.innerText)); ok('and one drives', true);
} catch (e) { bad++; console.log('ERROR', String(e?.stack ?? e).slice(0, 400)); } finally { console.log(errors.size ? [...errors].join('\n') : 'no errors'); await b.close(); process.exitCode = bad || errors.size ? 1 : 0; }
