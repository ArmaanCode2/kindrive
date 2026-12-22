// From the baked car models (models/carData.ts) to what the game draws. A model is fitted to the size its physics has:
// length, width, belt line and roof each on their own, and for player cars also the axles, so that the round wheels sit
// in their arches. Then come smooth normals (hard edges stay hard), colours with a little shade towards the ground, and
// `surface`, which tells the paint shader what a spot is made of (worldShading.ts).
//
// Everything is built once at load. Cars face +Z, +X is their left; y = 0 is the road.
import * as THREE from 'three';
import { carDetails } from './carDetail';
import { CAR_DATA, type CarModelName, type PackedMesh } from './models/carData';

export type { CarModelName };

/** The size to fit a model to, metres. */
export interface CarSizeWanted {
  length: number;
  width: number;
  roof: number;
  wheelRadius: number;
  /** Half the wheelbase, when physics decides it (player cars); otherwise the model's own. */
  axle?: number;
  /** Wheel centres this far from the middle (player cars); otherwise the model's own. */
  track?: number;
}

/** Where the lights of a car are: the middle of its left lamps (x > 0); the right ones mirror them. */
export interface Lamps { headX: number; headY: number; headZ: number; tailX: number; tailY: number; tailZ: number }

export interface CarBuild {
  /** Body with everything but the wheels. With `seeThrough` the windows are left out of it and an inside is added. */
  body: THREE.BufferGeometry;
  /** What the driver sees of the body: everything ahead of the windscreen, and the side mirrors (only with `seeThrough`). */
  hood: THREE.BufferGeometry | null;
  /** The windows alone (only with `seeThrough`). */
  glass: THREE.BufferGeometry | null;
  /** Wheel centres: front left, front right, rear left, rear right. */
  wheels: [number, number, number][];
  lamps: Lamps;
  /** Corners of the windscreen: bottom right, bottom left, top left, top right (as seen from the driver's seat). */
  windscreen: THREE.Vector3[];
}

// What a triangle is made of: the numbers of tools/models/bakeCars.mjs.
// 0 paint, 1 trim, 2 number plate, 3 glass, 4 headlamp, 5 tail lamp, 6 rim, 7 tyre, 8 cargo box.
const PAINT = 0, TRIM = 1, GLASS = 3, HEAD = 4, TAIL = 5;
const COLORS = [0xffffff, 0x1b1d20, 0xdedbd0, 0x0e131a, 0xdfe5ea, 0x8a120e, 0x9ba1a8, 0x121214, 0xcfcdc6].map((c) => new THREE.Color(c));
/** Gloss, light of a headlamp, of a tail lamp, share of the car's own colour. */
const SURFACE: readonly (readonly [number, number, number, number])[] = [
  [0.85, 0, 0, 1], [0.15, 0, 0, 0], [0.1, 0, 0, 0], [1, 0, 0, 0], [0.9, 1, 0, 0], [0.8, 0, 1, 0], [0.55, 0, 0, 0], [0, 0, 0, 0], [0.2, 0, 0, 0],
];
/** Edges sharper than this stay hard. */
const CREASE = Math.cos((40 * Math.PI) / 180);
/** Colours that are not the traffic palette's. */
const OWN_PAINT: Partial<Record<CarModelName, number>> = { taxi: 0xe7a81c };

interface Mesh { p: Float32Array; t: Uint16Array; part: Uint8Array }

function bytes(b64: string): ArrayBuffer {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}
function unpack(m: PackedMesh): Mesh {
  return { p: Float32Array.from(new Int16Array(bytes(m.p))), t: new Uint16Array(bytes(m.t)), part: new Uint8Array(bytes(m.m)) };
}

/** x mapped so that each `from` lands on its `to`, straight lines between and beyond. */
function through(x: number, from: readonly number[], to: readonly number[]): number {
  let i = 0;
  while (i < from.length - 2 && x > from[i + 1]) i++;
  return to[i] + ((x - from[i]) * (to[i + 1] - to[i])) / (from[i + 1] - from[i]);
}

/** Triangles picked by `keep`, unindexed, with normals, colours and surface. `shade`: darker toward the road. */
function geometry(m: Mesh, keep: (tri: number) => boolean, shadeTo: number, paint: THREE.Color, tint: number): THREE.BufferGeometry {
  const tris: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const across = (i: number) => { // its length weighs larger faces more
    a.fromArray(m.p, m.t[i * 3] * 3); b.fromArray(m.p, m.t[i * 3 + 1] * 3); c.fromArray(m.p, m.t[i * 3 + 2] * 3);
    return b.sub(a).cross(c.sub(a));
  };
  for (let i = 0; i < m.part.length; i++) if (keep(i) && across(i).lengthSq() > 1e-14) tris.push(i); // no slivers without a side
  const n = tris.length * 3, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), sur = new Uint8Array(n * 4);
  const face = new Float32Array(m.part.length * 3), around: number[][] = Array.from({ length: m.p.length / 3 }, () => []);
  for (const i of tris) {
    across(i).toArray(face, i * 3);
    for (let k = 0; k < 3; k++) around[m.t[i * 3 + k]].push(i);
  }
  let v = 0;
  for (const i of tris) {
    a.fromArray(face, i * 3); const own = a.length();
    for (let k = 0; k < 3; k++, v++) {
      const at = m.t[i * 3 + k];
      b.set(0, 0, 0);
      for (const j of around[at]) { c.fromArray(face, j * 3); if (c.dot(a) >= CREASE * own * c.length()) b.add(c); }
      b.normalize().toArray(nor, v * 3);
      pos.set(m.p.subarray(at * 3, at * 3 + 3), v * 3);
      const part = m.part[i], y = m.p[at * 3 + 1];
      const lit = shadeTo > 0 && part !== HEAD && part !== TAIL ? (0.62 + 0.38 * Math.min(1, y / shadeTo)) * (b.y < -0.4 ? 0.5 : 1) : 1;
      const color = part === PAINT ? paint : COLORS[part];
      col[v * 3] = color.r * lit; col[v * 3 + 1] = color.g * lit; col[v * 3 + 2] = color.b * lit;
      const s = SURFACE[part];
      sur[v * 4] = s[0] * 255; sur[v * 4 + 1] = s[1] * 255; sur[v * 4 + 2] = s[2] * 255; sur[v * 4 + 3] = (part === PAINT ? tint : s[3]) * 255;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('surface', new THREE.BufferAttribute(sur, 4, true));
  g.setAttribute('axle', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  return g;
}

const WHITE = new THREE.Color(0xffffff);

/** One wheel around its own middle, its outside toward +X. `far`: the light version. */
export function buildWheel(radius: number, width: number, far = false): THREE.BufferGeometry {
  const m = unpack(far ? CAR_DATA.wheel.far : CAR_DATA.wheel.near);
  let r = 0, w = 0;
  for (let i = 0; i < m.p.length; i += 3) { r = Math.max(r, Math.hypot(m.p[i + 1], m.p[i + 2])); w = Math.max(w, Math.abs(m.p[i])); }
  for (let i = 0; i < m.p.length; i += 3) { m.p[i] *= width / 2 / w; m.p[i + 1] *= radius / r; m.p[i + 2] *= radius / r; }
  return geometry(m, () => true, 0, WHITE, 0);
}

/** Concatenate unindexed geometries that have the same attributes. */
export function mergeCars(parts: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(parts[0].attributes)) {
    const first = parts[0].getAttribute(name) as THREE.BufferAttribute;
    const total = parts.reduce((s, g) => s + g.getAttribute(name).array.length, 0);
    const arr = first.array instanceof Uint8Array ? new Uint8Array(total) : new Float32Array(total);
    let off = 0;
    for (const g of parts) { const from = g.getAttribute(name).array as Float32Array; arr.set(from, off); off += from.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, first.itemSize, first.normalized));
  }
  out.computeBoundingSphere();
  return out;
}

/** The body with its four wheels in one mesh, for cars drawn by the dozen. The wheels know their axle, so the shader can turn them. */
export function withWheels(car: CarBuild, radius: number, width: number, far: boolean): THREE.BufferGeometry {
  const parts = [car.body];
  for (const [x, y, z] of car.wheels) {
    const w = buildWheel(radius, width, far);
    if (x < 0) w.rotateY(Math.PI);
    w.translate(x, y, z);
    const axle = w.getAttribute('axle');
    for (let i = 0; i < axle.count; i++) axle.setXYZ(i, y, z, 1 / radius);
    parts.push(w);
  }
  return mergeCars(parts);
}

/** Seats, dash and a floor at the belt line: what shows through the windows of a player's car. */
function inside(width: number, belt: number, rear: number, front: number): THREE.BufferGeometry[] {
  const boxes: [number, number, number, number, number, number, number][] = [ // size, place, colour
    [width * 0.84, 0.02, (front - rear) * 0.98, 0, belt - 0.03, (front + rear) / 2, 0x15161a],
    [width * 0.82, 0.12, 0.26, 0, belt + 0.02, front - 0.2, 0x202227],
  ];
  // The hip points of the seats are 0.75 m apart (game/body.ts): backrests behind the people in them.
  for (const [z, head] of [[-0.42, 0.33], [-1.1, 0.22]]) for (const side of [-1, 1]) { // the rear window comes down behind the back seat
    if (z < rear + 0.05) continue;
    boxes.push([0.46, 0.3, 0.1, side * 0.37, belt + 0.06, z, 0x3b3f46], [0.24, 0.11, 0.08, side * 0.37, belt + head, z, 0x3b3f46]);
  }
  return boxes.map(([w, h, d, x, y, z, c]) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed().translate(x, y, z), n = g.getAttribute('position').count, color = new THREE.Color(c);
    g.deleteAttribute('uv');
    g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => color.toArray()[i % 3]), 3));
    g.setAttribute('surface', new THREE.BufferAttribute(new Uint8Array(n * 4), 4, true));
    g.setAttribute('axle', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    return g;
  });
}

/** Fit a model to a size and build its meshes. */
export function buildCar(name: CarModelName, want: CarSizeWanted, opts: { far?: boolean; seeThrough?: boolean; details?: boolean } = {}): CarBuild {
  const data = CAR_DATA[name], s = data.size, m = unpack(opts.far ? data.far : data.near);
  const kx = want.width / 2 / s.half, kLow = (want.wheelRadius / s.wheelR) * 0.98;
  const kz = want.length / (s.front - s.rear), middle = (s.front + s.rear) / 2;
  const zFrom = want.axle === undefined ? [s.rear, s.front] : [s.rear, s.axleRear, s.axleFront, s.front];
  const zTo = want.axle === undefined ? [-want.length / 2, want.length / 2] : [-want.length / 2, -want.axle, want.axle, want.length / 2];
  const yFrom = [0, s.belt, s.roof], yTo = [0, Math.min(s.belt * kLow, want.roof * 0.66), want.roof];
  for (let i = 0; i < m.p.length; i += 3) {
    m.p[i] *= kx;
    m.p[i + 1] = through(m.p[i + 1], yFrom, yTo);
    m.p[i + 2] = through(m.p[i + 2], zFrom, zTo);
  }
  const axleFront = want.axle ?? (s.axleFront - middle) * kz, axleRear = want.axle === undefined ? (s.axleRear - middle) * kz : -want.axle;
  const wheelX = want.track ?? Math.min(want.width / 2 - 0.1, s.wheelX * kx);
  // The inside of the wheel arches is dark, whatever the paint: it shows between the spokes.
  const reach = want.wheelRadius * 1.5, inner = want.width / 2 * 0.93;
  for (let i = 0; i < m.part.length; i++) {
    if (m.part[i] !== PAINT) continue;
    let within = true;
    for (let k = 0; k < 3 && within; k++) {
      const o = m.t[i * 3 + k] * 3, z = m.p[o + 2];
      within = Math.hypot(m.p[o + 1] - want.wheelRadius, Math.min(Math.abs(z - axleFront), Math.abs(z - axleRear))) < reach;
    }
    const middle = Math.abs(m.p[m.t[i * 3] * 3] + m.p[m.t[i * 3 + 1] * 3] + m.p[m.t[i * 3 + 2] * 3]) / 3;
    if (within && middle < inner) m.part[i] = TRIM;
  }

  // Lamps, and the windscreen: the glass that looks forward and is not a mirror's.
  const lamps: Lamps = { headX: 0, headY: 0, headZ: 0, tailX: 0, tailY: 0, tailZ: 0 };
  const box = { head: new THREE.Box3(), tail: new THREE.Box3() }, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const screen: THREE.Vector3[] = [], half = want.width / 2;
  let glassRear = Infinity, glassFront = -Infinity;
  const ofCabin = (i: number) => m.part[i] === GLASS && [0, 1, 2].every((k) => Math.abs(m.p[m.t[i * 3 + k] * 3]) < half * 0.985);
  for (let i = 0; i < m.part.length; i++) {
    a.fromArray(m.p, m.t[i * 3] * 3); b.fromArray(m.p, m.t[i * 3 + 1] * 3); c.fromArray(m.p, m.t[i * 3 + 2] * 3);
    if (m.part[i] === HEAD && a.x + b.x + c.x > 0) box.head.expandByPoint(a).expandByPoint(b).expandByPoint(c);
    if (m.part[i] === TAIL && a.x + b.x + c.x > 0) box.tail.expandByPoint(a).expandByPoint(b).expandByPoint(c);
    if (!ofCabin(i)) continue;
    const corners = [a.clone(), b.clone(), c.clone()];
    for (const q of corners) { glassRear = Math.min(glassRear, q.z); glassFront = Math.max(glassFront, q.z); }
    if (b.sub(a).cross(c.sub(a)).normalize().z > 0.3) screen.push(...corners);
  }
  if (!box.head.isEmpty()) { box.head.getCenter(a); lamps.headX = a.x; lamps.headY = a.y; lamps.headZ = box.head.max.z; }
  if (!box.tail.isEmpty()) { box.tail.getCenter(a); lamps.tailX = Math.max(a.x, half * 0.55); lamps.tailY = a.y; lamps.tailZ = box.tail.min.z; }
  const furthest = (sx: number, sy: number) => screen.reduce((best, q) => (sx * q.x + sy * q.y * 3 > sx * best.x + sy * best.y * 3 ? q : best), screen[0] ?? new THREE.Vector3()).clone();
  const windscreen = [furthest(-1, -1), furthest(1, -1), furthest(1, 1), furthest(-1, 1)];

  const paint = new THREE.Color(OWN_PAINT[name] ?? 0xffffff), tint = OWN_PAINT[name] === undefined ? 1 : 0, shade = Math.min(0.75, yTo[1]);
  let body = geometry(m, (i) => !opts.seeThrough || !ofCabin(i), shade, paint, tint), glass: THREE.BufferGeometry | null = null, hood: THREE.BufferGeometry | null = null;
  if (opts.seeThrough) {
    const base = (windscreen[0].z + windscreen[1].z) / 2 - 0.12;
    hood = geometry(m, (i) => {
      let z = 0, x = 0; // the mirrors stick out of the body
      for (let k = 0; k < 3; k++) { z += m.p[m.t[i * 3 + k] * 3 + 2] / 3; x += Math.abs(m.p[m.t[i * 3 + k] * 3]) / 3; }
      return !ofCabin(i) && (z > base || (x > half * 1.03 && z > 0));
    }, shade, paint, tint);
    glass = geometry(m, ofCabin, 0, paint, 0);
    body = mergeCars([body, ...inside(want.width, yTo[1], glassRear, glassFront)]);
  }
  if (opts.details) body = mergeCars([body, carDetails(body, lamps.tailX, lamps.tailY)]);
  body.computeBoundingSphere();
  return { body, glass, hood, lamps, windscreen, wheels: [[wheelX, want.wheelRadius, axleFront], [-wheelX, want.wheelRadius, axleFront], [wheelX, want.wheelRadius, axleRear], [-wheelX, want.wheelRadius, axleRear]] };
}
