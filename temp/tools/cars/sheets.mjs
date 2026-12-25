// Several sheets of a car in one go: the model is loaded once. node temp/tools/cars/sheets.mjs <id> '<jobs as JSON>' ; BASE
// A job: { name, what: 'compare' | 'cabin' | 'game' | 'source' | 'inside', level, views: "deg,up,far[,x,y,z[,fov]];..." (eye: true: from a place), size: [w, h], cols, not, only }.
// '@std' instead of the jobs: eight sides at every level beside the model, and close pictures at 0, 1 and 2 (CLOSE=<views>).
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, [id, text] = process.argv.slice(2), out = 'temp/tools/out/cars'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const EIGHT = '0,0.9,7.2;38,1.6,7.2;90,0.9,8.4;142,1.7,7.2;180,0.9,7.2;218,2.2,7.2;322,3.0,7.2;0,60,0.01';
const jobs = text === '@std' ? [0, 1, 2, 3].flatMap((level) => [{ name: `compare-l${level}`, what: 'compare', level }, ...(level < 3 && process.env.CLOSE ? [{ name: `close-l${level}`, what: 'game', level, views: process.env.CLOSE, size: [900, 620], cols: 3 }] : [])]) : JSON.parse(text);
const car = (await import(pathToFileURL(`${process.cwd()}/tools/models/cars/${id}.mjs`).href)).default, errors = new Set();
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const p = await (await b.newContext({ viewport: { width: 900, height: 600 } })).newPage(); p.on('pageerror', (e) => errors.add(e.message.slice(0, 300)));
  await p.goto(`${process.env.BASE ?? 'http://127.0.0.1:5173'}/temp/tools/cars/studio.html`); await p.waitForFunction(() => window.studio, null, { timeout: 40000 });
  if (jobs.some((j) => j.what !== 'game' && j.what !== 'inside')) await p.evaluate(([id, place]) => studio.source(id, place), [id, car.place]);
  await Promise.all([]); let s = null;
  for (const j of jobs) {
    const views = (j.views ?? EIGHT).split(';').map((v) => { const [a, u, f, x, y, z, fov] = v.split(',').map(Number); return j.eye ? { deg: 0, up: 0, far: 1, eye: [a, u, f], aim: [x, y, z], fov } : { deg: a, up: u, far: f, aim: x === undefined ? undefined : [x, y, z], fov: fov ?? (u > 20 ? 5 : undefined) }; });
    const rows = { compare: ['source', 'game'], cabin: ['source', 'inside'], game: ['game'], inside: ['inside'], source: ['source'] }[j.what], [w, h] = j.size ?? [760, 500];
    const { shots, count } = await p.evaluate(async ([id, level, rows, views, w, h, only, not]) => { const count = rows.at(-1) === 'source' ? null : await studio.game(id, level); if (studio.things.source) studio.only(only ?? null, not ?? null); return { count, shots: views.flatMap((v) => rows.map((r) => [`${r} ${v.eye ? v.eye.join(' ') : v.deg}`, studio.shoot(r, v, w, h)])) }; }, [id, j.level ?? 0, rows, views, w, h, j.only, j.not]);
    s ??= await (await b.newContext()).newPage(); await s.setViewportSize({ width: 1920, height: 200 });
    const cell = ([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="${f}"><figcaption>${t}</figcaption></figure>`, cells = rows.length > 1 ? views.map((_, i) => `<div>${cell(shots[i * 2])}${cell(shots[i * 2 + 1])}</div>`) : shots.map(cell);
    await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:12px sans-serif;display:grid;grid-template-columns:repeat(${j.cols ?? 4},1fr);gap:4px">${cells.join('')}</body>`);
    const file = `${out}/${id}-${j.name}.jpg`; await s.screenshot({ path: file, type: 'jpeg', quality: 86, fullPage: true }); console.log(file, count ? `triangles: body, a wheel, inside ${count.join(', ')}` : '');
  }
} catch (e) { console.log('ERROR', String(e).slice(0, 600)); } finally { console.log(errors.size ? [...errors].slice(0, 6).join('\n') : 'no errors'); await b.close(); }
