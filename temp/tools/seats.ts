// Who sees whom in the car: every seat looks at every other one, in every car, and the pixels of the face that nothing hides are
// counted (the graphics card does it, with the shapes the game draws). window.__seats.run({...}) returns the table.
import * as THREE from 'three';
import * as avatar from '../../src/render/avatar';
import { cabinOf } from '../../src/render/cabinKit';
import { INSIDES } from '../../src/render/cars';
import { loadPerson } from '../../src/render/people';
import { loadCar, showCar } from '../../src/render/playerModels';
import { NECK_J } from '../../src/game/body';
import type { CharacterId, LookId } from '../../src/game/characters';
import { CAR_IDS, type CarId } from '../../src/vehicle/cars';

const N = 200, renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(N, N, false); document.body.appendChild(renderer.domElement);
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
const target = new THREE.WebGLRenderTarget(N, N), px = new Uint8Array(N * N * 4), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, 1, 0.03, 5);
const flat = (color: number, side: THREE.Side): THREE.Material => new THREE.MeshBasicMaterial({ color, side, toneMapped: false });
const fixed = new THREE.Mesh(new THREE.BufferGeometry(), flat(0x000000, THREE.FrontSide)), frame = new THREE.Mesh(new THREE.BufferGeometry(), flat(0x0000ff, THREE.DoubleSide));
fixed.frustumCulled = frame.frustumCulled = false;
scene.add(fixed, frame);
/** Marks the face (red) on a head: the front of it from the chin to the brow. `uFrom`: where the neck is in the head's own shape. */
const marked = new THREE.ShaderMaterial({
  uniforms: { uFrom: { value: new THREE.Vector3() }, uHead: { value: 1 } },
  vertexShader: 'uniform vec3 uFrom; varying vec3 vAt; void main() { vAt = position - uFrom; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 ); }',
  fragmentShader: 'varying vec3 vAt; uniform float uHead; void main() { bool face = vAt.z > 0.045 && vAt.y > 0.045 && vAt.y < 0.2; gl_FragColor = vec4( uHead > 0.5 && face ? 1.0 : 0.0, uHead > 0.5 && vAt.y > 0.03 ? 1.0 : 0.0, 0.5, 1.0 ); }',
});
const plain = marked.clone(); plain.uniforms.uHead.value = 0;
const others = new avatar.AvatarInstances(scene, plain, 4, true), seen = new avatar.AvatarInstances(scene, marked, 4, true);
seen.body.material = seen.arms!.material = plain; // (the driver's body is modelled from the seat, the head from the neck)
const count = (): [face: number, head: number] => {
  renderer.setRenderTarget(target); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, cam);
  renderer.readRenderTargetPixels(target, 0, 0, N, N, px);
  let f = 0, h = 0; for (let i = 0; i < px.length; i += 4) { if (px[i] > 128) f++; if (px[i + 1] > 128) h++; }
  return [f, h];
};
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a)), deg = (a: number): number => Math.round((a * 180) / Math.PI);

/** Where the eye is and how far the head turns, in the build that is running (before: it stays where it is, 2.6 rad each way). */
const kit = Object.values(import.meta.glob('../../src/render/lookRound.ts', { eager: true }))[0] as typeof import('../../src/render/lookRound') | undefined, pose = kit?.newPosture();
function eyeAt(car: CarId, seat: number, yaw: number, out: THREE.Vector3): THREE.Vector3 {
  avatar.seatEye(car, seat, out); if (kit) { kit.posture(car, seat, yaw, pose!); out.x += pose!.x; out.z += pose!.z; }
  out.y += INSIDES[car].raise; out.z += 0.04; return out;
}
const limit = (car: CarId, seat: number, side: number): number => (kit ? kit.turnLimit(car, seat, side) : 2.6);

const eye = new THREE.Vector3(), at = new THREE.Vector3(), m4 = new THREE.Matrix4(), IDENTITY = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0);
/** The middle of somebody's face, car-local, with their head turned so. */
function faceOf(car: CarId, seat: number, yaw: number, out: THREE.Vector3): THREE.Vector3 {
  const hip = avatar.seatHip(car, seat), size = avatar.seatSize(car, seat);
  if (kit) { kit.posture(car, seat, yaw, pose!); yaw = pose!.head; }
  out.set(0, 0.13, 0.1).applyAxisAngle(up, yaw); return out.set((out.x + NECK_J[0]) * size + hip[0] + (kit ? pose!.neckX : 0), (out.y + NECK_J[1]) * size + hip[1], (out.z + NECK_J[2]) * size + hip[2] + (kit ? pose!.neckZ : 0));
}
/** Turned to `side` (1 left, -1 right) as near to a place as the head goes: how it stands then, and how far off the middle of the picture the place is. */
function turnTo(car: CarId, seat: number, side: number, place: THREE.Vector3): { yaw: number; off: number } {
  let best = { yaw: 0, off: 9 };
  for (let y = 0; y <= limit(car, seat, side) + 1e-6; y += 0.01) {
    eyeAt(car, seat, side * y, eye); const to = Math.atan2(place.x - eye.x, place.z - eye.z), off = Math.abs(wrap(to - side * y));
    if (off < best.off) best = { yaw: side * y, off };
  }
  return best;
}
export interface Row { car: CarId; level: number; look: LookId; from: number; to: number; side: number; turned: number; off: number; face: number; head: number; back: number }
async function run(o: { cars?: CarId[]; looks?: LookId[]; levels?: number[]; own?: boolean }): Promise<Row[]> {
  const rows: Row[] = [];
  for (const car of o.cars ?? CAR_IDS) for (const level of o.levels ?? [0]) {
    await loadCar(car, 2); showCar(car); if (level < 2) await loadCar(car, level as 0 | 1);
    const c = cabinOf(car, level); fixed.geometry = c.fixed; frame.geometry = c.frame;
    for (const look of o.looks ?? ['driver' as LookId]) {
      if (look !== 'driver') { await loadPerson(look); for (const p of [others, seen]) p.prepare(look as CharacterId, level as 0 | 1 | 2); }
      marked.uniforms.uFrom.value.set(...(look === 'driver' ? [0, 0, 0] as const : NECK_J));
      for (let from = 0; from < 4; from++) for (let to = 0; to < 4; to++) if (to !== from) for (const side of [1, -1]) {
        faceOf(car, to, 0, at); let t = turnTo(car, from, side, at);
        // The other one looks back at us, as far as the head turns: over the shoulder that is nearer.
        for (const back of [0, 1]) {
          let yaw = 0;
          if (back) {
            eyeAt(car, from, t.yaw, eye); const mine = eye.clone(), a = turnTo(car, to, 1, mine), b = turnTo(car, to, -1, mine); yaw = a.off < b.off - 0.01 || (Math.abs(a.off - b.off) <= 0.01 && Math.abs(a.yaw) < Math.abs(b.yaw)) ? a.yaw : b.yaw;
            faceOf(car, to, yaw, at); t = turnTo(car, from, side, at);
          }
          eyeAt(car, from, t.yaw, cam.position); cam.up.set(0, 1, 0); cam.lookAt(at); cam.updateMatrixWorld();
          const put = (withRest: boolean): void => {
            fixed.visible = frame.visible = withRest;
            others.begin(); if (withRest) for (let s = 0; s < 4; s++) if (s !== from && s !== to) others.add(IDENTITY, s, s, 0, 0, s !== 0, 0xffffff, car, look, level as 0 | 1 | 2); others.end();
            seen.begin(); seen.add(IDENTITY, to, to, yaw, 0, to !== 0, 0xffffff, car, look, level as 0 | 1 | 2); seen.end();
          };
          put(false); const free = count(); put(true); const now = count();
          rows.push({ car, level, look, from, to, side, turned: deg(t.yaw), off: deg(t.off), face: free[0] > 60 ? Math.round((100 * now[0]) / free[0]) : -1, head: Math.round((100 * now[1]) / free[1]), back });
        }
      }
    }
  }
  return rows;
}
/** Nearest surface to a point, m (three.js has the triangle's part of it). */
function clearance(g: THREE.BufferGeometry, p: THREE.Vector3, most = 0.3): number {
  const at3 = g.getAttribute('position'), index = g.index!, tri = new THREE.Triangle(), q = new THREE.Vector3(); let best = most;
  for (let i = 0; i < index.count; i += 3) {
    tri.a.fromBufferAttribute(at3, index.getX(i)); tri.b.fromBufferAttribute(at3, index.getX(i + 1)); tri.c.fromBufferAttribute(at3, index.getX(i + 2));
    if (Math.min(tri.a.z, tri.b.z, tri.c.z) > p.z + best || Math.max(tri.a.z, tri.b.z, tri.c.z) < p.z - best || Math.min(tri.a.x, tri.b.x, tri.c.x) > p.x + best || Math.max(tri.a.x, tri.b.x, tri.c.x) < p.x - best) continue;
    best = Math.min(best, tri.closestPointToPoint(p, q).distanceTo(p));
  }
  return best;
}
/** For places the eye could lean to from a seat (inward, up, forward, m, from where it is looking ahead): what of each other's face is seen, how near the nearest surface and the neighbour are, and the way to the face, degrees from straight ahead to the left. */
async function scan(car: CarId, seat: number, level: number, ins: number[], ups: number[], ons: number[], look: LookId = 'driver'): Promise<object[]> {
  await loadCar(car, 2); showCar(car); if (level < 2) await loadCar(car, level as 0 | 1);
  const c = cabinOf(car, level), out: object[] = [], home = eyeAt(car, seat, 0, new THREE.Vector3()), inward = -Math.sign(avatar.seatHip(car, seat)[0]); fixed.geometry = c.fixed; frame.geometry = c.frame;
  if (look !== 'driver') { await loadPerson(look); for (const p of [others, seen]) p.prepare(look as CharacterId, level as 0 | 1 | 2); }
  marked.uniforms.uFrom.value.set(...(look === 'driver' ? [0, 0, 0] as const : NECK_J));
  const beside = seat ^ 1, hip = avatar.seatHip(car, beside), body = avatar.buildAvatarGeometries().full.clone().translate(...(hip as [number, number, number])), head = avatar.buildAvatarGeometries().head.clone().translate(hip[0], hip[1] + NECK_J[1], hip[2] + NECK_J[2]);
  for (const x of ins) for (const y of ups) for (const z of ons) {
    const e = home.clone(); e.x += inward * x; e.y += y; e.z += z;
    const row: Record<string, unknown> = { x, y, z, cabin: +Math.min(clearance(c.fixed, e), clearance(c.frame, e)).toFixed(3), mate: +Math.min(clearance(body, e), clearance(head, e)).toFixed(3) };
    for (let to = 0; to < 4; to++) if (to !== seat) {
      faceOf(car, to, 0, at); cam.position.copy(e); cam.up.set(0, 1, 0); cam.lookAt(at); cam.updateMatrixWorld();
      const put = (withRest: boolean): void => { fixed.visible = frame.visible = withRest; others.begin(); if (withRest) for (let s = 0; s < 4; s++) if (s !== seat && s !== to) others.add(IDENTITY, s, s, 0, 0, s !== 0, 0xffffff, car, look, level as 0 | 1 | 2); others.end(); seen.begin(); seen.add(IDENTITY, to, to, 0, 0, to !== 0, 0xffffff, car, look, level as 0 | 1 | 2); seen.end(); };
      put(false); const free = count(); put(true); const now = count();
      row[`to${to}`] = [free[0] > 60 ? Math.round((100 * now[0]) / free[0]) : -1, Math.round((100 * now[1]) / free[1]), deg(Math.atan2(at.x - e.x, at.z - e.z))];
    }
    out.push(row);
  }
  return out;
}
/** The seats as they are in the model: how wide the headrest behind a seat is at the height of the eyes, and where it begins, m. */
async function seatOf(car: CarId, seat: number, level: number): Promise<object> {
  await loadCar(car, 2); showCar(car); if (level < 2) await loadCar(car, level as 0 | 1);
  const c = cabinOf(car, level), home = eyeAt(car, seat, 0, new THREE.Vector3()), mesh = new THREE.Mesh(c.fixed, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), shell = new THREE.Mesh(c.frame, mesh.material), ray = new THREE.Raycaster(), hit = (from: THREE.Vector3, to: THREE.Vector3, o: THREE.Object3D): number => { ray.set(from, to); const h = ray.intersectObject(o)[0]; return h ? +h.distance.toFixed(3) : -1; };
  const inward = -Math.sign(home.x), back = new THREE.Vector3(0, 0, -1), rows: Record<string, unknown> = { eye: home.toArray().map((v) => +v.toFixed(3)) };
  for (const y of [-0.15, 0, 0.08]) rows[`back${y}`] = [-0.25, -0.2, -0.15, -0.1, 0, 0.1, 0.15, 0.2, 0.25, 0.3].map((x) => hit(home.clone().add(new THREE.Vector3(x * inward, y, 0)), back, mesh));
  rows.roof = Math.min(...[mesh, shell].map((o) => hit(home, new THREE.Vector3(0, 1, 0), o)).filter((v) => v > 0)); rows.side = [mesh, shell].map((o) => hit(home, new THREE.Vector3(-inward, 0, 0), o));
  return rows;
}
/** A picture of what `from` sees when they look at `to` (green: the head, yellow: the face; grey: the car; blue: its roof; violet: the others). */
async function snap(car: CarId, from: number, to: number, side: number, look: LookId, level: number, yaw = 0, shift: readonly number[] = [0, 0, 0]): Promise<string> {
  await loadCar(car, 2); showCar(car); if (level < 2) await loadCar(car, level as 0 | 1);
  if (look !== 'driver') { await loadPerson(look); for (const p of [others, seen]) p.prepare(look as CharacterId, level as 0 | 1 | 2); }
  marked.uniforms.uFrom.value.set(...(look === 'driver' ? [0, 0, 0] as const : NECK_J)); fixed.geometry = cabinOf(car, level).fixed; frame.geometry = cabinOf(car, level).frame; fixed.visible = frame.visible = true;
  others.begin(); for (let s = 0; s < 4; s++) if (s !== from && s !== to) others.add(IDENTITY, s, s, 0, 0, s !== 0, 0xffffff, car, look, level as 0 | 1 | 2); others.end();
  seen.begin(); seen.add(IDENTITY, to, to, yaw, 0, to !== 0, 0xffffff, car, look, level as 0 | 1 | 2); seen.end();
  faceOf(car, to, yaw, at); const t = turnTo(car, from, side, at); eyeAt(car, from, t.yaw, cam.position); cam.position.add(new THREE.Vector3(...shift)); cam.lookAt(at); cam.updateMatrixWorld();
  const old = fixed.material as THREE.Material, light = new THREE.MeshNormalMaterial(); fixed.material = light; renderer.setRenderTarget(null); renderer.setClearColor(0xffffff, 1); renderer.render(scene, cam); fixed.material = old;
  return renderer.domElement.toDataURL('image/png');
}
(window as unknown as { __seats: unknown }).__seats = { run, snap, scan, seatOf, m4 };
