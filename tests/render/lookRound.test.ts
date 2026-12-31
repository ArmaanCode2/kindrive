// Looking round in the car (src/render/lookRound.ts): from every seat of every car every other one's face can be seen, nothing is in the
// way of the head that leans over, and whoever looks ahead sees what they always saw.
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { NECK_J, type V3 } from '../../src/game/body';
import { AvatarInstances, buildAvatarGeometries, headUp, seated, seatEye, seatHip, seatSize } from '../../src/render/avatar';
import { cabinOf } from '../../src/render/cabinKit';
import { windowsOf } from '../../src/render/cabins';
import { CameraRig } from '../../src/render/cameras';
import { INSIDES } from '../../src/render/cars';
import { leanBack, newPosture, pitchLimit, posture, tubOf, turnLimit } from '../../src/render/lookRound';
import { loadCar } from '../../src/render/playerModels';
import { CAR_IDS, type CarId } from '../../src/vehicle/cars';
import { allCars } from '../allCars';

await allCars();
beforeAll(async () => { await Promise.all(CAR_IDS.map((id) => loadCar(id, 0))); }, 60000);

const DT = 1 / 60, SEATS = [0, 1, 2, 3], NAMES = ['driver', 'front', 'rear left', 'rear right'], UP = new THREE.Vector3(0, 1, 0);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** The eye of somebody who looks that way, car-local, as cameras.ts places it. */
function eyeAt(car: CarId, seat: number, yaw: number, out = new THREE.Vector3()): THREE.Vector3 {
  const p = posture(car, seat, yaw, newPosture());
  seatEye(car, seat, out); out.x += p.x; out.y += INSIDES[car].raise; out.z += 0.04 + p.z;
  return out;
}
/** Points all over the face of the one drawn in a seat, their head turned so. */
function faceOf(car: CarId, seat: number, yaw: number): THREE.Vector3[] {
  const p = posture(car, seat, yaw, newPosture()), hip = seatHip(car, seat), size = seatSize(car, seat), out: THREE.Vector3[] = [];
  for (const x of [-0.055, -0.02, 0.02, 0.055]) for (const y of [0.07, 0.11, 0.15, 0.19]) out.push(new THREE.Vector3(x, y, 0.115).applyAxisAngle(UP, p.head).add(new THREE.Vector3(...NECK_J)).multiplyScalar(size).add(new THREE.Vector3(hip[0] + p.neckX, hip[1] + headUp(car, seat), hip[2] + p.neckZ - leanBack(car, seat))));
  return out;
}
const middle = (all: THREE.Vector3[]): THREE.Vector3 => all.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(all.length);
/** Turned over that shoulder (1 left, -1 right) toward a place as near as one can: how far, and how far off the middle of the picture it is then. */
function turnTo(car: CarId, seat: number, way: number, place: THREE.Vector3): { yaw: number; off: number } {
  let best = { yaw: 0, off: 9 }; const eye = new THREE.Vector3();
  for (let y = 0; y <= turnLimit(car, seat, way); y += 0.02) { eyeAt(car, seat, way * y, eye); const off = Math.abs(wrap(Math.atan2(place.x - eye.x, place.z - eye.z) - way * y)); if (off < best.off) best = { yaw: way * y, off }; }
  return best;
}
const inside = new THREE.MeshBasicMaterial(), both = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), g = buildAvatarGeometries();
/** What can be in the way in a car: the inside as it is drawn, and the people (their heads turned so) in all seats but two. */
function things(car: CarId, level: number, but: readonly number[], yaw: readonly number[] = [0, 0, 0, 0]): THREE.Mesh[] {
  const c = cabinOf(car, level), out: THREE.Mesh[] = [new THREE.Mesh(c.fixed, inside), new THREE.Mesh(c.frame, both)].filter((m) => m.geometry.getAttribute('position').count > 0);
  for (const s of SEATS) if (!but.includes(s)) out.push(...person(car, s, yaw[s]));
  return out;
}
function person(car: CarId, seat: number, yaw: number): THREE.Mesh[] {
  const p = posture(car, seat, yaw, newPosture()), body = new THREE.Mesh(g.full, both), head = new THREE.Mesh(g.head, both), hip = seatHip(car, seat), size = seatSize(car, seat);
  body.matrixWorld.copy(seated(car, seat, p, new THREE.Matrix4()));
  head.matrixWorld.makeRotationY(p.head).setPosition(...NECK_J).premultiply(new THREE.Matrix4().makeScale(size, size, size).setPosition(hip[0] + p.neckX, hip[1] + headUp(car, seat), hip[2] + p.neckZ - leanBack(car, seat)));
  return [body, head];
}
const ray = new THREE.Raycaster();
/** The share of these points that is seen from there, 0..1. */
function seen(from: THREE.Vector3, points: THREE.Vector3[], all: THREE.Mesh[]): number {
  let n = 0;
  for (const p of points) { const way = p.clone().sub(from), far = way.length(); ray.set(from, way.divideScalar(far)); ray.near = 0.03; ray.far = far - 0.01; if (ray.intersectObjects(all, false).length === 0) n++; }
  return n / points.length;
}
/** How near the nearest surface is, m (at most `most`). */
function room(at: THREE.Vector3, m: THREE.Mesh, most: number): number {
  const p = m.geometry.getAttribute('position'), index = m.geometry.index, n = index ? index.count : p.count, a = p.array, t = new THREE.Triangle(), q = new THREE.Vector3(), l = at.clone().applyMatrix4(m.matrixWorld.clone().invert()); let best = most;
  const i3 = (i: number): number => (index ? index.getX(i) : i) * 3;
  for (let i = 0; i < n; i += 3) {
    const u = i3(i), v = i3(i + 1), w = i3(i + 2);
    if (Math.min(a[u], a[v], a[w]) > l.x + best || Math.max(a[u], a[v], a[w]) < l.x - best || Math.min(a[u + 1], a[v + 1], a[w + 1]) > l.y + best || Math.max(a[u + 1], a[v + 1], a[w + 1]) < l.y - best || Math.min(a[u + 2], a[v + 2], a[w + 2]) > l.z + best || Math.max(a[u + 2], a[v + 2], a[w + 2]) < l.z - best) continue;
    t.a.fromArray(a, u); t.b.fromArray(a, v); t.c.fromArray(a, w); best = Math.min(best, t.closestPointToPoint(l, q).distanceTo(l));
  }
  return best;
}

describe.each(CAR_IDS)('looking round in the %s', (car) => {
  it('one sees the face of everybody else: right behind, across, beside and ahead, over either shoulder', () => {
    const table: string[] = [], bad: string[] = [];
    for (const level of [0, 2]) for (const from of SEATS) for (const to of SEATS) if (to !== from) for (const way of [1, -1]) {
      const behind = from < 2 && to === from + 2, ahead = from > 1 && to < 2;
      // Whoever sits in front turns round to the one in the back who looks at them.
      const eye = eyeAt(car, from, 0), theirs = [1, -1].map((w) => turnTo(car, to, w, eye)).sort((a, b) => a.off - b.off)[0].yaw;
      const face = faceOf(car, to, ahead ? theirs : 0), at = middle(face), t = turnTo(car, from, way, at);
      if (t.off > 0.45 && !behind) continue; // (over the other shoulder)
      const share = seen(eyeAt(car, from, t.yaw), face, things(car, level, [from, to])), row = `level ${level}: ${NAMES[from]} to ${NAMES[to]}, ${way > 0 ? 'left' : 'right'}, turned ${Math.round(t.yaw * 57.3)}, off ${Math.round(t.off * 57.3)}: ${Math.round(share * 100)} %`;
      table.push(row);
      if (t.off > 0.3 || share < (behind ? 0.85 : ahead ? 0.5 : 0.7)) bad.push(row);
    }
    // And from the back the head of the one right ahead who watches the road.
    for (const from of [2, 3]) {
      const to = from - 2, way = Math.sign(seatHip(car, from)[0]), head = faceOf(car, to, 0).map((p) => p.add(new THREE.Vector3(0, 0, -0.1 * seatSize(car, to)))), t = turnTo(car, from, way, middle(head)), share = seen(eyeAt(car, from, t.yaw), head, things(car, 0, [from, to])), row = `${NAMES[from]} to the head of ${NAMES[to]}, turned ${Math.round(t.yaw * 57.3)}: ${Math.round(share * 100)} %`;
      table.push(row); if (t.off > 0.1 || share < 0.4) bad.push(row);
    }
    if (process.env.SEATS_TABLE) console.log(`${car}\n${table.join('\n')}`);
    expect(bad).toEqual([]);
  });
  it('the head that leans over goes through nothing: seats, roof, doors, the neighbour (who may do the same)', () => {
    let tight = 9, mate = 9;
    for (const seat of SEATS) {
      const [fixed, frame] = [cabinOf(car, 0).fixed, cabinOf(car, 0).frame].map((x) => new THREE.Mesh(x, both)), home = eyeAt(car, seat, 0);
      for (const way of [1, -1]) for (let y = 0; y <= turnLimit(car, seat, way) + 0.04; y += 0.05) {
        const yaw = way * Math.min(y, turnLimit(car, seat, way)), eye = eyeAt(car, seat, yaw), r = Math.min(room(eye, fixed, 0.2), room(eye, frame, 0.2));
        // (Never nearer than 7 cm, unless they sit that near looking ahead.)
        tight = Math.min(tight, r / Math.min(0.07, room(home, fixed, 0.2), room(home, frame, 0.2)));
        expect(Math.abs(eye.x), 'never nearer to the window').toBeLessThanOrEqual(Math.abs(home.x) + 1e-9);
        for (const theirs of [0, Math.PI, -Math.PI, yaw, -yaw]) for (const m of person(car, seat ^ 1, theirs)) mate = Math.min(mate, room(eye, m, 0.2));
      }
    }
    if (process.env.SEATS_TABLE) console.log(`${car}: nearest surface ${tight} of what it may be, neighbour ${mate}`);
    expect(tight).toBeGreaterThanOrEqual(1); expect(mate).toBeGreaterThan(0.05);
  });
  it('the dark round the cabin is seen only through holes in the model: never through a window, and not where it appears', () => {
    // (All that a picture 16 to 9 shows. The box stands in cockpit.ts.)
    const { x: w, y: low, z: l } = tubOf(car), windows = new THREE.Mesh(windowsOf(car, 0), both), all = things(car, 0, SEATS), th = Math.tan((37 * Math.PI) / 180), d = new THREE.Vector3(), share: string[] = [];
    for (const seat of [0, 2]) for (const deg of [90, 100, 125, 145, 165]) for (const way of [1, -1]) {
      const yaw = (way * deg * Math.PI) / 180, eye = eyeAt(car, seat, yaw); let holes = 0, outside = 0;
      if (deg > turnLimit(car, seat, way) * 57.3) continue;
      for (let i = 0; i < 24; i++) for (let j = 0; j < 14; j++) {
        d.set(((i + 0.5) / 12 - 1) * th * 16 / 9, (1 - (j + 0.5) / 7) * th, 1).applyAxisAngle(UP, yaw).normalize();
        const t = Math.min((Math.sign(d.x) * w - eye.x) / d.x, (Math.sign(d.z) * l - eye.z) / d.z, d.y < 0 ? (low - eye.y) / d.y : 9);
        if (eye.y + d.y * t > 0) continue;
        ray.set(eye, d); ray.near = 0.02; ray.far = t;
        if (ray.intersectObjects(all, false).length > 0) continue;
        holes++; if (ray.intersectObject(windows, false).length > 0) outside++;
      }
      if (holes > 0) share.push(`seat ${seat} at ${way * deg}: ${Math.round((1000 * holes) / 336) / 10} %, ${outside} through a window`);
      expect(outside, `${car} ${seat} ${yaw}`).toBe(0); if (deg === 90) expect(holes, `${car} ${seat} ${yaw}`).toBe(0);
    }
    if (process.env.SEATS_TABLE) console.log(`${car}, holes: ${share.join('; ') || 'none'}`);
  });
});

describe('looking round', () => {
  const rig = (car: CarId, seat: number): CameraRig => { const r = new CameraRig(16 / 9, 500); r.steady = true; r.setMode('cockpit'); r.sit(car, seat); return r; };
  const pos = new THREE.Vector3(3, 0.57, 8), straight = new THREE.Quaternion(), still = new THREE.Vector3();
  const local = (r: CameraRig): THREE.Vector3 => r.camera.position.clone().sub(pos);

  it('nothing moves for whoever looks ahead, or in front to either side', () => {
    for (const car of CAR_IDS) for (const seat of SEATS) for (const yaw of seat < 2 ? [0, 0.3, -0.6, 1.4, -1.4] : [0, 0.05, -0.05]) {
      const p = posture(car, seat, yaw, newPosture()); expect([p.x, p.z, p.neckX, p.neckZ, p.body, p.share].every((v) => v === 0)).toBe(true); expect(p.head).toBe(yaw);
      const r = rig(car, seat); r.look(-yaw, 0, true, DT); r.update(pos, straight, still, 0, DT);
      expect(local(r).distanceTo(seatEye(car, seat, new THREE.Vector3()).add(new THREE.Vector3(0, 0, 0.04)))).toBeLessThan(1e-9);
    }
  });
  it('the view goes round without a jump and stops softly where the head cannot turn on', () => {
    for (const car of CAR_IDS) for (const seat of SEATS) for (const way of [1, -1]) {
      const r = rig(car, seat), last = new THREE.Vector3(), turn = new THREE.Quaternion(); r.update(pos, straight, still, 0, DT); last.copy(r.camera.position); turn.copy(r.camera.quaternion);
      for (let i = 0; i < 200; i++) { r.look(-way * 0.02, 0, true, DT); r.update(pos, straight, still, 0, DT); expect(r.camera.position.distanceTo(last), `${car} ${seat} ${i}`).toBeLessThan(0.017); expect(r.camera.quaternion.angleTo(turn)).toBeLessThan(0.021); last.copy(r.camera.position); turn.copy(r.camera.quaternion); }
      expect(r.yaw).toBeCloseTo(way * turnLimit(car, seat, way), 9); expect(turnLimit(car, seat, way)).toBeGreaterThanOrEqual(2.6);
      // Letting go brings one back to where one was.
      for (let i = 0; i < 400; i++) { r.look(0, 0, false, DT); r.update(pos, straight, still, 0, DT); }
      expect(local(r).distanceTo(eyeAt(car, seat, 0).setY(seatEye(car, seat, new THREE.Vector3()).y))).toBeLessThan(1e-6);
    }
  });
  it('a bend turns the head a little, but does not push it about while one looks back', () => {
    const r = rig('swift', 0), at = new THREE.Vector3(), q = new THREE.Quaternion(); r.steady = false; r.movement = 1;
    for (let i = 0; i < 200; i++) r.look(-0.05, 0, true, DT);
    r.update(pos, straight, still, 0, DT); const before = local(r).clone();
    for (let i = 1; i < 60; i++) { q.setFromAxisAngle(UP, i * 0.01); r.update(pos, q, still, 0, DT); expect(at.copy(r.camera.position).sub(pos).applyQuaternion(q.clone().invert()).distanceTo(before)).toBeLessThan(0.004); }
  });
  it('who looks behind them keeps the others in the picture: less up and down there', () => {
    expect(pitchLimit(0, 1)).toBeCloseTo(0.6, 9); expect(pitchLimit(0, -1)).toBeCloseTo(0.9, 9);
    const r = rig('swift', 0); for (let i = 0; i < 90; i++) r.look(-0.05, 0.05, true, DT);
    expect(r.pitch).toBeGreaterThan(-0.55); for (let i = 0; i < 90; i++) r.look(0, -0.05, true, DT);
    expect(r.pitch).toBeLessThan(0.45);
  });
  it('outside the car the camera goes round it as before', () => {
    const r = new CameraRig(16 / 9, 500); for (let i = 0; i < 90; i++) r.look(-0.05, 0.05, true, DT); expect(r.yaw).toBeCloseTo(2.6, 9); expect(r.pitch).toBeCloseTo(-0.9, 9);
  });

  it('others see the head where its eyes look from, on a neck that turns no further than one can', () => {
    const parent = new THREE.Group(), people = new AvatarInstances(parent, new THREE.MeshBasicMaterial(), 4, false), here = new THREE.Matrix4(), m = new THREE.Matrix4(), b = new THREE.Matrix4(), way = new THREE.Vector3(), own = new THREE.Vector3(), neck = new THREE.Vector3(...NECK_J as V3);
    for (const car of CAR_IDS) for (const seat of SEATS) for (let yaw = -3.1; yaw <= 3.1; yaw += 0.1) {
      people.begin(); people.add(here, seat, 1, yaw, 0, true, 0xffffff, car); people.end(); people.head.getMatrixAt(0, m); people.body.getMatrixAt(0, b);
      const p = posture(car, seat, yaw, newPosture()), eyes = new THREE.Vector3(0, 0.14, 0.1).applyMatrix4(m); way.set(0, 0, 1).transformDirection(m);
      expect(Math.abs(wrap(Math.atan2(way.x, way.z) - p.body)), `${car} ${seat} ${yaw}`).toBeLessThan(1.62); expect(Math.sign(p.head)).toBe(Math.sign(yaw));
      if (Math.abs(yaw) < 1.5) expect(p.head).toBeCloseTo(yaw, 9);
      // The neck of the body is where the head sits.
      expect(own.copy(neck).applyMatrix4(b).distanceTo(new THREE.Vector3().setFromMatrixPosition(m)), `${car} ${seat} ${yaw}`).toBeLessThan(1e-5);
      if (seat < 2 && Math.abs(yaw) > 2.7) expect(eyes.distanceTo(eyeAt(car, seat, yaw).setY(eyes.y)), `${car} ${seat} ${yaw}`).toBeLessThan(0.1);
    }
  });
  it('two in front who both look round do not put their heads together', () => {
    for (const car of CAR_IDS) for (const a of [-3.5, -2.4, Math.PI, 2.4]) for (const b of [-Math.PI, -2.4, 3.5, 2.4]) {
      const at = [0, 1].map((seat) => { const p = posture(car, seat, seat ? b : a, newPosture()), h = seatHip(car, seat); return new THREE.Vector3(0, 0.12, 0.02).applyAxisAngle(UP, p.head).add(new THREE.Vector3(h[0] + p.neckX, 0, h[2] + p.neckZ - leanBack(car, seat))); });
      expect(at[0].distanceTo(at[1]), `${car} ${a} ${b}`).toBeGreaterThan(0.18);
    }
  });
});
