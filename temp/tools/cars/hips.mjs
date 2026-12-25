// Where the seats of a model are: the cushion under each hip point, the backrest behind it, the roof over it, and where the middle of a seat is.
// node temp/tools/cars/hips.mjs swift,alto ; a car without a recipe: PLACE='{"scale":0.791,"back":true,"x":0,"y":0,"z":-0.213}'
// SCAN="x,z0,z1;..." gives the height of what one sits on along the car there.
import { pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, ids = process.argv[2].split(',');
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  await Promise.all(ids.map(async (id) => {
    const file = `tools/models/cars/${id}.mjs`, place = process.env.PLACE && !existsSync(file) ? JSON.parse(process.env.PLACE) : (await import(pathToFileURL(`${process.cwd()}/${file}`).href)).default.place;
    const p = await (await b.newContext()).newPage(); await p.goto(`${process.env.BASE ?? 'http://127.0.0.1:5173'}/temp/tools/cars/studio.html`); await p.waitForFunction(() => window.studio, null, { timeout: 40000 });
    const out = await p.evaluate(async ([id, place, scan]) => {
      await studio.source(id, place); const { THREE, things } = studio, o = things.source; o.updateMatrixWorld(true); const S = (await import('/src/vehicle/shapes.ts')).SHAPES[id], list = []; o.traverse((q) => { if (q.isMesh) list.push(q); });
      const ray = new THREE.Raycaster(), hit = (x, y, z, dx, dy, dz, far = 1.5) => { ray.set(new THREE.Vector3(x, y, z), new THREE.Vector3(dx, dy, dz)); ray.far = far; const h = ray.intersectObjects(list, false)[0]; return h ? h.distance : NaN; }, f = (v) => v.toFixed(3), say = [];
      if (S) for (const [i, [x, y, z]] of S.seats.entries()) { const top = y + 0.57 + 0.12, down = hit(x, top, z, 0, -1, 0), back = hit(x, y + 0.57 + 0.25, z, 0, 0, -1), up = hit(x, y + 0.57 + 0.5, z, 0, 1, 0); say.push(`${id} seat ${i}: hip ${f(y + 0.57)} at z ${f(z)}; cushion ${f(top - down)} (hip over it ${f(y + 0.57 - top + down)}), backrest ${f(back)} behind, roof ${f(y + 1.07 + up)} (${f(0.5 + up)} over the hip)`); }
      for (const s of scan) { const [x, z0, z1] = s, row = []; for (let z = z0; z <= z1 + 1e-6; z += 0.05) row.push(`${z.toFixed(2)}:${f(1.05 - hit(x, 1.05, z, 0, -1, 0))}`); say.push(`${id} x ${x}: ${row.join(' ')}`); }
      return say.join('\n');
    }, [id, place, (process.env.SCAN ?? '').split(';').filter(Boolean).map((v) => v.split(',').map(Number))]);
    console.log(out); await p.context().close();
  }));
} catch (e) { console.log('ERROR', String(e).slice(0, 500)); } finally { await b.close(); }
