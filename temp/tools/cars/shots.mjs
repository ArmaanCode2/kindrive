// Any mix of pictures of a model and of our car from it, in one browser and on one sheet (quicker than studio.mjs once for each): node temp/tools/cars/shots.mjs <id> <name> <jobs.json> ; BASE
// jobs: { size:"640x400", cols:3, level:0, shots:[{r:"source|game|inside", only, not, v:[deg,up,far,aimx,aimy,aimz,fov], eye:true, label, level}] }
import { pathToFileURL } from 'node:url'; import { mkdirSync, readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, [id, name, file] = process.argv.slice(2), out = 'temp/tools/out/cars'; mkdirSync(out, { recursive: true });
const J = JSON.parse(readFileSync(file, 'utf8')), m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const car = (await import(pathToFileURL(`${process.cwd()}/tools/models/cars/${id}.mjs`).href)).default, [w, h] = (J.size ?? '640x400').split('x').map(Number);
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] }), errors = new Set();
try {
  const p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage(); p.on('pageerror', (e) => errors.add(e.message.slice(0, 300))); p.on('console', (e) => { if (e.type() === 'error' && !/404/.test(e.text())) errors.add(e.text().slice(0, 300)); });
  await p.goto(`${process.env.BASE}/temp/tools/cars/studio.html`); await p.waitForFunction(() => window.studio, null, { timeout: 30000 });
  if (J.shots.some((s) => s.r === 'source')) await p.evaluate(([id, place]) => studio.source(id, place), [id, car.place]);
  const shots = []; let level = null;
  for (const s of J.shots) {
    const l = s.level ?? J.level ?? 0; if (s.r !== 'source' && l !== level) { console.log('level', l, 'body, wheel, inside', await p.evaluate(([id, k]) => studio.game(id, k), [id, l])); level = l; }
    if (s.r === 'source') await p.evaluate(([a, c]) => studio.only(a, c), [s.only ?? null, s.not ?? null]);
    const [d, u, f, x, y, z, fov] = s.v, v = s.eye ? { deg: 0, up: 0, far: 1, eye: [d, u, f], aim: [x, y, z], fov } : { deg: d, up: u, far: f, aim: x === undefined ? undefined : [x, y, z], fov: fov ?? (u > 20 ? 5 : undefined) };
    if (s.eval) await p.evaluate(s.eval);
    shots.push([s.label ?? `${s.r}${s.r === 'source' ? '' : ' L' + l} ${s.v.join(',')} ${s.only ?? ''}`, await p.evaluate(([r, v, w, h]) => studio.shoot(r, v, w, h), [s.r, v, w, h])]);
  }
  const s = await p.context().newPage(); await s.setViewportSize({ width: 1900, height: 200 });
  await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:12px sans-serif;display:grid;grid-template-columns:repeat(${J.cols ?? 3},1fr);gap:4px">${shots.map(([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="${f}"><figcaption>${t}</figcaption></figure>`).join('')}</body>`);
  await s.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 88, fullPage: true }); console.log(`${out}/${name}.jpg`);
} catch (e) { console.log('ERROR', String(e).slice(0, 600)); } finally { console.log(errors.size ? [...errors].slice(0, 6).join('\n') : 'no errors'); await b.close(); }
