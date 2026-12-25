// Every node and material of a model by itself, in one sheet: to find out what is what. node temp/tools/cars/mats.mjs <id> [pattern] ; BASE, NAME, COLS=6, SIZE=480x300
// VIEWS as in studio.mjs (EYE=1: from a place). A picture for each view of each piece; the pieces are the meshes of the file.
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, [id, pattern = '.'] = process.argv.slice(2), e = process.env, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const [w, h] = (e.SIZE ?? '480x300').split('x').map(Number), views = (e.VIEWS ?? '35,1.6,5.4;215,1.8,5.4').split(';').map((v) => { const [a, b, c, x, y, z, fov] = v.split(',').map(Number); return e.EYE ? { deg: 0, up: 0, far: 1, eye: [a, b, c], aim: [x, y, z], fov } : { deg: a, up: b, far: c, aim: x === undefined ? undefined : [x, y, z], fov }; });
const car = (await import(pathToFileURL(`${process.cwd()}/tools/models/cars/${id}.mjs`).href)).default, b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  const p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage(); await p.goto(`${e.BASE ?? 'http://127.0.0.1:5173'}/temp/tools/cars/studio.html`); await p.waitForFunction(() => window.studio, null, { timeout: 40000 });
  const shots = await p.evaluate(async ([id, place, pattern, views, w, h]) => {
    await studio.source(id, place); const list = [], out = [], re = new RegExp(pattern); studio.things.source.traverse((q) => { if (q.isMesh) list.push(q); });
    for (const q of list) q.visible = false;
    for (const q of list) { const name = `${q.name} | ${q.material.name}`; if (!re.test(name)) continue; q.visible = true; for (const v of views) out.push([name, studio.shoot('source', v, w, h)]); q.visible = false; }
    return out; }, [id, car.place, pattern, views, w, h]);
  const s = await (await b.newContext()).newPage(), cols = Number(e.COLS ?? 6); await s.setViewportSize({ width: 1920, height: 200 });
  await s.setContent(`<body style="margin:3px;background:#111;color:#eee;font:11px sans-serif;display:grid;grid-template-columns:repeat(${cols},1fr);gap:3px">${shots.map(([t, f]) => `<div><img style="width:100%;display:block" src="${f}">${t}</div>`).join('')}`);
  const file = `temp/tools/out/cars/${id}-${e.NAME ?? 'mats'}.jpg`; await s.screenshot({ path: file, type: 'jpeg', quality: 84, fullPage: true }); console.log(file, shots.length);
} catch (x) { console.log('ERROR', String(x).slice(0, 600)); } finally { await b.close(); }
