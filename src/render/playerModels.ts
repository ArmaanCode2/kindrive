// The cars players can choose, made from the models in models/<id>*.ts. Places and sizes are already the game's (y = 0: the road,
// +Z ahead, +X left). Levels of detail: 0 for High, 1 for Medium, 2 for Low and from some way off, 3 for far away. Levels 2 and 3
// of a car are one file: that of the car one has chosen loads with the menu, the others come behind it (Game.otherCars). Levels 1
// and 0 are files of their own, too, that come when somebody has that car, and until then level 2 stands in. Until a car is here at
// all another one stands in for it (shownAs). How a material looks and is lit: heroCars.ts and worldShading.ts.
import * as THREE from 'three';
import { CAR_IDS, CARS, type CarId } from '../vehicle/cars';
import { ORIGIN, SHAPES, type WheelShape } from '../vehicle/shapes';
import type { LampRows, ThirdLight } from './carModel';
import type { Stand } from './groundShadows';
import { bright, geometry, join, lampsAt, MAT, part, screenUv, slab, type HeroLamps, type LampPlaces, type Look } from './heroCars';
import { indicatorPlaces, indicatorShape, indicatorsOf, type IndicatorShape } from './indicators';
import { OWN_LOOKS, unpackMesh, type CarPack, type CarParts, type Raw } from './models/pack';
import { hasSkin, isPictured, loadSkin, skinFits } from './skins';
import { blurredRim, tyre, well } from './tyres';

export type Level = 0 | 1 | 2 | 3;
/** What is here of levels 2 and 3, with what holds for every level: lamps, rims, steering wheel. */
const packs: Partial<Record<CarId, CarPack>> = {};
type Parts = () => Promise<{ PARTS: CarParts }>;
/** The files of levels 0 and 1, and that of 2 and 3. */
const FILES: Readonly<Record<CarId, readonly [Parts, Parts, () => Promise<{ PACK: CarPack }>]>> = {
  swift: [() => import('./models/swiftFine'), () => import('./models/swiftMid'), () => import('./models/swift')],
  fortuner: [() => import('./models/fortunerFine'), () => import('./models/fortunerMid'), () => import('./models/fortuner')],
  brz: [() => import('./models/brzFine'), () => import('./models/brzMid'), () => import('./models/brz')],
  porsche: [() => import('./models/porscheFine'), () => import('./models/porscheMid'), () => import('./models/porsche')],
  m8: [() => import('./models/m8Fine'), () => import('./models/m8Mid'), () => import('./models/m8')],
  scorpio: [() => import('./models/scorpioFine'), () => import('./models/scorpioMid'), () => import('./models/scorpio')],
  alto: [() => import('./models/altoFine'), () => import('./models/altoMid'), () => import('./models/alto')],
  wrangler: [() => import('./models/wranglerFine'), () => import('./models/wranglerMid'), () => import('./models/wrangler')],
  nano: [() => import('./models/nanoFine'), () => import('./models/nanoMid'), () => import('./models/nano')],
  ferrari: [() => import('./models/ferrariFine'), () => import('./models/ferrariMid'), () => import('./models/ferrari')],
  m4: [() => import('./models/m4Fine'), () => import('./models/m4Mid'), () => import('./models/m4')],
  amg: [() => import('./models/amgFine'), () => import('./models/amgMid'), () => import('./models/amg')],
};
/** The simple file of a car, which came another way (carMaker.ts). */
export function takePack(id: CarId, pack: CarPack): void { packs[id] ??= pack; }
export function packOf(id: CarId): CarPack {
  const p = packs[id];
  if (!p) throw new Error(`the model of the ${id} is not here (loadCar)`);
  return p;
}

const cache = new Map<string, unknown>();
function once<T>(key: string, make: () => T): T {
  let v = cache.get(key) as T | undefined;
  if (v === undefined) cache.set(key, (v = make()));
  return v;
}

const loaded = new Map<string, CarParts>(), coming = new Map<string, Promise<void>>();
/** Where a car at a level stands in a list. (Asked in every picture: no text is made for it.) */
const place = (id: CarId, level: Level): number => CAR_IDS.indexOf(id) * 4 + level;
const here: boolean[] = [], ready: boolean[] = [];
/** Has the file of this level of this car come? */
export const hasCar = (id: CarId, level: Level): boolean => (level >= 2 ? packs[id] !== undefined : here[place(id, level)] === true);
/** Which cars may be drawn, one bit each (their place in CAR_IDS): all that belongs to them is made. */
let shown = 0;
export const isShown = (id: CarId): boolean => (shown >> CAR_IDS.indexOf(id) & 1) === 1;
/** The pictures of a car that has any (skins/), as fine as the quality level wants them. Nothing to do for the others. */
export const bringSkin = (renderer: THREE.WebGLRenderer, id: CarId, level: number): Promise<void> => { const p = packOf(id); return isPictured(id) && p.pictures ? loadSkin(renderer, id, p.pictures, p.looks as readonly Look[], level === 0, level < 2) : Promise.resolve(); };
/** Has it them as that level wants them? */
export const skinIsAt = (id: CarId, level: number): boolean => skinFits(id, level === 0, level < 2);
export { hasSkin, isPictured };
/** From now on this car is drawn as itself. Its simple file has to be here. */
export function showCar(id: CarId): void {
  packOf(id);
  shown |= 1 << CAR_IDS.indexOf(id);
}
/** The car to draw where `id` is meant: itself, or while it is on its way another one of its kind, or else any that is here. */
export function shownAs(id: CarId): CarId {
  if (isShown(id)) return id;
  let any: CarId | null = null;
  for (let i = 0; i < CAR_IDS.length; i++) {
    const other = CAR_IDS[i];
    if (!isShown(other)) continue;
    if (CARS[other].category === CARS[id].category) return other;
    any ??= other;
  }
  return any ?? id;
}
/** The car whose model is given out for `id`: every way in here goes through it, so nothing is ever kept under the wrong name. */
export const known = (id: CarId): CarId => (packs[id] ? id : shownAs(id));
/** The level to draw a car at when `wanted` is asked for: only one whose meshes are all made (`steps`), or the picture would stand still while they are. */
export const readyLevel = (id: CarId, wanted: number): Level => (wanted >= 2 || ready[place(id, Math.max(0, wanted) as Level)] === true ? Math.min(3, Math.max(0, wanted)) as Level : 2);
/** Fetch a level (0, 1, or 2 with 3). Asked twice, it is fetched once; if it fails, it may be asked for again. */
export function loadCar(id: CarId, level: 0 | 1 | 2): Promise<void> {
  const key = `${id} ${level}`;
  if (hasCar(id, level)) return Promise.resolve();
  let p = coming.get(key);
  if (!p) {
    p = (level === 2 ? FILES[id][2]().then((m) => { packs[id] = m.PACK; }) : FILES[id][level]().then((m) => { loaded.set(key, m.PARTS); here[place(id, level)] = true; })).finally(() => coming.delete(key));
    coming.set(key, p);
  }
  return p;
}
/** All that was made of a car at a level, for a page that did not make it itself (carMaker.ts). The unpacked meshes stay here: `whole` and the others have all of them. */
export const madeOf = (id: CarId, level: Level): [string, unknown][] => [...cache].filter(([key]) => { const [what, car, of] = key.split(' '); return what !== 'raw' && car === id && of === String(level); });
/** The other side of it: from now on this level is here and ready, as if its file had come and its `steps` were done. */
export function takeMade(id: CarId, level: 0 | 1, made: readonly (readonly [string, unknown])[]): void {
  for (const [key, v] of made) if (!cache.has(key)) cache.set(key, v);
  here[place(id, level)] = ready[place(id, level)] = true;
}
/** The level that can be drawn when `wanted` is asked for. */
export const drawable = (id: CarId, wanted: number): Level => { const l = Math.min(3, Math.max(0, wanted)) as Level; return l >= 2 || hasCar(id, l) ? l : 2; };

/** One part of a car at a level that is here; null: the car has no such part. */
function raw(id: CarId, what: keyof CarParts, level: Level): Raw | null {
  return once(`raw ${id} ${what} ${level}`, () => {
    // (A level that was made elsewhere has no file here: nobody should ask for more of it, and if somebody does, the simple one does.)
    const pack = packOf(id), q = (level === 3 ? pack.far : level === 2 ? pack.low : loaded.get(`${id} ${level}`) ?? pack.low)[what];
    return { r: q ? unpackMesh(q) : null };
  }).r;
}
const LOOKS_OF = (id: CarId): readonly Look[] => packOf(id).looks as readonly Look[];
/** What a car's own materials (from OWN_LOOKS on) and the common ones look like. */
const drawn = (id: CarId, r: Raw): THREE.BufferGeometry => geometry(r, LOOKS_OF(id));
/** The same with places of its own, for what is moved or made another size afterwards: else the part itself would be, and whoever asks for it next gets it twice as moved. */
const movable = (id: CarId, r: Raw): THREE.BufferGeometry => drawn(id, { ...r, p: r.p.slice() });

// ------------------------------------------------------------------ wheels

/** How bright a material is, 0..1. */
const shine = (id: CarId) => (mat: number): number => (mat < OWN_LOOKS ? bright(mat) : ((c) => Math.min(1, Math.max(c.r, c.g, c.b) * 1.9))(new THREE.Color(packOf(id).looks[mat - OWN_LOOKS].tone ?? packOf(id).looks[mat - OWN_LOOKS].color)));
/** What does not turn with a wheel. */
const isStill = (id: CarId, mat: number): boolean => mat === MAT.caliper || (mat >= OWN_LOOKS && packOf(id).looks[mat - OWN_LOOKS].still === true);

/** Tyres whose wall toward the car is dark (tyres.ts). */
const INNER: Partial<Record<CarId, number>> = { wrangler: 0.3 };
/** Calipers in another colour than red. */
const CALIPERS: Partial<Record<CarId, number>> = { brz: 0x26282c, m8: 0x2a2c30, scorpio: 0xa01812, ferrari: 0xb8140e };

/**
 * One front wheel around its middle, its outside toward +X, with its tyre and the dark round it. `fast`: as seen at speed. What
 * does not turn with it (the caliper) has `axle` z -1. The rear ones are the same in their own size (rearWheel).
 */
export function playerWheel(car: CarId, wanted = 2, fast = false): THREE.BufferGeometry {
  const id = known(car), level = drawable(id, wanted);
  return once(`wheel ${id} ${level} ${fast}`, () => {
    const w: WheelShape = SHAPES[id].front, size = { radius: w.radius, width: w.width, rim: packOf(id).rim, inner: INNER[id] }, blur = fast && level < 3;
    // (Level 2 is seen from near by on Low: it blurs too.)
    const r = raw(id, 'wheel', level) ?? raw(id, 'wheel', 2)!, rim = blur ? fastRim(id, Math.max(1, level)) : movable(id, r), round = [64, 40, 28, 10][level];
    rim.applyMatrix4(new THREE.Matrix4().makeScale(w.width / 0.6, w.radius, w.radius));
    if (!blur) {
      const a = rim.getAttribute('axle'), c = rim.getAttribute('color'), own = CALIPERS[id], k = own === undefined ? null : new THREE.Color(own);
      for (let i = 0; i < a.count; i++) if (isStill(id, r.m[i])) { a.setZ(i, -1); if (k && r.m[i] === MAT.caliper) { const lit = 0.3 + 0.7 * r.a[i] / 255; c.setXYZ(i, k.r * lit, k.g * lit, k.b * lit); } }
    }
    if (packOf(id).tyre) return join(blur ? [rim, fastTyre(id, level).applyMatrix4(new THREE.Matrix4().makeScale(w.width / 0.6, w.radius, w.radius))] : [rim]);
    return join([rim, geometry(tyre(size, level, blur && level < 2, round)), ...(level < 3 ? [geometry(well(size, level, round))] : [])]);
  });
}
/** The rim as the eye sees it when it turns quickly: rings of more or less metal. */
function fastRim(id: CarId, wanted: number): THREE.BufferGeometry {
  const level = drawable(id, wanted), all = raw(id, 'wheel', level)!, { raw: q, share } = blurredRim(packOf(id).tyre ? part(all, (m, _x, y, z) => !isStill(id, m) && Math.hypot(y, z) < packOf(id).rim) : all, packOf(id).rim, Math.min(1, level), shine(id)), g = drawn(id, q), c = g.getAttribute('color'), f = g.getAttribute('finish'), ring = c.count / (share.length - 1), own = packOf(id).spokes;
  if (own) { // (in the metal of its own rim: that of which most of the wheel is)
    const many = new Map<number, number>(); let most = MAT.rim as number; for (const m of all.m) if (!isStill(id, m)) { const n = (many.get(m) ?? 0) + 1; many.set(m, n); if (n > (many.get(most) ?? 0)) most = m; }
    if (most >= OWN_LOOKS) { const l = packOf(id).looks[most - OWN_LOOKS], k = new THREE.Color(l.tone ?? l.color).multiplyScalar(1.6); for (let i = 0; i < c.count; i++) { c.setXYZ(i, k.r, k.g, k.b); f.setX(i, l.metal); } } // (lighter: polished edges catch the light, a dull dish does not)
  }
  if (own) for (let k = 0; k < share.length; k++) { const at = Math.min(own.length - 1, Math.max(0, (k / (share.length - 1)) * own.length - 0.5)), i = Math.floor(at); share[k] = own[i] + (own[Math.min(own.length - 1, i + 1)] - own[i]) * (at - i); }
  for (let i = 0; i < c.count; i++) { const k = Math.floor(i / ring), s = 0.06 + 0.9 * share[k + (i % 2)]; c.setXYZ(i, c.getX(i) * s, c.getY(i) * s, c.getZ(i) * s); f.setY(i, 0.5); }
  return g;
}
/** Rings of rubber round the axle, each from one place of the list to the next, the points of one after those of the other. */
function turned(rings: NonNullable<CarPack['tyre']>, round: number): Raw {
  const p: number[] = [], n: number[] = [], t: number[] = [], way = (i: number): readonly [number, number] => { const [a, , x] = rings[i], [b, , y] = rings[i + 1], d = Math.hypot(b - a, y! - x!) || 1; return [(x! - y!) / d, (b - a) / d]; }; // (outward from the axle, and along it)
  for (let i = 0; i + 1 < rings.length; i++) for (const k of [i, i + 1]) {
    const side = Math.min(rings.length - 2, Math.max(0, k === i ? i - 1 : i + 1)), [u, v] = way(i), [e, f] = way(side), [q, w] = u * e + v * f > 0.5 ? [u + e, v + f] : [u, v], l = 127 / Math.hypot(q, w);
    for (let s = 0; s <= round; s++) { const a = (s / round) * Math.PI * 2, c = Math.cos(a), h = Math.sin(a); p.push(rings[k][2]!, rings[k][0] * h, rings[k][0] * c); n.push(Math.round(w * l), Math.round(q * l * h), Math.round(q * l * c)); }
  }
  for (let i = 0; i + 1 < rings.length; i++) for (let s = 0; s < round; s++) { const a = i * 2 * (round + 1) + s, b = a + round + 1; t.push(a, a + 1, b, b, a + 1, b + 1); }
  const count = p.length / 3;
  return { p: Float32Array.from(p), n: Int8Array.from(n), m: new Uint8Array(count).fill(MAT.rubber), a: new Uint8Array(count).fill(190), t: Uint16Array.from(t) };
}
/** A tyre of the car's own (CarPack.tyre) that turns quickly: what is written on it runs together to rings. */
function fastTyre(id: CarId, level: Level): THREE.BufferGeometry {
  const { rim, tyre: rings } = packOf(id), round = rings![0][2] === undefined ? 0 : [64, 48, 36, 12][level], r = round ? turned(rings!, round) : part(raw(id, 'wheel', level)!, (_m, _x, y, z) => Math.hypot(y, z) >= rim);
  // (Its inner edge is that of triangles: out to the circle of the rim with it, or the edge has teeth.)
  if (!round) for (let i = 0; i < r.p.length; i += 3) { const far = Math.hypot(r.p[i + 1], r.p[i + 2]); if (far > 0 && far < rim) { r.p[i + 1] *= rim / far; r.p[i + 2] *= rim / far; } }
  const g = drawn(id, { ...r, s: undefined }), c = g.getAttribute('color'), k = new THREE.Color();
  if (round) { for (let i = 0; i < c.count; i++) { k.set(rings![Math.floor(i / (2 * (round + 1)))][1]).multiplyScalar(0.3 + 0.7 * r.a[i] / 255); c.setXYZ(i, k.r, k.g, k.b); } return g; }
  for (let i = 0; i < c.count; i++) { const far = Math.hypot(r.p[i * 3 + 1], r.p[i * 3 + 2]), lit = 0.3 + 0.7 * r.a[i] / 255; let own = rings![0][1]; for (const [from, color] of rings!) if (far >= from) own = color; k.set(own); c.setXYZ(i, k.r * lit, k.g * lit, k.b * lit); }
  return g;
}
/** The size of a rear wheel in front wheels: across, and up and along. */
export const rearWheel = (id: CarId): readonly [number, number] => [SHAPES[id].rear.width / SHAPES[id].front.width, SHAPES[id].rear.radius / SHAPES[id].front.radius];

/** How far down the lining over a wheel goes past the height of its axle, rad: to the lower edge of the body, where that lies high (0 or less: it ends there or over the axle, and so does the wall behind the wheel, which else hangs a little lower): the front ones, the rear ones. */
const ARCH: Partial<Record<CarId, readonly [number, number]>> = { alto: [0.03, 0.03], nano: [0, -0.12] };
/** The dark lining over a wheel, seen from below and from the side: half a tube, open where the wheel is. */
function arches(id: CarId): THREE.BufferGeometry[] {
  const s = SHAPES[id], out: THREE.BufferGeometry[] = [];
  for (const [w, z, under] of [[s.front, s.front.z, ARCH[id]?.[0] ?? 0.35], [s.rear, s.rear.z, ARCH[id]?.[1] ?? 0.35]] as const) for (const side of [-1, 1]) {
    const r = w.radius + 0.03, inside = w.x - w.width / 2 - 0.08, edge = Math.min(w.x + w.width / 2 - 0.03, s.width / 2 - 0.05), p: number[] = [], n: number[] = [], t: number[] = [], steps = 12;
    for (let i = 0; i <= steps; i++) {
      const a = -under + (i / steps) * (Math.PI + 2 * under), c = Math.cos(a), h = Math.sin(a);
      for (const x of [inside, edge]) { p.push(side * x, w.radius + h * r, z + c * r); n.push(0, -h * 127, -c * 127); }
      if (i < steps) { const k = i * 2; t.push(...(side > 0 ? [k, k + 2, k + 1, k + 1, k + 2, k + 3] : [k, k + 1, k + 2, k + 1, k + 3, k + 2])); }
    }
    const inner = p.length / 3; // the wall behind the wheel
    for (let i = 0; i <= steps; i++) { p.push(p[i * 6], p[i * 6 + 1], p[i * 6 + 2]); n.push(side * 127, 0, 0); }
    p.push(side * inside, w.radius + (under <= 0 ? Math.sin(-under) * r : -0.1), z); n.push(side * 127, 0, 0);
    for (let i = 0; i < steps; i++) t.push(...(side > 0 ? [inner + steps + 1, inner + i + 1, inner + i] : [inner + steps + 1, inner + i, inner + i + 1]));
    const count = p.length / 3;
    out.push(geometry({ p: Float32Array.from(p), n: Int8Array.from(n), m: new Uint8Array(count).fill(MAT.trim), a: new Uint8Array(count).fill(40), t: Uint16Array.from(t) }));
  }
  return out;
}

// ------------------------------------------------------------------ the car

/** The middle of the steering wheel's rim (heights above the road), how far it leans back, its radius. */
export const steeringOf = (id: CarId): { at: readonly number[]; tilt: number; radius: number } => packOf(known(id)).steering;
/** From the steering wheel's own space (radius 1, facing -Z) to the car's, `low` metres lower than above the road. */
export const steeringPlace = (id: CarId, low = 0): THREE.Matrix4 => { const { at, tilt, radius } = steeringOf(id); return new THREE.Matrix4().makeRotationX(tilt).scale(new THREE.Vector3(radius, radius, radius)).setPosition(at[0], at[1] - low, at[2]); };

/**
 * A car so short that its inside has whole door mirrors of its own (the world is drawn from half a metre on, and they are nearer), and whose wiper is all it has of
 * MAT.black. The body's mirrors and that wiper are left out of what the driver sees of the body, the inside's mirrors out of what shows through the windows:
 * else one would stand in the other.
 */
const SHORT: CarId = 'nano';
/** (Lower down there is the paint of the door, too.) */
const isMirror = (mat: number, x: number, y: number, z: number): boolean => Math.abs(x) > 0.675 && y > (mat === MAT.paint ? 1 : 0.88) && z > 0.46 && z < 0.63;
/** Every car whose inside has the door mirrors, for that reason: which of its triangles they are. (The M4's stand 0.5 m ahead of the driver's eye: their outer half was cut off.) */
const MIRRORS: Partial<Record<CarId, (mat: number, x: number, y: number, z: number) => boolean>> = { [SHORT]: isMirror, m4: (_, x, y, z) => Math.abs(x) > 0.764 && y > 0.872 && y < 1.05 && z > 0.4 && z < 0.71 };

/** What the driver sees of the bodywork past the windows, and the door mirrors, are in the inside of these cars, too: materials up to this one, that of the mirrors, and a lining behind the paint. Through the windows the body itself shows, and a simple copy of it would come through the paint. */
const COPIED: Partial<Record<CarId, { most: number; mirror: number; lining: number }>> = { amg: { most: OWN_LOOKS + 11, mirror: OWN_LOOKS + 13, lining: OWN_LOOKS + 35 } };

/** The model's own wipers: the driver sees those of the game, which move, and not these. */
const WIPERS: Partial<Record<CarId, number>> = { amg: OWN_LOOKS + 33 };

/** The inside as it shows through the windows. */
function inside(id: CarId, level: Level): THREE.BufferGeometry[] {
  const from: Level = level < 2 ? 2 : 3, out: THREE.BufferGeometry[] = [], copied = COPIED[id];
  const theirs = copied ? (m: number, x: number): boolean => m >= OWN_LOOKS && (m <= copied.most || m === copied.lining || (m === copied.mirror && Math.abs(x) > 0.6)) : null, mirror = MIRRORS[id];
  const keep = theirs || mirror ? (m: number, x: number, y: number, z: number): boolean => !theirs?.(m, x) && !mirror?.(m, x, y, z) : null;
  for (const what of ['cabin', 'shell'] as const) { const r = raw(id, what, from); if (r) out.push(drawn(id, keep && what === 'cabin' ? part(r, keep) : r)); }
  const wheel = raw(id, 'steering', from); if (wheel) out.push(movable(id, wheel).applyMatrix4(steeringPlace(id)));
  if (out.length === 0) { const w = SHAPES[id].width - 0.3; out.push(slab(w, 0.03, 2.5, 0, 0.3, -0.2, MAT.leather, 0.15)); }
  return out;
}

/** The third brake light where it is not between the tail lamps: at the top of the rear window, or on the edge of the boot. */
const THIRD: Partial<Record<CarId, ThirdLight>> = { swift: { y: 1.343, z: -1.516 }, fortuner: { y: 1.7, z: -2.126 }, brz: { y: 0.955, z: -1.82 }, m8: { y: 1.274, z: -1.06 }, scorpio: { y: 1.685, z: -1.98 }, alto: { y: 1.306, z: -1.478, half: 0.05 }, wrangler: { y: 1.46, z: -1.824, half: 0.055 }, nano: { y: 1.514, z: -1.112, half: 0.07 }, ferrari: { y: 1.09, z: -0.545, half: 0.19, dots: 13 }, m4: { y: 1.205, z: -1.27, half: 0.19, dots: 9 }, amg: { y: 0.833, z: -2.18, half: 0.15, dots: 11 } };
/** Where the lamps of a car shine from, if not from the middle of the box round them: x and y of headlamp and tail lamp. (Where its indicators are: indicators.ts.) */
const SHINE: Partial<Record<CarId, Partial<LampPlaces>>> = { alto: { head: [0.494, 0.715], tail: [0.592, 0.972] }, wrangler: { head: [0.479, 0.987], tail: [0.72, 1.041] }, nano: { head: [0.455, 0.812], tail: [0.565, 1.15] }, ferrari: { head: [0.822, 0.5615], tail: [0.72, 0.811] }, m4: { head: [0.665, 0.64], tail: [0.66, 0.8] }, amg: { head: [0.717, 0.565], tail: [0.58, 0.7035] } };

/** Lamps that are no single light: the four small ones in each hollow of the Ferrari's nose, and the line right across its rear, round the corners; the two lenses and the bent red line of the M4; the three lenses and the row of ribs of the AMG GT. */
const ROWS: Partial<Record<CarId, LampRows>> = { ferrari: {
  head: { at: [0.7585, 0.5615, 1.75, 0.801, 0.5615, 1.742, 0.8435, 0.5615, 1.735, 0.886, 0.5615, 1.727], size: 0.15, bright: 1.5 },
  tail: { at: [0.075, 0.815, -2.262, 0.22, 0.815, -2.257, 0.36, 0.8145, -2.247, 0.495, 0.8135, -2.234, 0.62, 0.811, -2.199, 0.73, 0.807, -2.137, 0.82, 0.8035, -2.062, 0.89, 0.793, -1.945], size: 0.22, bright: 0.55 },
}, m4: {
  // (White is what its lenses throw; round them the two bent lines burn red, by day too, as they do in the model.)
  head: { at: [0.578, 0.63, 2.055, 0.738, 0.644, 1.945], size: 0.12, bright: 3.4 },
  day: { at: [0.523, 0.576, 2.083, 0.574, 0.5682, 2.064, 0.624, 0.573, 2.039, 0.65, 0.612, 2.008, 0.688, 0.591, 1.997, 0.737, 0.584, 1.971, 0.789, 0.5915, 1.932, 0.815, 0.64, 1.89], size: 0.11, bright: 0.19, color: [4.6, 0.07, 0.09], least: 0.7 },
  tail: { at: [0.36, 0.825, -2.212, 0.46, 0.825, -2.199, 0.56, 0.828, -2.174, 0.64, 0.81, -2.15, 0.7, 0.786, -2.126, 0.755, 0.785, -2.062, 0.768, 0.83, -1.972], size: 0.15, bright: 0.62, color: [3, 0.04, 0.05], least: 0.2 },
}, amg: {
  head: { at: [0.651, 0.548, 1.925, 0.716, 0.565, 1.885, 0.785, 0.583, 1.85], size: 0.18, bright: 0.6, color: [4.5, 5, 5.7] },
  tail: { at: [0.42, 0.7, -2.2, 0.5, 0.7025, -2.17, 0.58, 0.7035, -2.13, 0.66, 0.7045, -2.075, 0.72, 0.705, -2.015, 0.765, 0.704, -1.955], size: 0.19, bright: 0.7, color: [2.6, 0.03, 0.03], least: 0.32 },
  // (The bow round the lenses. It has no `least`: it gives way to the indicator, which burns in the same place.)
  day: { at: [0.5916, 0.5463, 2.009, 0.6273, 0.5665, 1.98, 0.6793, 0.5945, 1.93, 0.7345, 0.6211, 1.873, 0.7894, 0.6467, 1.804, 0.831, 0.6641, 1.744, 0.6057, 0.5111, 2.012, 0.6592, 0.5139, 1.975, 0.7155, 0.5252, 1.928, 0.7633, 0.5364, 1.878], size: 0.11, bright: 0.75, color: [4.3, 5, 6] },
} };

/** A player's car at one level of detail. Each mesh is made when it is first asked for, and once (`steps`: ahead of time). */
export class PlayerModel {
  constructor(readonly id: CarId, readonly level: Level) {}
  private one<T>(what: string, make: () => T): T { return once(`${what} ${this.id} ${this.level}`, make); }
  // What is asked for in every picture. Each is made in a method of its own: a getter with a function in it that uses `this` takes memory every time it is read, even when nothing is made.
  private body_?: THREE.BufferGeometry; private hood_?: THREE.BufferGeometry; private windows_?: THREE.BufferGeometry; private lamps_?: HeroLamps; private third_?: ThirdLight; private stand_?: Stand; private indicators_?: IndicatorShape;

  get length(): number { return SHAPES[this.id].length; }
  get width(): number { return SHAPES[this.id].width; }
  /** Body with the inside, without glass and wheels. */
  get body(): THREE.BufferGeometry { return this.body_ ?? this.makeBody(); }
  private makeBody(): THREE.BufferGeometry {
    return this.body_ = this.one('body', () => join([drawn(this.id, raw(this.id, 'body', this.level)!), ...(this.level < 3 ? arches(this.id) : []), ...inside(this.id, this.level)]));
  }
  /** What the driver sees of the body: all ahead of the windscreen, and the door mirrors. */
  get hood(): THREE.BufferGeometry { return this.hood_ ?? this.makeHood(); }
  private makeHood(): THREE.BufferGeometry {
    return this.hood_ = this.one('hood', () => {
      const from = this.windscreen[0].z - 0.35, door = SHAPES[this.id].width / 2 - 0.07;
      const own = this.id === SHORT, wiper = WIPERS[this.id] ?? -1, mirror = MIRRORS[this.id], g = drawn(this.id, part(raw(this.id, 'body', this.level)!, (m, x, y, z) => m !== wiper && !(own && m === MAT.black) && !mirror?.(m, x, y, z) && ((z > from && y > 0.45) || (Math.abs(x) > door && y > 0.72 && z > 0.05))));
      g.computeBoundingSphere();
      return g;
    });
  }
  /** All windows; without the windscreen; and the windscreen alone (with `uv`: 0..1 across toward the driver's side, 0..1 up). */
  get glass(): THREE.BufferGeometry { return this.one('glass', () => sphered(drawn(this.id, this.panes))); }
  get windows(): THREE.BufferGeometry { return this.windows_ ?? this.makeWindows(); }
  private makeWindows(): THREE.BufferGeometry { return this.windows_ = this.one('windows', () => sphered(drawn(this.id, part(this.panes, (m) => m !== MAT.screen)))); }
  get screen(): THREE.BufferGeometry { return this.pane.screen; }
  /** Corners of the windscreen: bottom right, bottom left, top left, top right (as seen from the driver's seat). */
  get windscreen(): readonly THREE.Vector3[] { return this.pane.corners; }
  private get panes(): Raw { return raw(this.id, 'glass', this.level)!; }
  private get pane(): { screen: THREE.BufferGeometry; corners: THREE.Vector3[] } {
    return this.one('screen', () => { const screen = drawn(this.id, part(this.panes, (m) => m === MAT.screen)), corners = screenUv(screen); return { screen: sphered(screen), corners }; });
  }

  /** The whole car in one mesh with its wheels, dark side windows and nothing where the windscreen was: a wreck, its origin where physics has it (glass.ts draws what is left of the glass). */
  get whole(): THREE.BufferGeometry {
    return this.one('whole', () => {
      const s = SHAPES[this.id], [wide, high] = rearWheel(this.id), parts = [this.body.clone(), this.windows.clone()];
      for (const [w, sx, sy] of [[s.front, 1, 1], [s.rear, wide, high]] as const) for (const side of [1, -1]) {
        const g = playerWheel(this.id, this.level).clone(); (g.getAttribute('axle').array as Float32Array).fill(0);
        g.applyMatrix4(new THREE.Matrix4().makeScale(sx, sy, sy)); if (side < 0) g.rotateY(Math.PI);
        parts.push(g.translate(side * w.x, w.radius, w.z));
      }
      return join(parts).translate(0, -ORIGIN, 0);
    });
  }

  /** Where its lights are; the same at every level. */
  get lamps(): HeroLamps { return this.lamps_ ?? this.makeLamps(); }
  private makeLamps(): HeroLamps {
    return this.lamps_ = once(`lamps ${this.id}`, () => { const r = raw(this.id, 'body', 2)!; return lampsAt(packOf(this.id).lamps, r.p, r.t, { ...SHINE[this.id], ...indicatorPlaces(this.id) }); });
  }
  /** Its indicators, laid on the bodywork of this level. */
  get indicators(): IndicatorShape { return this.indicators_ ?? this.makeIndicators(); }
  private makeIndicators(): IndicatorShape { return this.indicators_ = this.one('indicators', () => indicatorShape(this.body, indicatorsOf(this.id, this.lamps))); }
  /** Lamps that are a row of small ones, or a line. */
  get rows(): LampRows | undefined { return ROWS[this.id]; }
  get thirdLight(): ThirdLight { return this.third_ ??= THIRD[this.id] ?? { y: this.lamps.tailY, z: this.lamps.thirdZ ?? this.lamps.tailZ }; }
  /** How it stands on the road, for its shadow. */
  get stand(): Stand { return this.stand_ ?? this.makeStand(); }
  private makeStand(): Stand {
    return this.stand_ = once(`stand ${this.id}`, () => { const s = SHAPES[this.id]; return { length: s.length, width: s.width, low: s.low - 0.23, tall: s.height, cabin: Math.min(0.34, s.length * 0.072), track: s.front.x, front: s.front.z, rear: s.rear.z, rearHalf: 0 }; });
  }
}
const sphered = (g: THREE.BufferGeometry): THREE.BufferGeometry => { g.computeBoundingSphere(); return g; };

const models: PlayerModel[] = [];
/** A player's car at a level of detail (or at 2 while that one is not here; or the car that stands in for it). */
export function playerCar(car: CarId, wanted = 2): PlayerModel {
  const id = known(car), level = drawable(id, wanted);
  return models[place(id, level)] ??= new PlayerModel(id, level);
}

/** Everything that has to be made before a car can be drawn at a level that is here, in pieces of a few milliseconds each (none if all is made). After the last one `readyLevel` knows it. */
export function steps(car: CarId, level: Level): (() => void)[] {
  const m = playerCar(car, level), id = m.id;
  if (ready[place(id, m.level)]) return [];
  return [() => raw(id, 'body', m.level), () => void m.body, () => void m.hood, () => void m.indicators, () => { void m.windows; void m.screen; }, () => void playerWheel(id, m.level), () => void playerWheel(id, m.level, true), () => void m.whole, () => { ready[place(id, m.level)] = true; }];
}

/** The same for the inside; the last piece is the cabin as the cockpit draws it (cabinKit.ts, cabinOf). */
export const insideSteps = (id: CarId, level: Level): (() => void)[] => [() => raw(known(id), 'cabin', drawable(known(id), level)), () => void cabinParts(id, level)];

// ------------------------------------------------------------------ the inside, for whoever sits in it (cabinKit.ts)

/** The parts of the inside at a level (2 while it is not here): what stands still, roof and pillars, the steering wheel (radius 1, facing -Z). Heights above the road. */
export function cabinParts(car: CarId, wanted: number): { level: Level; cabin: THREE.BufferGeometry; shell: THREE.BufferGeometry | null; rim: THREE.BufferGeometry | null } {
  const id = known(car), level = Math.min(2, drawable(id, wanted)) as Level;
  return once(`inside ${id} ${level}`, () => {
    const of = (what: 'cabin' | 'shell' | 'steering'): THREE.BufferGeometry | null => { const r = raw(id, what, level); return r && drawn(id, r); };
    return { level, cabin: of('cabin') ?? slab(1.4, 0.03, 2.5, 0, 0.3, -0.2, MAT.leather, 0.3), shell: of('shell'), rim: of('steering') };
  });
}
