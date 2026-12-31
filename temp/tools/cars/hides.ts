// What hides the friends' faces from each other in one car (tests/render/lookRound.test.ts says only that something does): for every pair of places the
// share of the face that is seen, and what is before the rest: which material (its number from OWN_LOOKS on) and the box of the places it is met at.
import { appendFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { it } from 'vitest';
import { NECK_J, type V3 } from '../../../src/game/body';
import { cabinOf } from '../../../src/render/cabinKit';
import { loadCar, showCar } from '../../../src/render/playerModels';
import { buildAvatarGeometries, seated, seatEye, seatHip, seatSize } from '../../../src/render/avatar';
import { INSIDES } from '../../../src/render/cars';
import { leanBack, newPosture, posture, turnLimit } from '../../../src/render/lookRound';
import { unpackMesh, type CarParts } from '../../../src/render/models/pack';
import { ORIGIN } from '../../../src/vehicle/shapes';
import type { CarId } from '../../../src/vehicle/cars';

const car = (process.env.CAR ?? 'amg') as CarId, NAMES = ['driver', 'front', 'rear left', 'rear right'], SEATS = [0, 1, 2, 3], UP = new THREE.Vector3(0, 1, 0), wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const eyeAt = (seat: number, yaw: number): THREE.Vector3 => { const p = posture(car, seat, yaw, newPosture()), o = seatEye(car, seat, new THREE.Vector3()); o.x += p.x; o.y += INSIDES[car].raise; o.z += 0.04 + p.z; return o; };
const faceOf = (seat: number, yaw: number): THREE.Vector3[] => { const p = posture(car, seat, yaw, newPosture()), hip = seatHip(car, seat), size = seatSize(car, seat), out: THREE.Vector3[] = []; for (const x of [-0.055, -0.02, 0.02, 0.055]) for (const y of [0.07, 0.11, 0.15, 0.19]) out.push(new THREE.Vector3(x, y, 0.115).applyAxisAngle(UP, p.head).add(new THREE.Vector3(...(NECK_J as V3))).multiplyScalar(size).add(new THREE.Vector3(hip[0] + p.neckX, hip[1], hip[2] + p.neckZ - leanBack(car, seat)))); return out; };
const middle = (l: THREE.Vector3[]): THREE.Vector3 => l.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(l.length);
const turnTo = (seat: number, way: number, at: THREE.Vector3): { yaw: number; off: number } => { let best = { yaw: 0, off: 9 }; for (let y = 0; y <= turnLimit(car, seat, way); y += 0.02) { const eye = eyeAt(seat, way * y), off = Math.abs(wrap(Math.atan2(at.x - eye.x, at.z - eye.z) - way * y)); if (off < best.off) best = { yaw: way * y, off }; } return best; };
it('what hides the faces', async () => {
  writeFileSync('temp/tools/out/hides.txt', '');
  const g = buildAvatarGeometries(), one = new THREE.MeshBasicMaterial(), both = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  for (const [level, file] of [[0, 'Fine'], [2, '']] as const) {
    const m = await import(`../../../src/render/models/${car}${file}.ts`), parts = (level ? m.PACK.low : m.PARTS) as CarParts, things: THREE.Mesh[] = [];
    for (const what of ['cabin', 'shell'] as const) { const r = unpackMesh(parts[what]!), by = new Map<number, number[]>(); for (let t = 0; t < r.t.length; t += 3) { const k = r.m[r.t[t]]; if (!by.has(k)) by.set(k, []); by.get(k)!.push(r.t[t], r.t[t + 1], r.t[t + 2]); }
      for (const [k, t] of by) { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(r.p, 3)); b.setIndex(t); const q = new THREE.Mesh(b, what === 'cabin' ? one : both); q.position.y = -ORIGIN; q.updateMatrixWorld(); q.name = `${what} ${k}`; things.push(q); } }
    for (const from of SEATS) for (const to of SEATS) if (to !== from) for (const way of [1, -1]) {
      const behind = from < 2 && to === from + 2, ahead = from > 1 && to < 2, eye0 = eyeAt(from, 0), theirs = [1, -1].map((w) => turnTo(to, w, eye0)).sort((a, b) => a.off - b.off)[0].yaw, face = faceOf(to, ahead ? theirs : 0), t = turnTo(from, way, middle(face.map((p) => p.clone()))); if (t.off > 0.45 && !behind) continue;
      const eye = eyeAt(from, t.yaw), all = [...things]; for (const s of SEATS) if (s !== from && s !== to) { const p = posture(car, s, 0, newPosture()), body = new THREE.Mesh(g.full, both), hip = seatHip(car, s), size = seatSize(car, s), head = new THREE.Mesh(g.head, both); body.matrixWorld.copy(seated(car, s, p, new THREE.Matrix4())); head.matrixWorld.makeRotationY(p.head).setPosition(...(NECK_J as V3)).premultiply(new THREE.Matrix4().makeScale(size, size, size).setPosition(hip[0] + p.neckX, hip[1], hip[2] + p.neckZ - leanBack(car, s))); body.name = head.name = NAMES[s]; all.push(body, head); }
      const ray = new THREE.Raycaster(), by = new Map<string, { n: number; box: THREE.Box3 }>(); let seen = 0;
      for (const p of face) { const d = p.clone().sub(eye), far = d.length(); ray.set(eye, d.divideScalar(far)); ray.near = 0.03; ray.far = far - 0.01; const h = ray.intersectObjects(all, false); if (!h.length) { seen++; continue; } for (const n of new Set(h.map((q) => q.object.name))) { if (!by.has(n)) by.set(n, { n: 0, box: new THREE.Box3() }); const b = by.get(n)!; b.n++; for (const q of h) if (q.object.name === n) b.box.expandByPoint(q.point); } }
      appendFileSync('temp/tools/out/hides.txt', `${level} ${NAMES[from]} -> ${NAMES[to]} ${way > 0 ? 'left' : 'right'} turned ${Math.round(t.yaw * 57.3)} off ${Math.round(t.off * 57.3)}: ${Math.round((seen / 16) * 100)} %  eye ${eye.toArray().map((v, i) => (v + (i === 1 ? ORIGIN : 0)).toFixed(2))} ` + [...by].map(([n, b]) => `| ${n}: ${b.n} at ${b.box.min.toArray().map((v, i) => (v + (i === 1 ? ORIGIN : 0)).toFixed(2))}..${b.box.max.toArray().map((v, i) => (v + (i === 1 ? ORIGIN : 0)).toFixed(2))}`).join(' ') + '\n');
    }
  }
  // How near the eye comes to something on its way round (never under 7 cm, or what it is looking ahead).
  await loadCar(car, 2); showCar(car); await loadCar(car, 0); const q = new THREE.Vector3(), tri = new THREE.Triangle();
  for (const seat of SEATS) for (const way of [1, -1]) { let best = 9, said = ''; for (let y = 0; y <= turnLimit(car, seat, way); y += 0.05) { const eye = eyeAt(seat, way * y); for (const [name, g0] of [['cabin', cabinOf(car, 0).fixed], ['shell', cabinOf(car, 0).frame]] as const) { const a = g0.getAttribute('position').array, ix = g0.index!.array; for (let i = 0; i < ix.length; i += 3) { tri.a.fromArray(a, ix[i] * 3); tri.b.fromArray(a, ix[i + 1] * 3); tri.c.fromArray(a, ix[i + 2] * 3); if (Math.min(tri.a.distanceToSquared(eye), tri.b.distanceToSquared(eye), tri.c.distanceToSquared(eye)) > 0.09) continue; const d = tri.closestPointToPoint(eye, q).distanceTo(eye); if (d < best) { best = d; said = `${name} at ${q.toArray().map((v, k) => (v + (k === 1 ? ORIGIN : 0)).toFixed(3))}, turned ${(way * y).toFixed(2)}, eye ${eye.toArray().map((v, k) => (v + (k === 1 ? ORIGIN : 0)).toFixed(3))}`; } } } } appendFileSync('temp/tools/out/hides.txt', `nearest: ${NAMES[seat]} ${way > 0 ? 'left' : 'right'} ${(best * 1000).toFixed(0)} mm, ${said}\n`); }
});
