// Looks for the way the eye of those in front takes past the wings of a race seat (lookRound.ts, WINGS): ahead out of the wings, across to the middle, back between the seats.
// Every way keeps 7 cm from everything and never jumps; of those, the ones that show most of the faces. Run like hides.ts with WHAT=lean2.
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { it } from 'vitest';
import { headUp, seatEye, seatHip, seatSize } from '../../../src/render/avatar';
import { INSIDES } from '../../../src/render/cars';
import { leanBack } from '../../../src/render/lookRound';
import { unpackMesh, type CarParts } from '../../../src/render/models/pack';
import { ORIGIN } from '../../../src/vehicle/shapes';
const car = 'amg' as const, wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a)), soft = (v: number, a: number, b: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
it('ways', async () => {
  const m = await import('../../../src/render/models/amgFine'), parts = m.PARTS as CarParts, p: number[] = [], out: string[] = [];
  for (const what of ['cabin', 'shell'] as const) { const r = unpackMesh(parts[what]!); for (let t = 0; t < r.t.length; t += 3) { const v = [0, 1, 2].map((k) => { const i = r.t[t + k]; return [r.p[i * 3], r.p[i * 3 + 1], r.p[i * 3 + 2]]; }); if (Math.max(...v.map((q) => q[1])) < 0.78 || Math.max(...v.map((q) => q[2])) < -1.3 || Math.min(...v.map((q) => q[2])) > 0) continue; p.push(...v.flat()); } }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)), mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster(), tri = new THREE.Triangle(), q = new THREE.Vector3();
  const room = (x: number, y: number, z: number): number => { let best = 0.2; const at = new THREE.Vector3(x, y, z); for (let i = 0; i < p.length; i += 9) { if (Math.min(p[i], p[i + 3], p[i + 6]) > x + best || Math.max(p[i], p[i + 3], p[i + 6]) < x - best || Math.min(p[i + 1], p[i + 4], p[i + 7]) > y + best || Math.max(p[i + 1], p[i + 4], p[i + 7]) < y - best || Math.min(p[i + 2], p[i + 5], p[i + 8]) > z + best || Math.max(p[i + 2], p[i + 5], p[i + 8]) < z - best) continue; tri.a.fromArray(p, i); tri.b.fromArray(p, i + 3); tri.c.fromArray(p, i + 6); best = Math.min(best, tri.closestPointToPoint(at, q).distanceTo(at)); } return best; };
  const home = seatEye(car, 0, new THREE.Vector3()), Y = home.y + ORIGIN + INSIDES[car].raise, X = home.x, Z = home.z + 0.04, cells = new Map<string, number>();
  const near = (x: number, z: number): number => { const k = `${Math.round(x * 200)} ${Math.round(z * 200)}`; let r = cells.get(k); if (r === undefined) cells.set(k, (r = room(Math.round(x * 200) / 200, Y, Math.round(z * 200) / 200))); return r; };
  const face = (seat: number): THREE.Vector3[] => { const hip = seatHip(car, seat), s = seatSize(car, seat), o: THREE.Vector3[] = []; for (const x of [-0.055, -0.02, 0.02, 0.055]) for (const y of [0.07, 0.11, 0.15, 0.19]) o.push(new THREE.Vector3(x, y + 0.48, 0.215).multiplyScalar(s).add(new THREE.Vector3(hip[0], hip[1] + ORIGIN + headUp(car, seat), hip[2] - leanBack(car, seat))).add(new THREE.Vector3(seat > 1 ? Math.sign(hip[0]) * Number(process.env.RX ?? 0) : 0, seat > 1 ? Number(process.env.RY ?? 0) : 0, seat > 1 ? Number(process.env.RZ ?? 0) : 0))); return o; };
  const faces = [0, 1, 2, 3].map(face), mids = faces.map((f) => f.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(16)); faces.splice(0, 4, ...[0, 1, 2, 3].map(face));
  const see = (x: number, z: number, f: THREE.Vector3[]): number => { const eye = new THREE.Vector3(x, Y, z); let n = 0; for (const a of f) { const d = a.clone().sub(eye), far = d.length(); ray.set(eye, d.divideScalar(far)); ray.near = 0.03; ray.far = far - 0.01; if (!ray.intersectObject(mesh, false).length) n++; } return n / 16; };
  out.push(`home ${X.toFixed(3)} ${Y.toFixed(3)} ${Z.toFixed(3)} room ${room(X, Y, Z).toFixed(3)}; faces ${mids.map((v) => v.toArray().map((c) => c.toFixed(3)))}`);
  const good: [number, string][] = [];
  for (const ahead of [0.11, 0.12, 0.13]) for (const f1 of [1.65, 1.75]) for (const o0 of [1.4, 1.45, 1.5]) for (const ow of [0.65, 0.7, 0.75]) for (const b0 of [1.7, 1.75, 1.8, 1.85, 1.9]) for (const bw of [0.65, 0.7, 0.75, 0.8]) for (const middle of [0.33, 0.35, 0.37]) for (const back of [0.2, 0.23, 0.26]) for (const later of [0, 0.15, 0.25]) {
    const at = (yaw: number, inner: boolean): [number, number] => { const u = yaw - (inner ? later : 0); return [X - middle * soft(u, o0, o0 + ow), Z + ahead * soft(yaw, 1.4, f1) - (ahead + back) * soft(u, b0, b0 + bw)]; };
    let ok = true, step = 0, tight = 9;
    for (const inner of later ? [false, true] : [false]) { let last = at(1.38, inner); for (let y = 1.4; ok && y < 3.2; y += 0.02) { const [x, z] = at(y, inner); step = Math.max(step, Math.hypot(x - last[0], z - last[1])); last = [x, z]; if (step > 0.0167) ok = false; if (ok) { tight = Math.min(tight, near(x, z), near(-x, z)); if (tight < 0.07) ok = false; } } }
    if (!ok) continue;
    const row: string[] = []; let worst = 9;
    for (const s of [1, -1]) { const own = s > 0 ? 0 : 1;
      for (const [to, inner, want] of [[own ^ 1, true, 0.7], [own + 2, false, 0.85], [(own ^ 1) + 2, true, 0.7]] as const) { let best = [9, 0, 0, 0]; for (let y = 0.6; y <= 3.14; y += 0.02) { const [x, z] = at(y, inner), way = inner ? -1 : 1, off = Math.abs(wrap(Math.atan2(s * (mids[to].x - s * x), mids[to].z - z) - way * y)); if (off < best[0]) best = [off, y, x, z]; } const share = see(s * best[2], best[3], faces[to]); worst = Math.min(worst, share - want); row.push(`${Math.round(share * 100)}@${best[1].toFixed(2)}`); } }
    good.push([worst, `${(worst * 100).toFixed(0)} | ahead ${ahead} F 1.4-${f1} O ${o0}-${(o0 + ow).toFixed(2)} B ${b0}-${(b0 + bw).toFixed(2)} middle ${middle} back ${back} later ${later} | step ${step.toFixed(4)} tight ${tight.toFixed(3)} | ${row.join(' ')}`]);
  }
  good.sort((a, b) => b[0] - a[0]); out.push(`${good.length} ways`, ...good.slice(0, 40).map((x) => x[1])); writeFileSync('temp/tools/out/lean2.txt', out.join('\n'));
});
