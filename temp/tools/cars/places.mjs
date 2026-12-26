// Where the number plates of a car go (PLACES in render/plates.ts): the distance at each level with the math of tests/render/plates.test.ts. node temp/tools/cars/places.mjs <id> <front y,wide[,lean]> <rear y,wide[,lean]> <police y>
// Without a lean the one with the smallest gap is looked for.
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, [id, f, r, police = '0.45'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true });
try {
  const p = await (await b.newContext()).newPage(); await p.goto(`${process.env.BASE ?? 'http://127.0.0.1:5173'}/temp/tools/cars/studio.html`); await p.waitForFunction(() => window.studio, null, { timeout: 40000 });
  console.log(await p.evaluate(async ([id, front, rear, py]) => {
    const [M, B, P, F, K, L] = await Promise.all(['playerModels', 'bodyMap', 'platePicture', 'plates', 'policeKit', 'policePaint'].map((n) => import(`/src/render/${n}.ts`))), out = []; for (const l of [2, 0, 1]) await M.loadCar(id, l); M.showCar(id);
    const { PLATE } = P, { FRAME } = F;
    for (const [end, [y, wide, lean]] of [['front', front], ['rear', rear]]) {
      const dir = end === 'front' ? 1 : -1, k = wide / PLATE.wide, hx = (PLATE.wide / 2 + FRAME.wide) * k, maps = [0, 1, 2, 3].map((level) => { const { body, glass } = M.playerCar(id, level); return { level, map: B.bodyMap(body, glass, end, 0.005), pos: body.getAttribute('position') }; });
      const at = (q, lean) => { const hy = (PLATE.high / 2 + FRAME.wide) * k * Math.cos(lean), t = Math.tan(lean), m = q.map, side = []; let far = -9; for (let j = 0; j < m.nv; j++) for (let i = 0; i < m.nu; i++) { const x = Math.abs(m.u0 + i * 0.005), h = m.v0 + j * 0.005, z = m.out[j * m.nu + i]; if (x > hx || Math.abs(h - y) > hy || z !== z) continue; far = Math.max(far, z * dir + t * (h - y)); if (x > hx - 0.005) side.push(z * dir + t * (h - y)); } for (let i = 0; i < q.pos.count; i++) if (q.pos.getZ(i) * dir > 1 && Math.abs(q.pos.getX(i)) < hx && Math.abs(q.pos.getY(i) - y) < hy) far = Math.max(far, q.pos.getZ(i) * dir + t * (q.pos.getY(i) - y)); side.sort((a, b) => a - b); return { z: far + 0.003, beside: far + 0.003 - side[side.length >> 1] }; };
      let best = lean; if (best === undefined) { let least = 9; for (let l = -0.3; l <= 0.45; l += 0.01) { const g = at(maps[0], l); const all = g.beside; if (all < least) { least = all; best = l; } } }
      const zs = maps.map((q) => at(q, best)); out.push(`${end}: { y: ${y}, lean: ${best.toFixed(3)}, wide: ${wide}, z: [${zs.map((g) => g.z.toFixed(3)).join(', ')}] } beside ${zs.map((g) => (g.beside * 1000).toFixed(0)).join(' ')} mm`);
    }
    const maps = Object.fromEntries(L.SIDES.map((s) => [s, L.mapOf(id, s)])), places = L.placesOf(maps, id), kit = K.buildKit(maps, places, (await import('/src/vehicle/shapes.ts')).SHAPES[id].width), lamp = kit.lamps.find((l) => l.ahead); out.push(`police: { y: ${py}, lean: 0, wide: 0.42, z: same(${(lamp.z - 0.012 + 0.003).toFixed(3)}) } the lamps at ${lamp.y.toFixed(3)}, top of the plate may reach ${(lamp.y - 0.035).toFixed(3)}, reaches ${(py + (PLATE.high / 2 + FRAME.wide) * 0.42 / PLATE.wide).toFixed(3)}`);
    out.push(`words: side ${places.side.high.toFixed(2)} (wants 0.2), bonnet ${places.bonnet.high.toFixed(2)} (0.15)${places.bonnet.sheet ? ' on a sheet' : ''}, boot ${places.boot.high.toFixed(2)} (0.1)${places.boot.sheet ? ' on a sheet' : ''}; doors ${places.rear.toFixed(2)} to ${places.front.toFixed(2)}, ${places.low.toFixed(2)} to ${places.belt.toFixed(2)}`);
    return out.join('\n');
  }, [id, f.split(',').map(Number), r.split(',').map(Number), Number(police)]));
} catch (e) { console.log('ERROR', String(e).slice(0, 700)); } finally { await b.close(); }
