// Turns the car models in assets-src/cars into src/render/models/carData.ts: node tools/models/bakeCars.mjs
// Per car: welded points (whole millimetres of the source, which is in centimetres), triangles, and what each triangle
// is made of; once in full, once simplified for the distance. Wheels are left out: every car gets the same wheel, taken
// from the sedan. The game fits a car to its own size when it loads (src/render/carBuild.ts).
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';

globalThis.window ??= globalThis; // the loader asks for it, and uses nothing of it here

const CARS = { hatch: 'Hatchback', sedan: 'Sedan', sports: 'Sports', suv: 'SUV', van: 'Van', truck: 'Truck', bus: 'Bus', pickup: 'Pickup', muscle: 'Muscle', taxi: 'Taxi' };
/** Triangles of the far version. */
const FAR = { default: 190, truck: 150, bus: 150 };
/** The numbers carBuild.ts knows. */
const PART = { paint: 0, trim: 1, plate: 2, glass: 3, head: 4, tail: 5, rim: 6, tyre: 7, load: 8 };

function partOf(car, material) {
  if (material === 'windows') return PART.glass;
  if (material === 'headlights') return PART.head;
  if (material === 'rear lights') return PART.tail;
  if (material === 'wheels') return PART.rim;
  if (material === 'tires') return PART.tyre;
  if (material === 'body black') return PART.trim;
  if (material === 'body white') return PART.plate;
  if (car === 'truck' && material === 'body dark yellow') return PART.load;
  if (material.startsWith('body')) return PART.paint;
  throw new Error(`${car}: unknown material ${material}`);
}

/** Triangles of a file: [ax..cz, part], bodies or one wheel. */
function read(car, wheel) {
  const b = readFileSync(new URL(`../../assets-src/cars/${CARS[car]}.fbx`, import.meta.url));
  const root = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '');
  root.updateMatrixWorld(true);
  const points = [], ids = new Map(), tris = [];
  root.traverse((o) => {
    if (!o.isMesh || /wheel/i.test(o.name) !== wheel || (wheel && !/front_left/i.test(o.name))) return;
    const p = o.geometry.attributes.position, mats = [o.material].flat(), v = new THREE.Vector3();
    const groups = o.geometry.groups.length ? o.geometry.groups : [{ start: 0, count: p.count, materialIndex: 0 }];
    for (const g of groups) for (let i = g.start; i < g.start + g.count; i += 3) {
      const t = [0, 1, 2].map((k) => {
        v.fromBufferAttribute(p, i + k).applyMatrix4(o.matrixWorld);
        const q = [v.x, v.y, v.z].map((x) => Math.round(x * 10)), key = q.join();
        if (!ids.has(key)) { ids.set(key, points.length); points.push(q); }
        return ids.get(key);
      });
      if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) tris.push([...t, partOf(car, mats[g.materialIndex].name)]);
    }
  });
  if (wheel) { // around its own middle
    const box = new THREE.Box3().setFromPoints(points.map((q) => new THREE.Vector3(...q))), c = box.getCenter(new THREE.Vector3());
    for (const q of points) { q[0] = Math.round(q[0] - c.x); q[1] = Math.round(q[1] - c.y); q[2] = Math.round(q[2] - c.z); }
  }
  return { points, tris };
}

/** Pieces that hang together, largest first. */
function pieces({ points, tris }) {
  const parent = points.map((_, i) => i), find = (a) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
  for (const [a, b, c] of tris) { parent[find(a)] = find(b); parent[find(b)] = find(c); }
  const by = new Map();
  for (const t of tris) { const r = find(t[0]); if (!by.has(r)) by.set(r, []); by.get(r).push(t); }
  return [...by.values()].map((list) => ({ tris: list, box: new THREE.Box3().setFromPoints(list.flatMap((t) => t.slice(0, 3).map((i) => new THREE.Vector3(...points[i])))) }))
    .sort((a, b) => b.tris.length - a.tris.length);
}

/**
 * Fewer triangles for the distance: collapse the edge that changes the shape least, over and over (quadric error,
 * Garland and Heckbert 1997). Edges between two materials and open edges are held in place by extra planes, so windows
 * and lamps keep their outline.
 */
function simplify({ points, tris }, target) {
  const P = points.map((q) => new THREE.Vector3(...q)), F = tris.map((t) => [...t]), dead = new Set();
  const Q = P.map(() => new Float64Array(10)), at = P.map(() => new Set());
  const plane = (n, d, w, q) => { const v = [n.x, n.y, n.z, d]; let k = 0; for (let i = 0; i < 4; i++) for (let j = i; j < 4; j++) q[k++] += w * v[i] * v[j]; };
  const normal = (a, b, c) => new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
  const edges = new Map();
  F.forEach((f, fi) => {
    const n = normal(P[f[0]], P[f[1]], P[f[2]]), area = n.length() / 2; if (area < 1e-6) return; n.normalize();
    for (let k = 0; k < 3; k++) { plane(n, -n.dot(P[f[k]]), area, Q[f[k]]); at[f[k]].add(fi); const a = f[k], b = f[(k + 1) % 3], key = a < b ? `${a},${b}` : `${b},${a}`; if (!edges.has(key)) edges.set(key, []); edges.get(key).push([f[3], n]); }
  });
  for (const [key, list] of edges) {
    if (list.length === 2 && list[0][0] === list[1][0]) continue;
    const [a, b] = key.split(',').map(Number), e = new THREE.Vector3().subVectors(P[b], P[a]), w = e.lengthSq() * 3;
    for (const [, n] of list) { const s = new THREE.Vector3().crossVectors(e, n).normalize(); plane(s, -s.dot(P[a]), w, Q[a]); plane(s, -s.dot(P[a]), w, Q[b]); }
  }
  const error = (q, v) => { const u = [v.x, v.y, v.z, 1]; let k = 0, e = 0; for (let i = 0; i < 4; i++) for (let j = i; j < 4; j++) e += (i === j ? 1 : 2) * q[k++] * u[i] * u[j]; return e; };
  let left = F.length;
  while (left > target) {
    let best = null;
    for (const key of edges.keys()) {
      const [a, b] = key.split(',').map(Number); if (dead.has(a) || dead.has(b)) { edges.delete(key); continue; }
      const q = Q[a].map((x, i) => x + Q[b][i]);
      for (const to of [P[a], P[b], new THREE.Vector3().addVectors(P[a], P[b]).multiplyScalar(0.5)]) { const e = error(q, to) + P[a].distanceToSquared(P[b]) * 1e-3; if (!best || e < best.e) best = flips(a, b, to) ? best : { e, a, b, to, q }; }
    }
    if (!best) break;
    const { a, b, to, q } = best;
    P[a] = to.clone(); Q[a] = q; dead.add(b);
    for (const fi of at[b]) { const f = F[fi]; if (!f) continue; for (let k = 0; k < 3; k++) if (f[k] === b) f[k] = a; if (f[0] === f[1] || f[1] === f[2] || f[0] === f[2]) { F[fi] = null; left--; } else at[a].add(fi); }
    for (const key of [...edges.keys()]) { const [x, y] = key.split(',').map(Number); if (x !== b && y !== b) continue; edges.delete(key); const o = x === b ? y : x; if (o !== a) edges.set(a < o ? `${a},${o}` : `${o},${a}`, []); }
  }
  function flips(a, b, to) {
    for (const v of [a, b]) for (const fi of at[v]) {
      const f = F[fi]; if (!f || (f.includes(a) && f.includes(b))) continue;
      const before = normal(P[f[0]], P[f[1]], P[f[2]]), c = f.slice(0, 3).map((i) => (i === a || i === b ? to : P[i])), after = normal(...c);
      if (before.lengthSq() > 1 && before.normalize().dot(after.normalize()) < 0.3) return true;
    }
    return false;
  }
  return { points: P.map((v) => v.toArray().map(Math.round)), tris: F.filter(Boolean) };
}

/** A closed box of one material, added to a model (source units: tenths of a centimetre). */
function addBox({ points, tris }, [x0, y0, z0], [x1, y1, z1], part) {
  const o = points.length;
  for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) points.push([x, y, z]);
  for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) tris.push([o + a, o + b, o + c, part], [o + a, o + c, o + d, part]);
}

/**
 * The pack has a tractor with a 13 m trailer; our truck is 8.5 m long. So: its cab, and behind it a chassis and a cargo
 * box of our own, with lamps, a bumper and a plate.
 */
const CAB_BACK = 3950, TRUCK_REAR = -3300;
function boxTruck(full) {
  const tractor = pieces(full).filter((c) => c.box.max.z > 5000).flatMap((c) => c.tris);
  const cab = { points: full.points, tris: tractor.filter((t) => t.slice(0, 3).every((i) => full.points[i][2] >= CAB_BACK)) };
  addBox(cab, [-1200, 550, TRUCK_REAR + 60], [1200, 1050, CAB_BACK + 900], PART.trim);
  addBox(cab, [-1500, 1080, TRUCK_REAR], [1500, 4030, CAB_BACK - 60], PART.load);
  addBox(cab, [-1500, 1000, TRUCK_REAR - 20], [1500, 1130, CAB_BACK - 60], PART.trim);
  addBox(cab, [-1350, 450, TRUCK_REAR], [1350, 600, TRUCK_REAR + 80], PART.trim);
  for (const s of [-1, 1]) addBox(cab, [Math.min(s * 900, s * 1300), 680, TRUCK_REAR - 30], [Math.max(s * 900, s * 1300), 880, TRUCK_REAR + 40], PART.tail);
  addBox(cab, [-300, 690, TRUCK_REAR - 30], [300, 850, TRUCK_REAR + 20], PART.plate);
  return cab;
}

/**
 * What the fit needs to know about a car, in source units: half its width without the mirrors, rear and front end, roof,
 * the lower edge of the windscreen, and for the wheels the axles, the distance from the middle and the radius.
 */
function measure(car, full, main) {
  const box = new THREE.Box3(), v = new THREE.Vector3(); let belt = Infinity;
  for (const t of main) for (let k = 0; k < 3; k++) box.expandByPoint(v.set(...full.points[t[k]]));
  for (const t of main) {
    if (t[3] !== PART.glass) continue;
    const [a, b, c] = t.slice(0, 3).map((i) => new THREE.Vector3(...full.points[i])), n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if (n.z > 0.3) belt = Math.min(belt, a.y, b.y, c.y);
  }
  const b = readFileSync(new URL(`../../assets-src/cars/${CARS[car]}.fbx`, import.meta.url)), wheels = [];
  const root = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), ''); root.updateMatrixWorld(true);
  root.traverse((o) => { if (o.isMesh && /wheel/i.test(o.name)) { const w = new THREE.Box3().setFromObject(o); wheels.push({ c: w.getCenter(new THREE.Vector3()), r: (w.max.y - w.min.y) / 2 }); } });
  const z = wheels.map((w) => w.c.z * 10);
  return {
    half: Math.round(box.max.x), rear: Math.round(box.min.z), front: Math.round(box.max.z), roof: ROOF[car] ?? Math.round(box.max.y), belt: Math.round(belt),
    axleFront: Math.round(Math.max(...z)), axleRear: car === 'truck' ? TRUCK_REAR + 1900 : Math.round(Math.min(...z)), wheelX: Math.round(Math.max(...wheels.map((w) => w.c.x)) * 10), wheelR: Math.round(wheels[0].r * 10),
  };
}
/** Roofs without the sign and the rails on top. */
const ROOF = { taxi: 2000, suv: 2180 };

/** Only the points in use, as text. */
function pack({ points, tris }) {
  const map = new Map(), used = [];
  const t = tris.map((f) => f.slice(0, 3).map((i) => { if (!map.has(i)) { map.set(i, used.length); used.push(points[i]); } return map.get(i); }));
  const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
  return { p: b64(new Int16Array(used.flat())), t: b64(new Uint16Array(t.flat())), m: b64(new Uint8Array(tris.map((f) => f[3]))) };
}

const out = {}, seen = [];
for (const car of Object.keys(CARS)) {
  const full = car === 'truck' ? boxTruck(read(car, false)) : read(car, false), all = pieces(full), main = all.filter((c) => { const s = c.box.getSize(new THREE.Vector3()); return Math.max(s.x, s.y, s.z) > 900 && c.box.min.x < 0 && c.box.max.x > 0; }); // no mirrors, handles, exhausts
  const body = main.flatMap((c) => c.tris), size = measure(car, full, body), far = simplify({ points: full.points, tris: body }, FAR[car] ?? FAR.default);
  out[car] = { size, near: pack(full), far: pack(far) };
  seen.push(`${car}: ${full.tris.length} triangles, far ${far.tris.length} ${JSON.stringify(size)}`);
}
const wheel = read('sedan', true); out.wheel = { near: pack(wheel), far: pack(simplify(wheel, 44)) }; seen.push(`wheel: ${wheel.tris.length}`);
const text = `// Made by tools/models/bakeCars.mjs from assets-src/cars (CC0, see SOURCE.md there). Do not edit.
/** Points (Int16 x y z, tenths of a centimetre), triangles (Uint16) and the part each triangle belongs to (Uint8), as base64. */
export interface PackedMesh { p: string; t: string; m: string }
/** Measures in the same unit (see measure() in the tool). */
export interface CarSize { half: number; rear: number; front: number; roof: number; belt: number; axleFront: number; axleRear: number; wheelX: number; wheelR: number }
export type CarModelName = ${Object.keys(CARS).map((c) => `'${c}'`).join(' | ')};
export const CAR_DATA: Record<CarModelName, { size: CarSize; near: PackedMesh; far: PackedMesh }> & { wheel: { near: PackedMesh; far: PackedMesh } } = ${JSON.stringify(out, null, 1).replace(/"(\w+)":/g, '$1:').replace(/"/g, "'")};
`;
writeFileSync(new URL('../../src/render/models/carData.ts', import.meta.url), text);
console.log(seen.join('\n'), `\n${Math.round(text.length / 1024)} KB`);
