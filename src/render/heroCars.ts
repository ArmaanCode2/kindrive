// Meshes with the attributes of the paint shader, and the detailed cars of the traffic (P7C), made from models/heroData.ts. Places
// and sizes are already the game's (y = 0: the road, +Z ahead, +X left). They come in levels of detail: 1 for the few right
// beside you, 2 near, 3 far. Every point knows its material; what a material looks like stands here, how it is lit in
// worldShading.ts (attributes `surface` and `finish`). Built once at load, shared by everyone who draws that car. The cars of
// the players: playerModels.ts.
import * as THREE from 'three';
import { HERO_CARS, HERO_WHEELS, type PackedPart } from './models/heroData';
import { OWN_LOOKS, type Box, type Raw } from './models/pack';
import { skin } from './skin';
import { codeOf, wovenOf } from './skins';
import { tyre, well } from './tyres';

export type HeroId = 'hatchback' | 'sedan' | 'sports';

/** The numbers of tools/models/bakeHeroes.mjs and materials.mjs. */
export const MAT = { paint: 0, accent: 1, trim: 2, black: 3, chrome: 4, glass: 5, lens: 6, head: 7, tail: 8, rubber: 9, rim: 10, darkRim: 11, disc: 12, caliper: 13, leather: 14, colour: 15, amber: 16, plate: 17, tread: 18, screen: 19, led: 20 } as const;

export interface Look { color: number; /** Clear coat, headlamp, tail lamp, share of the car's own colour. */ surface: readonly number[]; metal: number; rough: number; /** Its picture, the mean colour of that, and whether it stands still in a wheel (models/pack.ts). */ mark?: readonly number[]; tone?: number; still?: boolean }
const dull = (color: number, coat: number, metal = 0, rough = 0.7): Look => ({ color, surface: [coat, 0, 0, 0], metal, rough });
const LOOKS: readonly Look[] = [
  { color: 0xffffff, surface: [1, 0, 0, 1], metal: 0.62, rough: 0.5 }, // paint
  dull(0x1b1e22, 0.9, 0.5, 0.35), dull(0x0c0d0f, 0.1), dull(0x050607, 0.95, 0, 0.2), dull(0xc4c9d0, 0, 1, 0.1), dull(0x0a0e13, 1, 0, 0.1), dull(0x262b30, 1, 0, 0.1),
  { color: 0xdfe5ea, surface: [0.9, 1, 0, 0], metal: 0.6, rough: 0.2 }, { color: 0x6e0a08, surface: [0.95, 0, 0.3, 0], metal: 0, rough: 0.2 },
  dull(0x28282a, 0.5, 0, 0.72), dull(0xb4b9c1, 0.35, 0.9, 0.24), dull(0x2c3036, 0.5, 0.7, 0.32), dull(0x85898f, 0, 0.9, 0.45), dull(0x9c120d, 0.7), dull(0x17181b, 0.12, 0, 0.6), dull(0x5e1410, 0.12, 0, 0.6), dull(0xb8620a, 0.95), dull(0xd9d8d0, 0.3), dull(0x222224, 0.3, 0, 0.9), dull(0x0a0e13, 1, 0, 0.1),
  { color: 0xd8180e, surface: [0.6, 0, 1, 0], metal: 0, rough: 0.2 }, // a line of light in a tail lamp
];
function bytes(b64: string): ArrayBuffer {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

/** One part of a car or its wheel at a level (1 to 3). */
function packed(id: HeroId, what: 'body' | 'glass' | 'wheel', level: number): PackedPart {
  const all = what === 'wheel' ? HERO_WHEELS[id] : HERO_CARS[id][what];
  return all[Math.min(Math.max(1, level), all.length - 1)]!;
}

export type { Raw };
function unpack(q: PackedPart): Raw {
  return { p: Float32Array.from(new Int16Array(bytes(q.p)), (x) => x / 10000), n: new Int8Array(bytes(q.n)), m: new Uint8Array(bytes(q.m)), a: new Uint8Array(bytes(q.a)), t: new Uint16Array(bytes(q.t)) };
}

/** Only the triangles `keep` wants (asked with the material and the middle of each, and how much it faces up), and only the points they use. */
export function part(r: Raw, keep: (mat: number, x: number, y: number, z: number, up: number) => boolean): Raw {
  const map = new Int32Array(r.m.length).fill(-1), used: number[] = [], t: number[] = [];
  for (let i = 0; i < r.t.length; i += 3) {
    const [a, b, c] = [r.t[i], r.t[i + 1], r.t[i + 2]], mid = (k: number) => (r.p[a * 3 + k] + r.p[b * 3 + k] + r.p[c * 3 + k]) / 3;
    if (!keep(r.m[a], mid(0), mid(1), mid(2), (r.n[a * 3 + 1] + r.n[b * 3 + 1] + r.n[c * 3 + 1]) / 381)) continue;
    for (const v of [a, b, c]) { if (map[v] < 0) { map[v] = used.length; used.push(v); } t.push(map[v]); }
  }
  const out: Raw = { p: new Float32Array(used.length * 3), n: new Int8Array(used.length * 3), m: new Uint8Array(used.length), a: new Uint8Array(used.length), t: used.length > 65535 ? Uint32Array.from(t) : Uint16Array.from(t), ...(r.s ? { s: new Float32Array(used.length * 2) } : {}) };
  used.forEach((v, i) => { for (let k = 0; k < 3; k++) { out.p[i * 3 + k] = r.p[v * 3 + k]; out.n[i * 3 + k] = r.n[v * 3 + k]; } out.m[i] = r.m[v]; out.a[i] = r.a[v]; if (r.s) { out.s![i * 2] = r.s[v * 2]; out.s![i * 2 + 1] = r.s[v * 2 + 1]; } });
  return out;
}

/** A mesh with the attributes of the paint shader. `own`: the materials from OWN_LOOKS (models/pack.ts) on. */
export function geometry(r: Raw, own: readonly Look[] = []): THREE.BufferGeometry {
  const n = r.m.length, nor = new Int8Array(n * 4), col = new Float32Array(n * 3), sur = new Uint8Array(n * 4), fin = new Uint8Array(n * 4), looks: Look[] = [...LOOKS];
  own.forEach((l, i) => { looks[OWN_LOOKS + i] = l; });
  const c = looks.map((l) => new THREE.Color(l.color)); // (with holes, as looks has)
  for (let i = 0; i < n; i++) {
    const l = looks[r.m[i]], k = c[r.m[i]], open = r.a[i] / 255, lit = r.m[i] === MAT.head || r.m[i] === MAT.tail || r.m[i] === MAT.led || l.surface[1] > 0 || l.surface[2] > 0 ? 1 : 0.3 + 0.7 * open;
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
  if (r.s) {
    // (Which picture, for each point: only cars that have some, and the shaders of all others do not ask for it.)
    const { at } = wovenOf(own), code = own.map((l, i) => codeOf(l, at[i])), on = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { on[i * 3] = r.s[i * 2]; on[i * 3 + 1] = r.s[i * 2 + 1]; on[i * 3 + 2] = r.m[i] >= OWN_LOOKS ? code[r.m[i] - OWN_LOOKS] ?? 0 : 0; }
    g.setAttribute('skin', new THREE.BufferAttribute(on, 3));
  }
  g.setIndex(new THREE.BufferAttribute(r.t, 1));
  return g;
}

/** Put indexed geometries with the attributes above into one. */
export function join(parts: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry(), points = parts.reduce((s, g) => s + g.getAttribute('position').count, 0);
  // (What only some of them have, places on a picture, is nothing at the others: what the game makes itself, tyres and linings, has none.)
  const names = new Set(Object.keys(parts[0].attributes)); for (const g of parts) if (g.getAttribute('skin')) names.add('skin');
  for (const name of names) {
    const first = (parts.find((g) => g.getAttribute(name)) ?? parts[0]).getAttribute(name) as THREE.BufferAttribute, arr = new (first.array.constructor as new (n: number) => Float32Array)(points * first.itemSize);
    let off = 0;
    for (const g of parts) { const a = g.getAttribute(name)?.array as Float32Array | undefined; if (a) arr.set(a, off); off += g.getAttribute('position').count * first.itemSize; }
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
export function slab(w: number, h: number, d: number, x: number, y: number, z: number, mat: number, open = 0.6): THREE.BufferGeometry {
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
export const bright = (mat: number): number => { const c = new THREE.Color(LOOKS[mat].color); return Math.min(1, Math.max(c.r, c.g, c.b) * 1.9); };

/** One wheel around its middle, its outside toward +X. What does not turn with it (the caliper) has `axle` z -1. */
export function heroWheel(id: HeroId, level: number): THREE.BufferGeometry {
  return once(`wheel ${id} ${level}`, () => {
    const w = HERO_WHEEL[id], raw = unpack(packed(id, 'wheel', level)), rim = geometry(raw), a = rim.getAttribute('axle');
    rim.applyMatrix4(new THREE.Matrix4().makeScale(w.width / 0.6, w.radius, w.radius));
    for (let i = 0; i < a.count; i++) if (raw.m[i] === MAT.caliper) a.setZ(i, -1);
    return join([rim, geometry(tyre(w, level)), ...(level < 3 ? [geometry(well(w, level))] : [])]);
  });
}

/** uv over the windscreen: across it at each height, and up along it. */
export function screenUv(g: THREE.BufferGeometry): THREE.Vector3[] {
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

/** The whole car in one mesh with dark windows, for traffic (2: near, 3: far), at `size` (length, width, roof). The wheels know their axle, so the shader can turn them. */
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

export interface HeroLamps {
  headX: number; headY: number; headZ: number; tailX: number; tailY: number; tailZ: number;
  /** Where the indicators are: this much further out than the lamps, and how far ahead and behind there (left out: as far as the lamps). */
  headSideZ?: number; tailSideZ?: number;
  /** Where they are across and up, if a car says so. */
  headSideX?: number; headSideY?: number; tailSideX?: number; tailSideY?: number;
  /** The brake light in the middle. */
  thirdZ?: number;
}
type LampAt = readonly [x: number, y: number];
export interface LampPlaces { head: LampAt; tail: LampAt; headSide: LampAt; tailSide: LampAt }
export const INDICATOR_OUT = { head: 0.12, tail: 0.08 } as const;
/** Where the lines of light in a tail lamp are, seen from behind: the box round those of the left lamp. */
function tailBox(id: HeroId): { lo: number[]; hi: number[] } {
  return once(`tail ${id}`, () => {
    const r = unpack(packed(id, 'body', 1)), lo = [9, 9, 9], hi = [-9, -9, -9];
    for (let i = 0; i < r.m.length; i++) { if (r.m[i] !== MAT.led || r.p[i * 3] < 0.3 || r.p[i * 3 + 1] < 0.6) continue; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], r.p[i * 3 + k]); hi[k] = Math.max(hi[k], r.p[i * 3 + k]); } }
    return lo[0] < 9 ? { lo, hi } : HERO_CARS[id].lamps.tail;
  });
}
/** The lamps from the boxes round the left ones (or where `own` says), on the bodywork `p` (points), `t` (corners). Some lamps lie in a hollow of it: there on the line across the hollow. */
export function lampsAt(box: { head: Box; tail: Box }, p: Float32Array, t: Raw['t'], own: Partial<LampPlaces> = {}): HeroLamps & { headSideZ: number; tailSideZ: number; thirdZ: number } {
  const mid = (b: Box, k: number): number => (b.lo[k] + b.hi[k]) / 2;
  const head: LampAt = own.head ?? [Math.max(0.52, mid(box.head, 0)), mid(box.head, 1)], tail: LampAt = own.tail ?? [Math.max(0.55, box.tail.hi[0] - 0.08), mid(box.tail, 1)];
  const headSide: LampAt = own.headSide ?? [head[0] + INDICATOR_OUT.head, head[1]], tailSide: LampAt = own.tailSide ?? [tail[0] + INDICATOR_OUT.tail, tail[1]];
  const on = (dir: number, x: number, y: number): number => { const [at, below, above] = skin(p, t, dir, [[x, y], [x, y - 0.04], [x, y + 0.04]]).map((v) => v * dir); return dir * Math.max(at, (below + above) / 2); };
  return {
    headX: head[0], headY: head[1], headZ: on(1, ...head), headSideX: headSide[0], headSideY: headSide[1], headSideZ: on(1, ...headSide),
    tailX: tail[0], tailY: tail[1], tailZ: on(-1, ...tail), tailSideX: tailSide[0], tailSideY: tailSide[1], tailSideZ: on(-1, ...tailSide), thirdZ: on(-1, 0.05, tail[1]),
  };
}
export function heroLamps(id: HeroId, size: { length: number; width: number; height: number }): HeroLamps {
  const l = once(`lamps ${id}`, () => { const r = unpack(packed(id, 'body', 1)); return lampsAt({ head: HERO_CARS[id].lamps.head, tail: tailBox(id) }, r.p, r.t); }), kx = size.width / 1.8, ky = size.height, kz = size.length / 4.4;
  return { headX: l.headX * kx, headY: l.headY * ky, headZ: l.headZ * kz, tailX: l.tailX * kx, tailY: l.tailY * ky, tailZ: l.tailZ * kz, headSideZ: l.headSideZ * kz, tailSideZ: l.tailSideZ * kz, thirdZ: l.thirdZ * kz };
}
