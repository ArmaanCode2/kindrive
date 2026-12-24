// Pictures of a character, without a window: node temp/tools/people/studio.mjs <id> [face|body|levels|bent|portrait]; the page server must run (BASE).
//   LEVEL=0..2  VIEWS="deg,up,far,aimx,aimy,aimz,fov;..."  SIZE=520x620  COLS=4  NAME=x ; portrait writes src/ui/portraits/<id>.webp
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, [id, what = 'face'] = process.argv.slice(2), out = 'temp/tools/out/people'; mkdirSync(out, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const FACE = '0,0.0,1.6,0,0.635,0.09,11;35,0.02,1.6,0,0.635,0.09,11;90,0.02,1.6,0,0.635,0.07,11;-40,0.05,1.6,0,0.635,0.09,11;-90,0.02,1.6,0,0.635,0.07,11;150,0.15,1.6,0,0.635,0.05,11;0,0,1.2,0,0.6,0.15,6.5;25,0.0,1.2,0.01,0.6,0.15,6.5', BODY = '0,0.25,3.2,0,0.24,0.2,24;40,0.4,3.2,0,0.24,0.2,24;90,0.2,3.2,0,0.24,0.2,24;-40,0.4,3.2,0,0.24,0.2,24;180,0.4,3.2,0,0.24,0.2,24;20,1.0,2.0,0,0.38,0.2,20';
const [w, h] = (process.env.SIZE ?? '520x620').split('x').map(Number), views = (process.env.VIEWS ?? (what === 'face' ? FACE : BODY)).split(';').map((v) => { const [deg, up, far, x, y, z, fov] = v.split(',').map(Number); return { deg, up, far, aim: [x, y, z], fov }; });
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] }), errors = new Set();
try {
  const p = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage(); p.on('pageerror', (e) => errors.add(e.message.slice(0, 300))); p.on('console', (e) => { if (e.type() === 'error') errors.add(e.text().slice(0, 300)); });
  await p.goto(`${process.env.BASE ?? 'http://127.0.0.1:5173'}/temp/tools/people/studio.html`); await p.waitForFunction(() => window.studio, null, { timeout: 30000 });
  if (what === 'portrait') {
    await p.evaluate((id) => studio.show(id, 0), id); const v = (process.env.VIEWS ? views[0] : { deg: 24, up: 0.03, far: 1.6, aim: [0, 0.605, 0.09], fov: 13 });
    const url = await p.evaluate((v) => studio.shoot(v, 320, 320, 0x2b3138, 'image/png'), v), small = await p.evaluate(async (url) => { const i = new Image(); i.src = url; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, 128, 128); return c.toDataURL('image/webp', 0.86); }, url);
    const b = Buffer.from(small.split(',')[1], 'base64'); mkdirSync('src/ui/portraits', { recursive: true }); writeFileSync(`src/ui/portraits/${id}.webp`, b); console.log(`portrait of ${id}: ${b.length} bytes`);
  } else {
    const shots = [];
    if (what === 'levels') for (const l of [0, 1, 2]) { const n = await p.evaluate(([id, l]) => studio.show(id, l), [id, l]); for (const v of [views[1], { deg: 30, up: 0.03, far: 1.6, aim: [0, 0.62, 0.09], fov: 12 }]) shots.push([`${l}: ${n}`, await p.evaluate(([v, w, h]) => studio.shoot(v, w, h), [v, w, h])]); }
    else { await p.evaluate(([id, l]) => studio.show(id, l), [id, Number(process.env.LEVEL ?? 0)]); if (what === 'bent') await p.evaluate(([id, a]) => studio.bent(id, 0, a), [id, Number(process.env.BEND ?? 0.9)]); for (const v of views) shots.push([`${v.deg}`, await p.evaluate(([v, w, h]) => studio.shoot(v, w, h), [v, w, h])]); }
    const s = await p.context().newPage(), cols = Number(process.env.COLS ?? (what === 'levels' ? 6 : what === 'face' ? 4 : 3)); await s.setViewportSize({ width: Math.min(1920, cols * w), height: 200 });
    await s.setContent(`<body style="margin:0;background:#111;display:grid;grid-template-columns:repeat(${cols},1fr);gap:3px">${shots.map(([, f]) => `<img style="width:100%;display:block" src="${f}">`).join('')}</body>`);
    const file = `${out}/${id}-${process.env.NAME ?? what}.jpg`; await s.screenshot({ path: file, type: 'jpeg', quality: 88, fullPage: true }); console.log(file);
  }
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 600)); } finally { console.log(errors.size ? [...errors].join('\n') : 'no errors'); await browser.close(); }
