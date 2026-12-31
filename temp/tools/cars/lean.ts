// Where the eye has to be to see a friend's face past the seats of a race car: maps of the share seen, for every place of the eye (across, along), and '.' where
// it would be nearer than 7 cm to something. Run like hides.ts (WHAT=lean). RISE: how much the faces in front are higher (their legs are up). WINGS: how much of the passenger's wings stays.
import { writeFileSync, appendFileSync } from 'node:fs';
import * as THREE from 'three';
import { it } from 'vitest';
import { seatEye, seatHip, seatSize } from '../../../src/render/avatar';
import { INSIDES } from '../../../src/render/cars';
import { leanBack } from '../../../src/render/lookRound';
import { unpackMesh, type CarParts } from '../../../src/render/models/pack';
import { ORIGIN } from '../../../src/vehicle/shapes';

const car = 'amg' as const, RISE = Number(process.env.RISE ?? 0.027), WINGS = Number(process.env.WINGS ?? 1), FILE = 'temp/tools/out/lean.txt';
it('maps', async () => {
  writeFileSync(FILE, '');
  const m = await import('../../../src/render/models/amgFine'), parts = m.PARTS as CarParts, p: number[] = [];
  for (const what of ['cabin', 'shell'] as const) { const r = unpackMesh(parts[what]!); for (let t = 0; t < r.t.length; t += 3) { const v = [0, 1, 2].map((k) => { const i = r.t[t + k]; let [x, y, z] = [r.p[i * 3], r.p[i * 3 + 1], r.p[i * 3 + 2]]; if (WINGS < 1 && (r.m[i] === 54 || r.m[i] === 55) && x < 0 && x > -0.725 && y > 0.8 && z > -0.86 && z < 0) z = -0.86 + (z + 0.86) * WINGS; return [x, y, z]; }); if (Math.max(...v.map((q) => q[1])) < 0.78 || Math.max(...v.map((q) => q[2])) < -1.3 || Math.min(...v.map((q) => q[2])) > 0) continue; p.push(...v.flat()); } }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)), mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster();
  appendFileSync(FILE, `${p.length / 9} triangles\n`);
  const tri = new THREE.Triangle(), q = new THREE.Vector3(), room = (at: THREE.Vector3): number => { let best = 0.2; for (let i = 0; i < p.length; i += 9) { if (Math.min(p[i], p[i + 3], p[i + 6]) > at.x + best || Math.max(p[i], p[i + 3], p[i + 6]) < at.x - best || Math.min(p[i + 1], p[i + 4], p[i + 7]) > at.y + best || Math.max(p[i + 1], p[i + 4], p[i + 7]) < at.y - best || Math.min(p[i + 2], p[i + 5], p[i + 8]) > at.z + best || Math.max(p[i + 2], p[i + 5], p[i + 8]) < at.z - best) continue; tri.a.fromArray(p, i); tri.b.fromArray(p, i + 3); tri.c.fromArray(p, i + 6); best = Math.min(best, tri.closestPointToPoint(at, q).distanceTo(at)); } return best; };
  // Faces: of a neck at a place, turned so.
  const face = (seat: number, nx: number, nz: number, yaw: number): THREE.Vector3[] => { const hip = seatHip(car, seat), s = seatSize(car, seat), out: THREE.Vector3[] = []; for (const x of [-0.055, -0.02, 0.02, 0.055]) for (const y of [0.07, 0.11, 0.15, 0.19]) out.push(new THREE.Vector3(x, y, 0.115).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(new THREE.Vector3(0, 0.48, 0.1)).multiplyScalar(s).add(new THREE.Vector3(hip[0] + nx, hip[1] + ORIGIN + (seat < 2 ? RISE : 0), hip[2] + nz - leanBack(car, seat)))); return out; };
  const see = (eye: THREE.Vector3, f: THREE.Vector3[]): number => { let n = 0; for (const a of f) { const d = a.clone().sub(eye), far = d.length(); ray.set(eye, d.divideScalar(far)); ray.near = 0.03; ray.far = far - 0.01; if (!ray.intersectObject(mesh, false).length) n++; } return n / f.length; };
  const Y = seatEye(car, 0, new THREE.Vector3()).y + ORIGIN + INSIDES[car].raise;
  const map = (name: string, side: number, f: THREE.Vector3[], y = Y): void => { const xs = Array.from({ length: 13 }, (_, i) => side * (-0.02 + i * 0.02)), zs = Array.from({ length: 14 }, (_, i) => -0.68 - i * 0.02); appendFileSync(FILE, `\n${name} (eye ${y.toFixed(3)})\n        ${xs.map((x) => x.toFixed(2).padStart(6)).join('')}\n${zs.map((z) => `${z.toFixed(2).padStart(7)} ${xs.map((x) => { const e = new THREE.Vector3(x, y, z), r = room(e); return `${r < 0.07 ? '.' : ' '}${Math.round(see(e, f) * 100)}`.padStart(6); }).join('')}`).join('\n')}\n`); };
  map('driver to front (looks ahead)', 1, face(1, 0, 0, 0)); map('front to driver (looks ahead)', -1, face(0, 0, 0, 0));
  map('driver to rear left', 1, face(2, 0, 0, 0)); map('driver to rear right', 1, face(3, 0, 0, 0)); map('front to rear left', -1, face(2, 0, 0, 0)); map('front to rear right', -1, face(3, 0, 0, 0));
});
