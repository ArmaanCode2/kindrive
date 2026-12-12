// Settings dialog check in Brave against the harness page (settings-harness.html) on a local Vite server.
// Usage: node settings-check.mjs [baseUrl] [outDir]   (default http://127.0.0.1:5182, out/settings)
// Opens the dialog, changes a value in every section, checks keyboard use (tabs, focus trap, Esc, focus
// return, keys kept from the game), reloads and checks the values were kept, resets, and takes screenshots.
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PW = 'C:/Users/armaa/AppData/Local/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js';
const BRAVE = 'C:/Users/armaa/AppData/Local/BraveSoftware/Brave-Browser/Application/brave.exe';
const pwMod = await import(pathToFileURL(PW).href);
const { chromium } = pwMod.default ?? pwMod;

const base = process.argv[2] ?? 'http://127.0.0.1:5182';
const out = process.argv[3] ?? 'out/settings';
mkdirSync(out, { recursive: true });
const url = `${base}/temp/tools/settings-harness.html`;

const result = { checks: [], logs: [] };
let failed = 0;
const check = (name, ok, value) => {
  result.checks.push({ name, ok, value });
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${value === undefined ? '' : ` ${JSON.stringify(value)}`}`);
};

const browser = await chromium.launch({ executablePath: BRAVE, headless: false, args: ['--use-angle=d3d11'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') result.logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => result.logs.push(`[pageerror] ${e.message}`));
  const shot = (f) => page.screenshot({ path: join(out, f) });
  const h = (expr) => page.evaluate(`(() => { const h = window.__harness; return ${expr}; })()`);
  const active = () => page.evaluate(() => {
    const a = document.activeElement;
    return a ? `${a.tagName.toLowerCase()}${a.getAttribute('aria-label') ? `[${a.getAttribute('aria-label')}]` : ''}:${(a.textContent || a.id || '').trim().slice(0, 30)}` : null;
  });
  const dialogOpen = () => page.evaluate(() => document.querySelector('dialog.settings').open);
  const press = async (key, times = 1) => { for (let i = 0; i < times; i++) await page.keyboard.press(key); };

  await page.goto(url);
  const gear = page.getByRole('button', { name: 'Settings', exact: true });
  await gear.waitFor();
  await shot('01-closed-menu.png');

  // F4 with the dialog closed goes through the store.
  await page.locator('body').click({ position: { x: 900, y: 600 } });
  await press('F4');
  await page.waitForTimeout(150);
  check('F4 saves the next tier in the store', (await h('h.store.get().graphics.tier')) === 'low', await h('h.store.get().graphics.tier'));
  check('F4 applies it once', (await h("h.calls.filter((c) => c.startsWith('applyTier')).length")) === 1, await h("h.calls.filter((c) => c.startsWith('applyTier'))"));

  // Open.
  await gear.click();
  check('opens', await dialogOpen());
  check('onOpenChange(true), input blocked', (await h('h.opens.join()')) === 'true' && (await h('h.input.isBlocked')), await h('h.opens'));
  check('focus starts on the selected tab', (await active()) === 'button:Graphics', await active());
  check('gear aria-expanded', (await gear.getAttribute('aria-expanded')) === 'true');
  check('F4 choice shown', await page.getByRole('radio', { name: 'Low' }).isChecked());
  await shot('02-open-graphics.png');

  // Graphics.
  await page.getByRole('radio', { name: 'Mid' }).check();
  await page.getByRole('slider', { name: 'Maximum resolution' }).focus();
  await press('ArrowLeft', 3);
  await page.getByRole('switch', { name: 'Shadows' }).click();
  await page.getByRole('radio', { name: 'Far' }).check();
  await page.getByRole('radio', { name: '30 fps' }).check();
  const g = await h('h.store.get().graphics');
  check('graphics applied to the store', g.tier === 'mid' && g.renderScaleCap === 0.85 && !g.shadows && g.viewDistance === 'far' && g.fpsCap === 30, g);
  const wanted = ['applyTier mid manual', 'setRenderScaleCap 0.85', 'setShadows false', 'setViewDistance far', 'setFpsCap 30'];
  const calls = await h('h.calls');
  check('graphics reached the game', wanted.every((w) => calls.includes(w)), calls.slice(-10));
  check('slider value text for screen readers', (await page.getByRole('slider', { name: 'Maximum resolution' }).getAttribute('aria-valuetext')) === '85 percent');
  check('no run note outside a run', !(await page.locator('.settings-run-note').isVisible()));
  await shot('03-graphics-changed.png');

  // Dragging the resolution slider applies once, on release (not once per step).
  const scaleCalls = () => h("h.calls.filter((c) => c.startsWith('setRenderScaleCap')).length");
  const callsBefore = await scaleCalls();
  const box = await page.getByRole('slider', { name: 'Maximum resolution' }).boundingBox();
  const yMid = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.7, yMid);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + box.width * (0.7 - i * 0.07), yMid);
  const midDrag = { calls: (await scaleCalls()) - callsBefore, shown: await page.locator('.set-value').first().textContent() };
  await page.mouse.up();
  const afterDrag = { calls: (await scaleCalls()) - callsBefore, stored: await h('h.store.get().graphics.renderScaleCap') };
  check('drag: value shown while dragging, nothing applied until release', midDrag.calls === 0 && midDrag.shown !== '85%', midDrag);
  check('drag: applied exactly once on release', afterDrag.calls === 1 && afterDrag.stored < 0.85, afterDrag);
  await page.getByRole('slider', { name: 'Maximum resolution' }).focus();
  await press('End');
  await press('ArrowLeft', 3); // back to 85% for the reload check below
  check('back to 85%', (await h('h.store.get().graphics.renderScaleCap')) === 0.85);

  // Controls.
  await page.getByRole('tab', { name: 'Controls' }).click();
  await page.getByRole('slider', { name: 'Steering sensitivity' }).focus();
  await press('ArrowRight', 2);
  await page.getByRole('slider', { name: 'Gamepad dead zone' }).focus();
  await press('ArrowRight', 3);
  await page.getByRole('switch', { name: 'Invert vertical look' }).click();
  const c = await h('h.store.get().controls');
  check('controls applied', c.steeringSensitivity === 1.1 && c.gamepadDeadzone === 0.15 && c.invertLook === true, c);
  await shot('04-controls.png');
  await page.locator('.settings-body').evaluate((b) => { b.scrollTop = b.scrollHeight; });
  await shot('04b-controls-keys.png');

  // Keys pressed inside the dialog never reach the game's window listeners.
  const before = await h('h.windowKeys.length');
  await press('KeyR');
  await press('KeyC');
  await press('F4');
  check('keys inside the dialog stay away from the game', (await h('h.windowKeys.length')) === before, await h('h.windowKeys.slice(-3)'));
  check('F4 inside the dialog did nothing', (await h('h.store.get().graphics.tier')) === 'mid');

  // Camera.
  await page.getByRole('tab', { name: 'Camera' }).click();
  await page.getByRole('radio', { name: 'Cockpit' }).check();
  await page.getByRole('slider', { name: 'Field of view' }).focus();
  await press('ArrowRight', 5);
  await page.getByRole('slider', { name: 'Look sensitivity' }).focus();
  await press('ArrowLeft', 4);
  const cam = await h('h.store.get().camera');
  check('camera applied', cam.defaultView === 'cockpit' && cam.fovOffset === 5 && cam.mouseSensitivity === 0.8, cam);
  await shot('05-camera.png');

  // Display.
  await page.getByRole('tab', { name: 'Display' }).click();
  await page.getByRole('radio', { name: 'mph' }).check();
  await page.getByRole('switch', { name: 'Show control hints' }).click();
  const d = await h('h.store.get().display');
  check('display applied', d.units === 'mph' && d.showHud === true && d.showHints === false, d);
  await shot('06-display.png');

  // Audio: Master and Effects work (the horn), Engine and Interface wait.
  await page.getByRole('tab', { name: 'Audio' }).click();
  const audioState = await page.locator('.settings-panel:not([hidden]) input[type=range]').evaluateAll((els) => els.map((e) => e.disabled));
  check('audio: Master and Effects enabled, Engine and Interface disabled, note shown',
    JSON.stringify(audioState) === '[false,false,true,true]' && await page.getByText('Engine and interface sounds arrive in a later update.').isVisible(), audioState);
  await page.getByRole('slider', { name: 'Master volume' }).focus();
  await press('ArrowLeft', 4);
  check('master volume applied', (await h('h.store.get().audio.master')) === 0.8, await h('h.store.get().audio'));
  await shot('07-audio.png');

  // Tabs by keyboard (wrap), then the focus trap.
  await page.getByRole('tab', { name: 'Audio' }).focus();
  await press('ArrowRight');
  check('ArrowRight on the last tab wraps to Graphics', (await active()) === 'button:Graphics'
    && await page.getByRole('tab', { name: 'Graphics' }).getAttribute('aria-selected') === 'true');
  await page.getByRole('button', { name: 'Done' }).focus();
  await press('Tab');
  check('Tab from Done wraps to the close button', (await active()) === 'button[Close settings]:×', await active());
  await press('Shift+Tab');
  check('Shift+Tab from the close button wraps to Done', (await active()) === 'button:Done', await active());

  // Esc closes; focus returns to the gear; Space and Enter afterwards do not reopen it.
  await press('Escape');
  check('Esc closes', !(await dialogOpen()));
  check('focus back on the gear', (await active()) === 'button[Settings]:', await active());
  check('onOpenChange(false), input unblocked', (await h('h.opens.join()')) === 'true,false' && !(await h('h.input.isBlocked')));
  await press('Space');
  await press('Enter');
  await page.waitForTimeout(100);
  check('Space then Enter after closing do not reopen', !(await dialogOpen()) && (await h('h.opens.length')) === 2, await active());
  await shot('08-closed-again.png');

  // Reload: values kept.
  await page.reload();
  await gear.waitFor();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('kindrive.settings')));
  check('saved in localStorage', saved.graphics.renderScaleCap === 0.85 && saved.camera.fovOffset === 5 && saved.display.units === 'mph', saved);
  await gear.click();
  const shown = {
    mid: await page.getByRole('radio', { name: 'Mid' }).isChecked(),
    scale: await page.getByRole('slider', { name: 'Maximum resolution' }).inputValue(),
    shadows: await page.getByRole('switch', { name: 'Shadows' }).isChecked(),
    far: await page.getByRole('radio', { name: 'Far' }).isChecked(),
    fps30: await page.getByRole('radio', { name: '30 fps' }).isChecked(),
  };
  check('values kept after reload (dialog shows them)', shown.mid && shown.scale === '85' && !shown.shadows && shown.far && shown.fps30, shown);
  check('values kept after reload (game got them at start)', (await h('h.calls.join("|")')).includes('applyTier mid manual'), await h('h.calls'));
  await shot('09-after-reload.png');
  await page.getByRole('tab', { name: 'Camera' }).click();
  check('camera kept after reload', await page.getByRole('radio', { name: 'Cockpit' }).isChecked()
    && (await page.getByRole('slider', { name: 'Field of view' }).inputValue()) === '5');
  await shot('10-after-reload-camera.png');

  // Reset to defaults, then close with the X.
  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  const reset = await h('h.store.get()');
  check('reset to defaults', reset.graphics.tier === 'auto' && reset.camera.fovOffset === 0 && reset.display.units === 'kmh', reset.graphics);
  check('dialog follows the reset', await page.getByRole('radio', { name: 'Chase' }).isChecked()
    && (await page.getByRole('slider', { name: 'Field of view' }).inputValue()) === '0');
  check('reset announced', (await page.getByRole('status').textContent()) === 'Settings reset to defaults.');
  await shot('11-reset.png');
  await page.getByRole('button', { name: 'Close settings' }).click();
  check('close button closes, focus on the gear', !(await dialogOpen()) && (await active()) === 'button[Settings]:');

  // Gear beside a visible run roster; narrow screen.
  await page.goto(`${url}?run`);
  await gear.waitFor();
  const boxes = await page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect().toJSON();
    return { gear: r('.settings-gear'), run: r('.run-panel') };
  });
  check('gear clear of the run roster', boxes.gear.right <= boxes.run.left, boxes);
  await shot('12-run-roster.png');
  await gear.click();
  const note = page.locator('.settings-run-note');
  check('during a run the dialog says the car keeps going', await note.isVisible()
    && (await note.textContent()) === 'Your car keeps going while settings are open.'
    && (await page.locator('dialog.settings').getAttribute('aria-describedby')) === (await note.getAttribute('id')));
  await shot('12b-run-note.png');

  // Two tabs: a change saved in tab B reaches tab A (open dialog included); A's next change keeps it.
  const tabB = await ctx.newPage();
  await tabB.goto(url);
  await tabB.getByRole('button', { name: 'Settings', exact: true }).waitFor();
  await tabB.evaluate(() => window.__harness.store.update({ display: { units: 'mph' } }));
  await page.waitForFunction(() => window.__harness.store.get().display.units === 'mph', null, { timeout: 5000 }).catch(() => {});
  await page.getByRole('tab', { name: 'Display' }).click();
  check('tab A picked up tab B\'s change (dialog too)', (await h('h.store.get().display.units')) === 'mph'
    && await page.getByRole('radio', { name: 'mph' }).isChecked());
  await page.getByRole('tab', { name: 'Camera' }).click();
  await page.getByRole('slider', { name: 'Field of view' }).focus();
  await press('ArrowRight', 3);
  const both = await page.evaluate(() => JSON.parse(localStorage.getItem('kindrive.settings')));
  check('tab A\'s next change keeps tab B\'s', both.display.units === 'mph' && both.camera.fovOffset === 3, { units: both.display.units, fov: both.camera.fovOffset });
  await tabB.waitForFunction(() => window.__harness.store.get().camera.fovOffset === 3, null, { timeout: 5000 }).catch(() => {});
  check('and tab B follows tab A back', (await tabB.evaluate(() => window.__harness.store.get().camera.fovOffset)) === 3);
  await tabB.close();
  await press('Escape');

  const narrow = await ctx.newPage();
  await narrow.setViewportSize({ width: 390, height: 740 });
  await narrow.goto(url);
  await narrow.getByRole('button', { name: 'Settings', exact: true }).click();
  const overflow = await narrow.evaluate(() => {
    const d = document.querySelector('dialog.settings').getBoundingClientRect();
    return { left: d.left, right: d.right, width: innerWidth, scrollW: document.querySelector('.settings-body').scrollWidth, clientW: document.querySelector('.settings-body').clientWidth };
  });
  check('narrow: dialog fits, no sideways scroll', overflow.left >= 0 && overflow.right <= overflow.width && overflow.scrollW <= overflow.clientW, overflow);
  await narrow.screenshot({ path: join(out, '13-narrow.png') });
  await narrow.getByRole('tab', { name: 'Controls' }).click();
  const tabsBox = await narrow.locator('.settings-tabs').boundingBox();
  check('tab strip keeps its height on a tall panel', tabsBox.height >= 34, tabsBox);
  await narrow.screenshot({ path: join(out, '14-narrow-controls.png') });
} catch (err) {
  failed++;
  result.error = String(err?.stack ?? err);
  console.error(err);
} finally {
  writeFileSync(join(out, 'settings-result.json'), JSON.stringify(result, null, 2));
  await browser.close();
}
console.log(JSON.stringify({ failed, logs: result.logs }));
process.exit(failed ? 1 : 0);
