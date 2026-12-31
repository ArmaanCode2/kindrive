// Turns the model of a player's car into the game's: src/render/models/<id>.ts (levels 2 and 3, for everybody at once; what level 3 has of the inside is what shows through the windows on Low), <id>Mid.ts
// (level 1) and <id>Fine.ts (level 0). Run it as
//   node tools/models/bakeCar.mjs <id> [folder with the unpacked models]     (default: car_models/raw)
// The models are not in this repository: assets-src/cars/SOURCE.md says where they come from and under which licence.
//
// The same for every car: read, place, sort every triangle into a part and a material, take triangles away, work out how much sky
// each point sees, pack. What is special about one car stands in tools/models/cars/<id>.mjs:
//   place      from the file to the game (metres, y = 0 the road, +Z ahead, +X left, z = 0 the middle of the car). `back`: its nose looks to -Z in the file; `quarter`: to -X; both: to +X
//              `wide`: this many times as wide as in the file (where the model is not as wide as the car it shows)
//   sort(q)    where a triangle goes and what it is made of: [part, material], several of them, or null to leave it out.
//              q: { m: material's name, o: names of its nodes, c: its middle, n: its normal, rgb: its colour, size: of the piece? }
//              parts: 'body', 'glass', 'wheel' (one is enough: `wheel` says which), 'cabin', 'steering' (turns with the wheel), 'shell' (roof
//              and pillars from inside; not drawn while the camera flies out of the car after a crash)
//   mirror(q)  true: this triangle changes sides, before `sort` sees it (q: m, o, c as in the file). For the inside of a car with the wheel on the right
//   only(path, q) false: a whole part of the model is left out before anything is worked out for it (most of a big model is an engine nobody sees). It may also take triangles
//              out of q.i right here: a model with a million of them needs minutes and gigabytes otherwise
//   pictures   what is a picture on this car, not a colour for each point (sheets.mjs): the livery of a race car, dials, stitching, carbon. Its looks say which one is on them
//   looks      materials of its own: { name: { color, surface: [coat, headlamp, tail lamp, own colour], metal, rough } }; use them as LOOK.name
//   wheel      { at: middle of the wheel taken, radius, width, side: 1 left or -1 right }, rim: radius of the rim as a share of the tyre's
//   tyre       the wheel of the model has its own tyre, and the game makes none: [[share of the radius, colour of the ring from there on, how far out it is there], ...] as it looks when it turns quickly
//   spokes     how much of each ring of the rim its spokes cover, for the same moment (temp/tools/cars/spokes.mjs prints both)
//   steering   { at, tilt, radius }: the middle of the rim, how far its top leans away from the driver (more than 0; temp/tools/cars/rim.mjs measures it), its radius
//   extra      ({ add, mesh, bins }): more triangles, made here (add: a sheet from a function; mesh: a three.js geometry; bins[part]: what is there)
//   counts     triangles per level where the usual ones do not fit
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { readModel } from './gltf.mjs';
import { MAT, OWN } from './materials.mjs';
import { compact, openness, pack, simplify, unwoven, weld, WHEEL_DIRS } from './mesh.mjs';
import { layout, markOf, placeOn, SHEET, spanOf } from './sheets.mjs';

const [id, folder = 'car_models/raw'] = process.argv.slice(2), car = (await import(`./cars/${id}.mjs`)).default, say = (...a) => console.log(...a), t0 = Date.now();
const COUNTS = { body: [45000, 15000, 6500, 1600], glass: [3000, 1200, 420, 90], wheel: [5000, 1500, 400, 60], cabin: [60000, 22000, 6500, 1500], steering: [9000, 4000, 900, 100], shell: [8000, 3500, 1000, 250], ...car.counts };
const { parts, colorAt } = readModel(`${folder}/${id}`), P = car.place, turned = P.quarter ? (P.back ? (x, z) => [-z, x] : (x, z) => [z, -x]) : P.back ? (x, z) => [-x, -z] : (x, z) => [x, z], bins = { body: [], glass: [], wheel: [], cabin: [], steering: [], shell: [] };
const wide = P.wide ?? 1, point = (p, o) => { const [x, z] = turned(p[o], p[o + 2]); return [x * P.scale * wide + P.x, p[o + 1] * P.scale + P.y, z * P.scale + P.z]; };
/** (Where a shape is made wider its normals turn the other way.) */
const normal = (p, o) => { const [x, z] = turned(p[o], p[o + 2]), n = [x / wide, p[o + 1], z], l = wide === 1 ? 1 : Math.hypot(...n) || 1; return n.map((v) => v / l); };

// ---- pictures: where each corner lies on those of the game.
const own = Object.values(car.looks ?? {}), sheets = car.pictures ? layout(car.pictures) : null; let across = 0;
function spots(q, k, mat) {
  const l = own[mat - OWN], t = l?.picture ? q.look.picture ?? q.look.bumps : l?.weave ? q.look.bumps ?? q.look.picture : null, uv = t && (q.uvs[l.set ?? t.set] ?? q.uv); if (!uv) return undefined;
  const s = k.map((i) => (l.picture ? [uv[i * 2] * t.scale[0] + t.offset[0], uv[i * 2 + 1] * t.scale[1] + t.offset[1]] : [uv[i * 2], uv[i * 2 + 1]])), lo = [0, 1].map((c) => Math.floor(Math.min(...s.map((p) => p[c])) + 1e-4));
  for (const p of s) { p[0] -= lo[0]; p[1] -= lo[1]; } if (l.picture && s.some((p) => p[0] > 1.01 || p[1] > 1.01)) across++;
  if (!l.picture) { const by = spanOf(l); return s.map(([x, y]) => [x / by, y / by]); }
  return l.picture === 'livery' ? s : s.map((p) => placeOn(sheets.at[l.picture], Math.min(1, p[0]), Math.min(1, p[1])));
}

// ---- which pieces hang together: some things are only told apart by their size or place as a whole.
function pieces(q) {
  const n = q.p.length / 3, ids = new Map(), of = new Int32Array(n), up = [], root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < n; i++) { const [x, y, z] = point(q.p, i * 3), k = `${Math.round(x * 4000)},${Math.round(y * 4000)},${Math.round(z * 4000)}`; let a = ids.get(k); if (a === undefined) { ids.set(k, (a = up.length)); up.push(a); } of[i] = a; }
  for (let t = 0; t < q.i.length; t += 3) { up[root(of[q.i[t + 1]])] = root(of[q.i[t]]); up[root(of[q.i[t + 2]])] = root(of[q.i[t]]); }
  const boxes = new Map();
  for (let i = 0; i < n; i++) { const r = root(of[i]), p = point(q.p, i * 3); let b = boxes.get(r); if (!b) boxes.set(r, (b = { lo: [9, 9, 9], hi: [-9, -9, -9] })); for (let k = 0; k < 3; k++) { b.lo[k] = Math.min(b.lo[k], p[k]); b.hi[k] = Math.max(b.hi[k], p[k]); } }
  return (i) => boxes.get(root(of[i]));
}
const lost = new Map();
for (const q of parts) {
  if (car.only && !car.only(q.path, q)) { lost.set(q.material, (lost.get(q.material) ?? 0) + q.i.length / 3); continue; }
  const piece = car.pieces === false ? null : pieces(q);
  for (let t = 0; t < q.i.length; t += 3) {
    const k = [q.i[t], q.i[t + 1], q.i[t + 2]], v = k.map((i) => point(q.p, i * 3)), n = k.map((i) => normal(q.n, i * 3));
    // The files are drawn from both sides, the game only from the front: turn what is wound against its normals.
    let flipped = false;
    const a = v[1].map((x, j) => x - v[0][j]), b = v[2].map((x, j) => x - v[0][j]), f = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    if (n.reduce((s, m) => s + m[0] * f[0] + m[1] * f[1] + m[2] * f[2], 0) < 0) { v.reverse(); n.reverse(); flipped = !flipped; }
    const mid = (l) => [0, 1, 2].map((j) => (l[0][j] + l[1][j] + l[2][j]) / 3), over = car.mirror?.({ m: q.material, o: q.path, c: mid(v) }) === true;
    if (over) { for (const x of [...v, ...n]) x[0] = -x[0]; v.reverse(); n.reverse(); flipped = !flipped; }
    const u = q.uv ? (k.reduce((s, i) => s + q.uv[i * 2], 0) / 3) : 0, w = q.uv ? (k.reduce((s, i) => s + q.uv[i * 2 + 1], 0) / 3) : 0;
    const tri = { m: q.material, o: q.path, c: mid(v), n: mid(n), get rgb() { return colorAt(q, u, w); }, get box() { const b = piece ? piece(k[0]) : null; return b && over ? { lo: [-b.hi[0], b.lo[1], b.lo[2]], hi: [-b.lo[0], b.hi[1], b.hi[2]] } : b; } };
    const to = car.sort(tri); if (!to) { lost.set(q.material, (lost.get(q.material) ?? 0) + 1); continue; }
    for (const [part, mat] of Array.isArray(to[0]) ? to : [to]) { if (mat === undefined) throw new Error(`no such material: ${q.material}`); const s = sheets ? spots(q, flipped ? [...k].reverse() : k, mat) : undefined; bins[part].push(s ? { v, n, mat, s } : { v, n, mat }); }
  }
}
if (across) say('triangles that go over the edge of their picture:', across);
/** `at(u, v)`: a sheet made here, nu x nv, seen from where its normals point (`flip`: from the other side). */
const add = (part, nu, nv, at, mat, flip = false) => {
  const q = (i, k) => at(i / nu, k / nv), n = (i, k) => { const a = q(Math.min(nu, i + 1), k), b = q(Math.max(0, i - 1), k), c = q(i, Math.min(nv, k + 1)), d = q(i, Math.max(0, k - 1)), x = a.map((y, j) => y - b[j]), y = c.map((z, j) => z - d[j]), r = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], l = (Math.hypot(...r) || 1) * (flip ? -1 : 1); return r.map((z) => z / l); };
  for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) for (const c of [[[i, k], [i + 1, k], [i + 1, k + 1]], [[i, k], [i + 1, k + 1], [i, k + 1]]]) { const v = c.map((x) => q(...x)), m = c.map((x) => n(...x)); if (flip) { v.reverse(); m.reverse(); } bins[part].push({ v, n: m, mat }); }
};
/** A three.js shape (with places and normals, in the car's space) of one material. */
const mesh = (part, g, mat) => { const p = g.getAttribute('position'), n = g.getAttribute('normal'), at = g.index ? Array.from(g.index.array) : Array.from({ length: p.count }, (_, i) => i); for (let i = 0; i < at.length; i += 3) { const k = [at[i], at[i + 1], at[i + 2]]; bins[part].push({ v: k.map((j) => [p.getX(j), p.getY(j), p.getZ(j)]), n: k.map((j) => [n.getX(j), n.getY(j), n.getZ(j)]), mat }); } };
car.extra?.({ add, mesh, bins, MAT });

// ---- the wheel: around its own middle, its outside toward +X, 1 = radius of the tyre, half its width 0.3. (Tyres are made in the game: tyres.ts.)
{
  const w = car.wheel, s = w.side ?? 1;
  bins.wheel = bins.wheel.filter((t) => t.v.every((q) => Math.hypot(q[1] - w.at[1], q[2] - w.at[2]) < w.radius * 1.05 && Math.abs(q[0] - w.at[0]) < w.width)).map((t) => {
    const v = t.v.map((q) => [(s * (q[0] - w.at[0])) / w.width * 0.6, (q[1] - w.at[1]) / w.radius, (s * (q[2] - w.at[2])) / w.radius]), n = t.n.map((q) => [s * q[0], q[1], s * q[2]]);
    return { v, n, mat: t.mat, s: t.s };
  });
}
// ---- the steering wheel: middle of the rim at the origin, facing the driver (-Z), 1 = its radius.
if (car.steering) {
  const { at, tilt, radius } = car.steering, c = Math.cos(tilt), s = Math.sin(tilt), back = ([x, y, z]) => [x, y * c + z * s, -y * s + z * c];
  bins.steering = bins.steering.map((t) => ({ mat: t.mat, s: t.s, v: t.v.map((q) => back(q.map((x, k) => (x - at[k]) / radius))), n: t.n.map(back) }));
}

// ---- levels of detail, and the sky each point sees.
const read = Date.now();
const whole = Object.fromEntries(Object.entries(bins).map(([k, l]) => [k, weld(l)])), block = simplify(whole.body, 16000), inner = whole.cabin.i.length ? simplify(whole.cabin, 16000) : null, levels = {}, SOFT = [0.5, 0.5, 0.3, 0.2], MOVE = [0.004, 0.012, 0.03, 0.2];
const spent = { simplify: 0, sky: 0 }, timed = (what, f) => { const s = Date.now(), r = f(); spent[what] += Date.now() - s; return r; };
const wheelBlock = simplify(whole.wheel, 6000, 0.4), steerBlock = whole.steering.i.length ? simplify(whole.steering, 6000) : null;
for (const [part, m] of Object.entries(whole)) {
  let from = m; // (the coarse levels come out of the one before: much quicker, and nobody sees them from near by)
  levels[part] = COUNTS[part].map((n, k) => {
    if (!n || !m.i.length) return null; // (no such part)
    if (k === 2 && from.s) from = unwoven(from, (mat) => { const p = own[mat - OWN]?.picture; return !p ? [0, 0] : p === 'livery' || car.pictures.cells[p].file ? true : placeOn(sheets.at[p], 0.5, 0.5); });
    const s = timed('simplify', () => simplify(from, n, part === 'wheel' ? SOFT[k] * 0.8 : SOFT[k], part === 'wheel' || part === 'steering' ? MOVE[k] * 4 : MOVE[k]));
    if (k > 0) from = s;
    s.ao = timed('sky', () => (part === 'body' ? openness(s, [block]) : part === 'cabin' ? openness(s, [inner], undefined, 0.02) : part === 'wheel' ? openness(s, [wheelBlock], WHEEL_DIRS).map((x) => 0.12 + 0.88 * x) : part === 'steering' ? openness(s, [steerBlock], undefined, 0.05).map((x) => 0.4 + 0.6 * x) : s.mat.map(() => 1)));
    return s;
  });
  say(part.padEnd(9), String(m.i.length / 3).padStart(7), '->', levels[part].map((l) => (l ? `${l.i.length / 3} (${l.mat.length})` : '-')).join(', '));
}
say('seconds:', Object.entries(spent).map(([k, v]) => `${k} ${(v / 1000).toFixed(1)}`).join(', '), 'reading and sorting', ((read - t0) / 1000).toFixed(1));
const boxOf = (l) => { const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const t of l) for (const q of t.v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); } return { lo: lo.map((x) => +x.toFixed(3)), hi: hi.map((x) => +x.toFixed(3)) }; };
const lampsOf = (mats) => boxOf(bins.body.filter((t) => mats.includes(t.mat) && t.v.every((q) => q[0] > 0.12))); // the left one
const lamps = car.lamps ?? { head: lampsOf([MAT.head]), tail: lampsOf([MAT.tail, MAT.led]) };
say('lamps', JSON.stringify(lamps)); say('left out:', [...lost].map(([k, n]) => `${k} ${n}`).join(', ') || 'nothing');

// ---- the files.
const looks = own.map(({ picture, over, cut, weave, bump, set, ...l }) => (picture || weave ? { ...l, mark: markOf(car.pictures, { picture, over, cut, weave, bump }) } : l)), LICENCE = car.licence, head = `// Made by tools/models/bakeCar.mjs from the model named here: do not edit. More in assets-src/cars/SOURCE.md.\n// ${LICENCE}\n`;
const some = (part, k) => (levels[part][k] ? pack(levels[part][k], [2, 3, 5, 10][k], [127, 127, 63, 63][k]) : null), more = (k) => ({ body: some('body', k), glass: some('glass', k), wheel: some('wheel', k), cabin: some('cabin', k), steering: some('steering', k), shell: some('shell', k) });
const files = {
  [`${id}.ts`]: `${head}import type { CarPack } from './pack';\n\nexport const PACK: CarPack = ${JSON.stringify({ looks, ...(sheets ? { pictures: { livery: !!car.pictures.livery, sheets: sheets.sheets, bumps: Array.from({ length: sheets.sheets }, (_, s) => Object.entries(sheets.at).some(([k, c]) => c.sheet === s && car.pictures.cells[k].bumps)), weaves: Object.keys(car.pictures.weaves ?? {}).length } } : {}), rim: car.rim, ...(car.tyre ? { tyre: car.tyre } : {}), ...(car.spokes ? { spokes: car.spokes } : {}), steering: car.steering ?? car.wheelAt, lamps, low: more(2), far: more(3) })};\n`,
  [`${id}Mid.ts`]: `${head}import type { CarParts } from './pack';\n\nexport const PARTS: CarParts = ${JSON.stringify(more(1))};\n`,
  [`${id}Fine.ts`]: `${head}import type { CarParts } from './pack';\n\nexport const PARTS: CarParts = ${JSON.stringify(more(0))};\n`,
};
for (const [name, text] of Object.entries(files)) { writeFileSync(new URL(`../../src/render/models/${name}`, import.meta.url), text); say(name, Math.round(text.length / 1000), 'kB,', Math.round(gzipSync(text).length / 1000), 'kB on the way'); }
say(((Date.now() - t0) / 1000).toFixed(1), 's'); void readFileSync; void compact; void SHEET;
