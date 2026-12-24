// Pictures of the cars, without a window: node temp/tools/cars/studio.mjs <id> [what] ; the page server must run (BASE).
//   what: source (the model alone, eight sides), compare (model above, ours below), cabin (the same for the inside alone: give EYE=1 and VIEWS), game (ours)
//   ONLY=<pattern of materials> NOT=<pattern>  LEVEL=0  VIEWS="deg,up,far[,aimx,aimy,aimz[,fov]];..." SIZE=640x400
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, [id, what = 'source'] = process.argv.slice(2), out = 'temp/tools/out/cars'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const [w, h] = (process.env.SIZE ?? '640x400').split('x').map(Number), EIGHT = '0,0.9,7.2;38,1.6,7.2;90,0.9,8.4;142,1.7,7.2;180,0.9,7.2;218,2.2,7.2;322,3.0,7.2;0,60,0.01';
const views = (process.env.VIEWS ?? EIGHT).split(';').map((v) => { const [deg, up, far, x, y, z, fov] = v.split(',').map(Number); return process.env.EYE ? { deg: 0, up: 0, far: 1, eye: [deg, up, far], aim: [x, y, z], fov } : { deg, up, far, aim: x === undefined ? undefined : [x, y, z], fov: fov ?? (up > 20 ? 5 : undefined) }; });
const car = (await import(pathToFileURL(`${process.cwd()}/tools/models/cars/${id}.mjs`).href)).default;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] }), errors = new Set();
try {
  const p = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage(); p.on('pageerror', (e) => errors.add(e.message.slice(0, 300))); p.on('console', (e) => { if (e.type() === 'error') errors.add(e.text().slice(0, 300)); });
  await p.goto(`${process.env.BASE ?? 'http://127.0.0.1:5173'}/temp/tools/cars/studio.html`); await p.waitForFunction(() => window.studio, null, { timeout: 30000 });
  const names = await p.evaluate(([id, place]) => studio.source(id, place), [id, car.place]); if (process.env.NAMES) console.log(names.join('\n'));
  if (process.env.ONLY || process.env.NOT) await p.evaluate(([a, b]) => studio.only(a, b), [process.env.ONLY ?? null, process.env.NOT ?? null]);
  const rows = what === 'compare' ? ['source', 'game'] : what === 'cabin' ? ['source', 'inside'] : what === 'game' ? ['game'] : ['source'], shots = [];
  if (rows[rows.length - 1] !== 'source') console.log('triangles: body, a wheel, inside', await p.evaluate(([id, level]) => studio.game(id, level), [id, Number(process.env.LEVEL ?? 0)]));
  for (const v of views) for (const r of rows) shots.push([`${r} ${v.deg}`, await p.evaluate(([r, v, w, h]) => studio.shoot(r, v, w, h), [r, v, w, h])]);
  const s = await p.context().newPage(), cols = Number(process.env.COLS ?? (rows.length > 1 ? 4 : 4)); await s.setViewportSize({ width: 1920, height: 200 });
  const cell = ([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="${f}"><figcaption>${t}</figcaption></figure>`;
  const pairs = rows.length > 1 ? views.map((_, i) => `<div>${cell(shots[i * 2])}${cell(shots[i * 2 + 1])}</div>`) : shots.map(cell);
  await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:12px sans-serif;display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px">${pairs.join('')}</body>`);
  const file = `${out}/${id}-${process.env.NAME ?? what}.jpg`; await s.screenshot({ path: file, type: 'jpeg', quality: 86, fullPage: true }); console.log(file);
} catch (e) { console.log('ERROR', String(e).slice(0, 600)); } finally { console.log(errors.size ? [...errors].slice(0, 6).join('\n') : 'no errors'); await browser.close(); }
void writeFileSync;
