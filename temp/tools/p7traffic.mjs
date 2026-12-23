// The traffic's vehicles close up: node temp/tools/p7traffic.mjs name; LOOKS=suv,van,... ANGLES="35,1.6,1;150,2,1" (degrees round, height, distance factor) SKY= TIER= HIT=1
import { pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'traffic', out = 'temp/tools/out/p7'; mkdirSync(out, { recursive: true });
const looks = (process.env.LOOKS ?? 'suv,crossover,pickup,taxi,van,truck,bus').split(','), views = (process.env.ANGLES ?? '35,1.6,1;150,2,1').split(';').map((v) => v.split(',').map(Number));
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
const errors = new Set(), shots = [];
try {
  const p = await (await browser.newContext({ viewport: { width: 960, height: 600 } })).newPage();
  p.on('pageerror', (e) => errors.add(e.message.slice(0, 400))); p.on('console', (e) => { if (e.type() === 'error') errors.add(e.text().slice(0, 900)); });
  await p.goto(`http://127.0.0.1:5173/?solo&traffic=light&tier=${process.env.TIER ?? 'high'}&seed=1&sky=${process.env.SKY ?? 'clear-day'}`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 40000 });
  await p.addStyleTag({ content: '#hud, .settings-gear, #ui { display: none !important }' });
  if (process.env.EVAL) await p.evaluate(process.env.EVAL);
  await p.evaluate((a) => { window.__ahead = a; }, Number(process.env.AHEAD ?? 16)); // metres in front of our car
  await p.evaluate(async (hit) => {
    const { LOOKS, lookOf } = await import('/src/render/carModel.ts'), g = __game, view = g.trafficView, begin = view.begin.bind(view), V = g.pos.constructor, up = g.rig.update.bind(g.rig);
    const slot = (look) => ({ hatch: 0, sedan: 1, roadster: 1, taxi: 1, suv: 2, pickup: 2, crossover: 2, van: 3, truck: 4, bus: 5 })[look];
    view.begin = (...a) => { begin(...a); const w = window.__want; if (!w) return; let id = 0; while (LOOKS[lookOf(slot(w.look), id)] !== w.look) id++; const road = g.sim.road, z = g.pos.z + window.__ahead + g.originZ, at = road.pointAt(z, road.offsetAt(g.pos.x, z - window.__ahead)); window.__h = at.y; window.__x = at.x; view.add(slot(w.look), id, w.color, new V(at.x, at.y, at.z - g.originZ), g.rot.clone(), 5, hit, true); window.__sh = [g.trafficView.shadows.of(0), [g.pos.x, g.pos.y, g.pos.z], road.elevation(z)]; };
    g.rig.update = (...a) => { up(...a); const w = window.__want; if (!w) return; const [deg, h, k] = w.view, c = g.rig.camera, r = deg * Math.PI / 180, d = ({ truck: 11, bus: 13.5 }[w.look] ?? 6.6) * k; c.position.set((window.__x ?? g.pos.x) + Math.sin(r) * d, (window.__h ?? g.pos.y - 0.57) + h, g.pos.z + window.__ahead + Math.cos(r) * d); c.lookAt((window.__x ?? g.pos.x), (window.__h ?? g.pos.y - 0.57) + (w.look === 'truck' || w.look === 'bus' ? 1.5 : 0.8), g.pos.z + window.__ahead); c.fov = 45; c.updateProjectionMatrix(); c.updateMatrixWorld(); };
  }, !!process.env.HIT);
  await p.waitForTimeout(1800); // the shaders of the first picture
  for (const [i, look] of looks.entries()) for (const [j, view] of views.entries()) { await p.evaluate((w) => { window.__want = w; }, { look, view, color: [3, 4, 0, 1, 5, 3, 6][i % 7] }); await p.waitForTimeout(250); const f = `${out}/traffic-${name}-${look}-${j}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 90 }); shots.push([`${look} ${view[0]}`, f]); if (process.env.LOG && !j) console.log(look, JSON.stringify(await p.evaluate(() => window.__sh))); }
  const s = await p.context().newPage(), cols = Number(process.env.COLS ?? 4); await s.setViewportSize({ width: 1920, height: 200 });
  await s.setContent(`<body style="margin:4px;background:#111;color:#eee;font:13px sans-serif;display:grid;grid-template-columns:repeat(${cols},${Math.round(1900 / cols) - 4}px);gap:4px">${shots.map(([t, f]) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}"><figcaption>${t}</figcaption></figure>`).join('')}</body>`);
  await s.screenshot({ path: `${out}/sheet-traffic-${name}.jpg`, type: 'jpeg', quality: 88, fullPage: true }); console.log(`${out}/sheet-traffic-${name}.jpg`);
} catch (e) { console.log('ERROR', String(e).slice(0, 500)); } finally { console.log(errors.size ? [...errors].join('\n').slice(0, 2000) : 'no errors'); await browser.close(); }
