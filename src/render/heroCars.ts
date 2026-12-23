// The detailed cars (P7C): the player's three and the traffic near by, made from models/heroData.ts. Places and sizes are
// already the game's (y = 0: the road, +Z ahead, +X left). Each comes in levels of detail: 0 for High, 1 for Mid and Low,
// 2 and 3 for traffic. Every point knows its material; what a material looks like stands here, how it is lit in
// worldShading.ts (attributes `surface` and `finish`). Built once at load, shared by everyone who draws that car.
import * as THREE from 'three';
import { SEAT_HIP_POINTS } from '../game/body';
import { HERO_CARS, HERO_SEAT, HERO_STEERING, HERO_WHEELS, type PackedPart } from './models/heroData';
import type { HERO_FINE } from './models/heroFine';
import { skin } from './skin';
import { blurredRim, tyre, well } from './tyres';

/** The physics body's origin above the road (simulation.ts BODY_ORIGIN_HEIGHT; not imported: that would pull physics into every picture test). */
const BODY_ORIGIN_HEIGHT = 0.57;

export type HeroId = 'hatchback' | 'sedan' | 'sports';

/** The numbers of tools/models/bakeHeroes.mjs. */
export const MAT = { paint: 0, accent: 1, trim: 2, black: 3, chrome: 4, glass: 5, lens: 6, head: 7, tail: 8, rubber: 9, rim: 10, darkRim: 11, disc: 12, caliper: 13, leather: 14, colour: 15, amber: 16, plate: 17, tread: 18, screen: 19, led: 20 } as const;

interface Look { color: number; /** Clear coat, headlamp, tail lamp, share of the car's own colour. */ surface: readonly [number, number, number, number]; metal: number; rough: number }
const dull = (color: number, coat: number, metal = 0, rough = 0.7): Look => ({ color, surface: [coat, 0, 0, 0], metal, rough });
const LOOKS: readonly Look[] = [
  { color: 0xffffff, surface: [1, 0, 0, 1], metal: 0.62, rough: 0.5 }, // paint
  dull(0x1b1e22, 0.9, 0.5, 0.35), dull(0x0c0d0f, 0.1), dull(0x050607, 0.95, 0, 0.2), dull(0xc4c9d0, 0, 1, 0.1), dull(0x0a0e13, 1, 0, 0.1), dull(0x262b30, 1, 0, 0.1),
  { color: 0xdfe5ea, surface: [0.9, 1, 0, 0], metal: 0.6, rough: 0.2 }, { color: 0x6e0a08, surface: [0.95, 0, 0.3, 0], metal: 0, rough: 0.2 },
  dull(0x28282a, 0.5, 0, 0.72), dull(0xb4b9c1, 0.35, 0.9, 0.24), dull(0x2c3036, 0.5, 0.7, 0.32), dull(0x85898f, 0, 0.9, 0.45), dull(0x9c120d, 0.7), dull(0x17181b, 0.12, 0, 0.6), dull(0x5e1410, 0.12, 0, 0.6), dull(0xb8620a, 0.95), dull(0xd9d8d0, 0.3), dull(0x222224, 0.3, 0, 0.9), dull(0x0a0e13, 1, 0, 0.1),
  { color: 0xd8180e, surface: [0.6, 0, 1, 0], metal: 0, rough: 0.2 }, // a line of light in a tail lamp
];
/** The coloured leather of each car. */
export const UPHOLSTERY: Record<HeroId, number> = { sports: 0x5e1410, sedan: 0x7a4e2c, hatchback: 0x33414f };

function bytes(b64: string): ArrayBuffer {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

/** Level 0 is most of the data, and only High draws it: it comes after the menu (loadHeroFine). Until then level 1 stands in. */
let fine: typeof HERO_FINE | null = null;
export const heroFineReady = (): boolean => fine !== null;
export async function loadHeroFine(): Promise<void> {
  fine ??= (await import('./models/heroFine')).HERO_FINE;
}
const drawable = (level: number): number => (level === 0 && !fine ? 1 : level);

/** One part of a car or its wheel at a level drawable() allows. */
function packed(id: HeroId, what: 'body' | 'glass' | 'wheel', level: number): PackedPart {
  if (level === 0 && fine) return fine[id][what];
  const all = what === 'wheel' ? HERO_WHEELS[id] : HERO_CARS[id][what];
  return all[Math.min(Math.max(1, level), all.length - 1)]!;
}

export interface Raw { p: Float32Array; n: Int8Array; m: Uint8Array; a: Uint8Array; t: Uint16Array }
function unpack(q: PackedPart): Raw {
  return { p: Float32Array.from(new Int16Array(bytes(q.p)), (x) => x / 10000), n: new Int8Array(bytes(q.n)), m: new Uint8Array(bytes(q.m)), a: new Uint8Array(bytes(q.a)), t: new Uint16Array(bytes(q.t)) };
}

/** Only the triangles `keep` wants (asked with the material and the middle of each, and how much it faces up), and only the points they use. */
function part(r: Raw, keep: (mat: number, x: number, y: number, z: number, up: number) => boolean): Raw {
  const map = new Int32Array(r.m.length).fill(-1), used: number[] = [], t: number[] = [];
  for (let i = 0; i < r.t.length; i += 3) {
    const [a, b, c] = [r.t[i], r.t[i + 1], r.t[i + 2]], mid = (k: number) => (r.p[a * 3 + k] + r.p[b * 3 + k] + r.p[c * 3 + k]) / 3;
    if (!keep(r.m[a], mid(0), mid(1), mid(2), (r.n[a * 3 + 1] + r.n[b * 3 + 1] + r.n[c * 3 + 1]) / 381)) continue;
    for (const v of [a, b, c]) { if (map[v] < 0) { map[v] = used.length; used.push(v); } t.push(map[v]); }
  }
  const out: Raw = { p: new Float32Array(used.length * 3), n: new Int8Array(used.length * 3), m: new Uint8Array(used.length), a: new Uint8Array(used.length), t: Uint16Array.from(t) };
  used.forEach((v, i) => { for (let k = 0; k < 3; k++) { out.p[i * 3 + k] = r.p[v * 3 + k]; out.n[i * 3 + k] = r.n[v * 3 + k]; } out.m[i] = r.m[v]; out.a[i] = r.a[v]; });
  return out;
}

/** A mesh with the attributes of the paint shader. `leather`: colour of the coloured leather. */
export function geometry(r: Raw, leather = LOOKS[MAT.colour].color): THREE.BufferGeometry {
  const n = r.m.length, nor = new Int8Array(n * 4), col = new Float32Array(n * 3), sur = new Uint8Array(n * 4), fin = new Uint8Array(n * 4), c = LOOKS.map((l, i) => new THREE.Color(i === MAT.colour ? leather : l.color));
  for (let i = 0; i < n; i++) {
    const l = LOOKS[r.m[i]], k = c[r.m[i]], open = r.a[i] / 255, lit = r.m[i] === MAT.head || r.m[i] === MAT.tail || r.m[i] === MAT.led ? 1 : 0.3 + 0.7 * open;
    for (let j = 0; j < 3; j++) nor[i * 4 + j] = r.n[i * 3 + j];
    col[i * 3] = k.r * lit; col[i * 3 + 1] = k.g * lit; col[i * 3 + 2] = k.b * lit;
    for (let j = 0; j < 4; j++) sur[i * 4 + j] = l.surface[j] * 255;
    fin[i * 4] = l.metal * 255; fin[i * 4 + 1] = l.rough * 255; fin[i * 4 + 2] = (1 - open) * 255;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(r.p, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('surface', new THREE.BufferAttribute(sur, 4, true));
  g.setAttribute('finish', new THREE.BufferAttribute(fin, 4, true));
  g.setAttribute('axle', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setIndex(new THREE.BufferAttribute(r.t, 1));
  return g;
}

/** Put indexed geometries with the attributes above into one. */
export function join(parts: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry(), points = parts.reduce((s, g) => s + g.getAttribute('position').count, 0);
  for (const name of Object.keys(parts[0].attributes)) {
    const first = parts[0].getAttribute(name) as THREE.BufferAttribute, arr = new (first.array.constructor as new (n: number) => Float32Array)(points * first.itemSize);
    let off = 0;
    for (const g of parts) { const a = g.getAttribute(name).array as Float32Array; arr.set(a, off); off += a.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, first.itemSize, first.normalized));
  }
  const index = new (points > 65535 ? Uint32Array : Uint16Array)(parts.reduce((s, g) => s + g.index!.count, 0));
  let at = 0, base = 0;
  for (const g of parts) { const t = g.index!.array; for (let i = 0; i < t.length; i++) index[at++] = t[i] + base; base += g.getAttribute('position').count; }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  return out;
}

/** A box (size, middle) of one material with the attributes above; `open`: how much sky it sees. */
function slab(w: number, h: number, d: number, x: number, y: number, z: number, mat: number, open = 0.6): THREE.BufferGeometry {
  const b = new THREE.BoxGeometry(w, h, d).translate(x, y, z), n = b.getAttribute('position').count, no = b.getAttribute('normal').array;
  return geometry({ p: b.getAttribute('position').array as Float32Array, n: Int8Array.from(no, (v) => Math.round(v * 127)), m: new Uint8Array(n).fill(mat), a: new Uint8Array(n).fill(open * 255), t: Uint16Array.from(b.index!.array) });
}

const cache = new Map<string, unknown>();
function once<T>(key: string, make: () => T): T {
  let v = cache.get(key) as T | undefined;
  if (v === undefined) cache.set(key, (v = make()));
  return v;
}

/** What the wheels of each car measure, as drawn: bigger than physics thinks, standing on the road all the same. */
/** `rim`: its radius as a share of the tyre's (bakeHeroes.mjs says it). */
export const HERO_WHEEL: Record<HeroId, { radius: number; width: number; x: number; rim: number }> = {
  sports: { radius: 0.375, width: 0.29, x: 0.822, rim: 0.785 }, sedan: { radius: 0.42, width: 0.25, x: 0.822, rim: 0.81 }, hatchback: { radius: 0.39, width: 0.25, x: 0.8, rim: 0.78 },
};

/** How bright a material is, 0..1. */
const bright = (mat: number): number => { const c = new THREE.Color(LOOKS[mat].color); return Math.min(1, Math.max(c.r, c.g, c.b) * 1.9); };

/** The rim as the eye sees it when it turns quickly: rings of more or less metal. */
function fastRim(id: HeroId, level: number): THREE.BufferGeometry {
  const { raw, share } = blurredRim(unpack(packed(id, 'wheel', Math.max(1, level))), HERO_WHEEL[id].rim, level, bright), g = geometry(raw), c = g.getAttribute('color'), f = g.getAttribute('finish'), ring = c.count / (share.length - 1);
  for (let i = 0; i < c.count; i++) { const k = Math.floor(i / ring), s = 0.06 + 0.9 * share[k + (i % 2)]; c.setXYZ(i, c.getX(i) * s, c.getY(i) * s, c.getZ(i) * s); f.setY(i, 0.5); }
  return g;
}

/** One wheel around its middle, its outside toward +X. `fast`: as seen at speed. What does not turn with it (the caliper) has `axle` z -1. */
export function heroWheel(id: HeroId, wanted: number, fast = false): THREE.BufferGeometry {
  const level = drawable(wanted);
  return once(`wheel ${id} ${level} ${fast}`, () => {
    const w = HERO_WHEEL[id], raw = unpack(packed(id, 'wheel', level)), rim = fast && level < 2 ? fastRim(id, level) : geometry(raw);
    rim.applyMatrix4(new THREE.Matrix4().makeScale(w.width / 0.6, w.radius, w.radius));
    if (!(fast && level < 2)) { const a = rim.getAttribute('axle'); for (let i = 0; i < a.count; i++) if (raw.m[i] === MAT.caliper) a.setZ(i, -1); }
    return join([rim, geometry(tyre(w, level, fast)), ...(level < 3 ? [geometry(well(w, level))] : [])]);
  });
}

/** Where the seat model stands against the hip point of the person in it. */
const SEAT = { y: -0.3, z: 0.02 };

/** A seat, its hip point at the origin. */
export function heroSeat(id: HeroId, level: number): THREE.BufferGeometry {
  return once(`seat ${id} ${level}`, () => geometry(unpack(HERO_SEAT[level]), UPHOLSTERY[id]).translate(0, SEAT.y, SEAT.z));
}

export interface Steering { rim: THREE.BufferGeometry; column: THREE.BufferGeometry }
/** The steering wheel, radius 1, facing -Z; and its column. */
export function heroSteering(id: HeroId): Steering {
  return once(`steering ${id}`, () => ({ rim: geometry(unpack(HERO_STEERING[0]), UPHOLSTERY[id]), column: geometry(unpack(HERO_STEERING[1])) }));
}

/** The dark lining over a wheel, seen from below and from the side: half a tube, open where the wheel is. */
function arches(id: HeroId): THREE.BufferGeometry[] {
  const { radius } = HERO_WHEEL[id], r = radius + 0.03, out: THREE.BufferGeometry[] = [];
  for (const z of [1.36, -1.36]) for (const side of [-1, 1]) {
    const p: number[] = [], n: number[] = [], t: number[] = [], steps = 12;
    for (let i = 0; i <= steps; i++) {
      const a = -0.35 + (i / steps) * (Math.PI + 0.7), c = Math.cos(a), s = Math.sin(a);
      for (const x of [0.5, 0.84]) { p.push(side * x, radius + s * r, z + c * r); n.push(0, -s * 127, -c * 127); }
      if (i < steps) { const k = i * 2; t.push(...(side > 0 ? [k, k + 1, k + 2, k + 1, k + 3, k + 2] : [k, k + 2, k + 1, k + 1, k + 2, k + 3])); }
    }
    const inner = p.length / 3; // the wall behind the wheel
    for (let i = 0; i <= steps; i++) { p.push(p[i * 6], p[i * 6 + 1], p[i * 6 + 2]); n.push(side * 127, 0, 0); }
    p.push(side * 0.5, radius - 0.1, z); n.push(side * 127, 0, 0);
    for (let i = 0; i < steps; i++) t.push(...(side > 0 ? [inner + steps + 1, inner + i + 1, inner + i] : [inner + steps + 1, inner + i, inner + i + 1]));
    const count = p.length / 3;
    out.push(geometry({ p: Float32Array.from(p), n: Int8Array.from(n), m: new Uint8Array(count).fill(MAT.trim), a: new Uint8Array(count).fill(40), t: Uint16Array.from(t) }));
  }
  return out;
}

/** What shows through the windows: floor, walls and dash in the dark, and four seats. */
function inside(id: HeroId, level: number): THREE.BufferGeometry[] {
  const out = [slab(1.5, 0.03, 2.5, 0, 0.17, -0.2, MAT.leather, 0.15), slab(1.5, 0.3, 0.45, 0, 0.72, 0.78, MAT.leather, 0.5), slab(0.24, 0.3, 1.2, 0, 0.36, -0.1, MAT.trim, 0.3), slab(1.45, 0.5, 0.06, 0, 0.5, -1.42, MAT.leather, 0.3)];
  for (const s of [-1, 1]) out.push(slab(0.05, 0.6, 2.6, s * 0.76, 0.48, -0.25, MAT.leather, 0.35));
  const wheel = heroSteering(id).rim.clone().applyMatrix4(new THREE.Matrix4().makeRotationX(-0.42).scale(new THREE.Vector3(0.18, 0.18, 0.18)).setPosition(0.37, 0.78, 0.36));
  if (level < 2) out.push(wheel);
  for (const [x, y, z] of SEAT_HIP_POINTS) out.push(heroSeat(id, level < 2 ? 1 : 2).clone().translate(x, y + BODY_ORIGIN_HEIGHT, z));
  return out;
}

/** Without the loose bits: only pieces that hang together and are longer than half a metre. */
function largest(r: Raw): Raw {
  const at = new Map<string, number>(), of = new Int32Array(r.m.length), up: number[] = [];
  const root = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < r.m.length; i++) { const k = `${Math.round(r.p[i * 3] * 500)} ${Math.round(r.p[i * 3 + 1] * 500)} ${Math.round(r.p[i * 3 + 2] * 500)}`; let n = at.get(k); if (n === undefined) { at.set(k, (n = up.length)); up.push(n); } of[i] = n; }
  for (let i = 0; i < r.t.length; i += 3) { up[root(of[r.t[i + 1]])] = root(of[r.t[i]]); up[root(of[r.t[i + 2]])] = root(of[r.t[i]]); }
  const size = new Map<number, number>();
  for (let i = 0; i < r.t.length; i += 3) { const k = root(of[r.t[i]]), [a, b, c] = [r.t[i] * 3, r.t[i + 1] * 3, r.t[i + 2] * 3], p = r.p; const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2]; size.set(k, (size.get(k) ?? 0) + Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2); }
  const most = Math.max(...size.values()), t: number[] = [];
  for (let i = 0; i < r.t.length; i += 3) if (size.get(root(of[r.t[i]]))! > most * 0.12) t.push(r.t[i], r.t[i + 1], r.t[i + 2]);
  return { ...r, t: Uint16Array.from(t) };
}

/** Pillars and roof, as seen from inside: grey cloth. */
export function heroShell(id: HeroId): THREE.BufferGeometry {
  return once(`shell ${id}`, () => {
    const g = geometry(largest(unpack(HERO_CARS[id].shell))), c = g.getAttribute('color'), f = g.getAttribute('finish');
    for (let i = 0; i < c.count; i++) { c.setXYZ(i, 0.04, 0.041, 0.045); f.setZ(i, 0.08); }
    return g;
  });
}

export interface HeroBody {
  /** Body with the inside, without glass and wheels. */
  body: THREE.BufferGeometry;
  /** What the driver sees of the body over the dash: its front end (the door mirrors are the cabin's: cabinKit.ts). */
  hood: THREE.BufferGeometry;
  /** All windows, and the windscreen alone (with `uv`: 0..1 across toward the driver's side, 0..1 up). */
  glass: THREE.BufferGeometry;
  screen: THREE.BufferGeometry;
  /** The windows without the windscreen. */
  windows: THREE.BufferGeometry;
  /** Corners of the windscreen: bottom right, bottom left, top left, top right (as seen from the driver's seat). */
  windscreen: THREE.Vector3[];
}

/** uv over the windscreen: across it at each height, and up along it. */
function screenUv(g: THREE.BufferGeometry): THREE.Vector3[] {
  const p = g.getAttribute('position'), rows = 24, half = new Float32Array(rows).fill(0);
  let z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < p.count; i++) { z0 = Math.min(z0, p.getZ(i)); z1 = Math.max(z1, p.getZ(i)); }
  const row = (z: number) => Math.min(rows - 1, Math.max(0, Math.floor(((z1 - z) / (z1 - z0)) * rows)));
  let lowY = Infinity, highY = -Infinity;
  for (let i = 0; i < p.count; i++) { const k = row(p.getZ(i)); half[k] = Math.max(half[k], Math.abs(p.getX(i))); lowY = Math.min(lowY, p.getY(i)); highY = Math.max(highY, p.getY(i)); }
  const wide = Math.max(...half), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = 0.5 + p.getX(i) / (2 * wide); uv[i * 2 + 1] = (z1 - p.getZ(i)) / (z1 - z0); }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // Its lower edge is bent: the corners stand where it is widest.
  const top = Math.max(half[rows - 2], half[rows - 1]) || wide, at = half.indexOf(wide), low = z1 - ((at + 0.5) / rows) * (z1 - z0) * 0.5;
  return [new THREE.Vector3(-wide * 0.94, lowY, low), new THREE.Vector3(wide * 0.94, lowY, low), new THREE.Vector3(top, highY, z0), new THREE.Vector3(-top, highY, z0)];
}

/** The door mirrors stand out from the body. */
const ofMirror = (x: number, y: number, z: number): boolean => Math.abs(x) > 0.93 && y > 0.8 && z > 0;
/** The middle of the left one. */
export function heroMirror(id: HeroId): THREE.Vector3 {
  const m = part(unpack(packed(id, 'body', 1)), (_, x, y, z) => x > 0 && ofMirror(x, y, z)), at = new THREE.Box3().setFromArray(m.p);
  return at.isEmpty() ? new THREE.Vector3(1, 0.95, 0.6) : at.getCenter(new THREE.Vector3());
}

/**
 * The front of the car as one smooth sheet: the highest paint over each place between `from` and the nose, below `cap`. The
 * driver looks at it from a hand's breadth away, where the real one with its cuts for wipers and mirrors looks torn.
 */
function bonnet(r: Raw, from: number, cap: number): Raw {
  const nx = 61, nz = 49, x0 = -0.96, dx = 1.92 / (nx - 1), dz = (2.2 - from) / (nz - 1); let h = new Float32Array(nx * nz).fill(NaN);
  for (let i = 0; i < r.t.length; i += 3) {
    const [a, b, c] = [r.t[i] * 3, r.t[i + 1] * 3, r.t[i + 2] * 3], p = r.p, up = Math.max(p[a + 1], p[b + 1], p[c + 1]);
    if (r.m[r.t[i]] !== MAT.paint || up > cap || up < 0.55) continue;
    const den = (p[b + 2] - p[c + 2]) * (p[a] - p[c]) + (p[c] - p[b]) * (p[a + 2] - p[c + 2]); if (Math.abs(den) < 1e-7) continue;
    const lox = Math.max(0, Math.ceil((Math.min(p[a], p[b], p[c]) - x0) / dx)), hix = Math.min(nx - 1, Math.floor((Math.max(p[a], p[b], p[c]) - x0) / dx)), loz = Math.max(0, Math.ceil((Math.min(p[a + 2], p[b + 2], p[c + 2]) - from) / dz)), hiz = Math.min(nz - 1, Math.floor((Math.max(p[a + 2], p[b + 2], p[c + 2]) - from) / dz));
    for (let k = loz; k <= hiz; k++) for (let j = lox; j <= hix; j++) {
      const x = x0 + j * dx, z = from + k * dz, u = ((p[b + 2] - p[c + 2]) * (x - p[c]) + (p[c] - p[b]) * (z - p[c + 2])) / den, v = ((p[c + 2] - p[a + 2]) * (x - p[c]) + (p[a] - p[c]) * (z - p[c + 2])) / den;
      if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
      const y = u * p[a + 1] + v * p[b + 1] + (1 - u - v) * p[c + 1], q = k * nx + j; if (!(h[q] >= y)) h[q] = y;
    }
  }
  // Gaps between the panels: across from side to side; then along, where a row is missing.
  const fill = (start: number, step: number, n: number, most: number): void => { let last = -1; for (let i = 0; i < n; i++) { const q = start + i * step; if (Number.isNaN(h[q])) continue; if (last >= 0 && i - last > 1 && i - last <= most) for (let j = last + 1; j < i; j++) h[start + j * step] = h[start + last * step] + ((h[q] - h[start + last * step]) * (j - last)) / (i - last); last = i; } };
  for (let k = 0; k < nz; k++) fill(k * nx, 1, nx, nx);
  for (let j = 0; j < nx; j++) fill(j, nx, nz, 12);
  for (let pass = 0; pass < 3; pass++) { const s = h.slice(); for (let k = 0; k < nz; k++) for (let j = 0; j < nx; j++) { const q = k * nx + j; if (Number.isNaN(h[q])) continue; let sum = h[q] * 2, n = 2; for (const [dj, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const J = j + dj, K = k + dk; if (J < 0 || K < 0 || J >= nx || K >= nz || Number.isNaN(h[K * nx + J])) continue; sum += h[K * nx + J]; n++; } s[q] = sum / n; } h = s; }
  const at = new Int32Array(nx * nz).fill(-1), P: number[] = [], N: number[] = [], T: number[] = [];
  for (let k = 0; k < nz; k++) for (let j = 0; j < nx; j++) {
    const q = k * nx + j; if (Number.isNaN(h[q])) continue;
    const near = (J: number, K: number) => (J < 0 || K < 0 || J >= nx || K >= nz || Number.isNaN(h[K * nx + J]) ? h[q] : h[K * nx + J]), gx = -(near(j + 1, k) - near(j - 1, k)) / (2 * dx), gz = -(near(j, k + 1) - near(j, k - 1)) / (2 * dz), l = 127 / Math.hypot(gx, 1, gz);
    at[q] = P.length / 3; P.push(x0 + j * dx, h[q], from + k * dz); N.push(gx * l, l, gz * l);
  }
  for (let k = 0; k + 1 < nz; k++) for (let j = 0; j + 1 < nx; j++) { const [a, b, c, d] = [at[k * nx + j], at[k * nx + j + 1], at[(k + 1) * nx + j], at[(k + 1) * nx + j + 1]]; if (a < 0 || b < 0 || c < 0 || d < 0) continue; T.push(a, c, b, b, c, d); }
  return { p: Float32Array.from(P), n: Int8Array.from(N, Math.round), m: new Uint8Array(P.length / 3).fill(MAT.paint), a: new Uint8Array(P.length / 3).fill(235), t: Uint16Array.from(T) };
}

export function heroBody(id: HeroId, wanted: number): HeroBody {
  const level = drawable(wanted);
  return once(`body ${id} ${level}`, () => {
    const raw = unpack(packed(id, 'body', level)), panes = unpack(packed(id, 'glass', level)), leather = UPHOLSTERY[id];
    const screen = geometry(part(panes, (m) => m === MAT.screen)), windscreen = screenUv(screen), base = windscreen[0].z - 0.45;
    const hood = geometry(bonnet(raw, base - 0.2, windscreen[0].y + 0.05));
    const body = join([geometry(raw, leather), ...arches(id), ...inside(id, level)]), glass = geometry(panes), windows = geometry(part(panes, (m) => m !== MAT.screen));
    glass.computeBoundingSphere(); screen.computeBoundingSphere(); hood.computeBoundingSphere();
    return { body, hood, glass, screen, windows, windscreen };
  });
}

/** The whole car in one mesh with dark windows, for traffic (2: near, 3: far) and faded wrecks, at `size` (length, width, roof). The wheels know their axle, so the shader can turn them. */
export function heroWhole(id: HeroId, level: number, size?: { length: number; width: number; height: number }, turning = true): THREE.BufferGeometry {
  return once(`whole ${id} ${level} ${size ? `${size.length} ${size.width} ${size.height}` : ''} ${turning}`, () => {
    const parts = [geometry(unpack(packed(id, 'body', level))), geometry(unpack(packed(id, 'glass', level)))], w = HERO_WHEEL[id];
    const k = size ? new THREE.Matrix4().makeScale(size.width / 1.8, size.height, size.length / 4.4) : new THREE.Matrix4();
    for (const g of parts) g.applyMatrix4(k);
    const kz = size ? size.length / 4.4 : 1, kx = size ? size.width / 1.8 : 1, r = w.radius * (size ? size.height : 1);
    for (const z of [1.36 * kz, -1.36 * kz]) for (const s of [1, -1]) {
      const g = heroWheel(id, level).clone();
      if (size) g.applyMatrix4(new THREE.Matrix4().makeScale(1, size.height, size.height));
      if (s < 0) g.rotateY(Math.PI);
      g.translate(s * w.x * kx, r, z);
      { const a = g.getAttribute('axle'); for (let i = 0; i < a.count; i++) if (turning && a.getZ(i) >= 0) a.setXYZ(i, r, z, 1 / r); else a.setXYZ(i, 0, 0, 0); }
      parts.push(g);
    }
    return join(parts);
  });
}

/** A player's wrecked car in one mesh: with its inside, dark side windows, and nothing where the windscreen was (glass.ts draws what is left of it). */
export function heroWreck(id: HeroId): THREE.BufferGeometry {
  return once(`wreck ${id}`, () => {
    const h = heroBody(id, 1), w = HERO_WHEEL[id], parts = [h.body.clone(), h.windows.clone()];
    for (const z of [1.36, -1.36]) for (const s of [1, -1]) { const g = heroWheel(id, 1).clone(); (g.getAttribute('axle').array as Float32Array).fill(0); if (s < 0) g.rotateY(Math.PI); parts.push(g.translate(s * w.x, w.radius, z)); }
    return join(parts);
  });
}

export interface HeroLamps {
  headX: number; headY: number; headZ: number; tailX: number; tailY: number; tailZ: number;
  /** Where the indicators are: this much further out than the lamps, and how far ahead and behind there (left out: as far as the lamps). */
  headSideZ?: number; tailSideZ?: number;
  /** The brake light in the middle. */
  thirdZ?: number;
}
export const INDICATOR_OUT = { head: 0.12, tail: 0.08 } as const;
/** Where the lines of light in a tail lamp are, seen from behind: the box round those of the left lamp. */
function tailBox(id: HeroId): { lo: number[]; hi: number[] } {
  return once(`tail ${id}`, () => {
    const r = unpack(packed(id, 'body', 1)), lo = [9, 9, 9], hi = [-9, -9, -9];
    for (let i = 0; i < r.m.length; i++) { if (r.m[i] !== MAT.led || r.p[i * 3] < 0.3 || r.p[i * 3 + 1] < 0.6) continue; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], r.p[i * 3 + k]); hi[k] = Math.max(hi[k], r.p[i * 3 + k]); } }
    return lo[0] < 9 ? { lo, hi } : HERO_CARS[id].lamps.tail;
  });
}
export function heroLamps(id: HeroId, size?: { length: number; width: number; height: number }): HeroLamps {
  const head = HERO_CARS[id].lamps.head, tail = tailBox(id), kx = size ? size.width / 1.8 : 1, ky = size ? size.height : 1, kz = size ? size.length / 4.4 : 1, mid = (b: { lo: number[]; hi: number[] }, k: number) => (b.lo[k] + b.hi[k]) / 2;
  const headX = Math.max(0.52, mid(head, 0)), headY = mid(head, 1), tailX = Math.max(0.55, tail.hi[0] - 0.08), tailY = mid(tail, 1);
  const z = once(`lamps ${id}`, () => {
    // On the bodywork. Some lamps lie in a hollow of it: there on the line across the hollow.
    const r = unpack(packed(id, 'body', 1)), on = (dir: number, x: number, y: number): number => {
      const [at, below, above] = skin(r.p, r.t, dir, [[x, y], [x, y - 0.04], [x, y + 0.04]]).map((v) => v * dir);
      return dir * Math.max(at, (below + above) / 2);
    };
    return [on(1, headX, headY), on(1, headX + INDICATOR_OUT.head, headY), on(-1, tailX, tailY), on(-1, tailX + INDICATOR_OUT.tail, tailY), on(-1, 0.05, tailY)];
  });
  return {
    headX: headX * kx, headY: headY * ky, headZ: z[0] * kz, tailX: tailX * kx, tailY: tailY * ky, tailZ: z[2] * kz,
    headSideZ: z[1] * kz, tailSideZ: z[3] * kz, thirdZ: z[4] * kz,
  };
}
