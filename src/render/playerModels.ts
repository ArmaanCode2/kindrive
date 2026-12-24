// The four cars players can choose, made from the models in models/<id>*.ts. Places and sizes are already the game's (y = 0: the
// road, +Z ahead, +X left). Levels of detail: 0 for High, 1 for Medium, 2 for Low and from some way off, 3 for far away. Levels 2
// and 3 of every car are there from the start; 1 and 0 are files of their own that come when somebody has that car (loadCar), and
// until then level 2 stands in. How a material looks and is lit: heroCars.ts and worldShading.ts.
import * as THREE from 'three';
import { CAR_IDS, type CarId } from '../vehicle/cars';
import { SHAPES, type WheelShape } from '../vehicle/shapes';
import type { Stand } from './groundShadows';
import { bright, geometry, join, lampsAt, MAT, part, screenUv, slab, type HeroLamps, type Look } from './heroCars';
import { PACK as brz } from './models/brz';
import { PACK as fortuner } from './models/fortuner';
import { OWN_LOOKS, unpackMesh, type CarPack, type CarParts, type Raw } from './models/pack';
import { PACK as porsche } from './models/porsche';
import { PACK as swift } from './models/swift';
import { blurredRim, tyre, well } from './tyres';

export type Level = 0 | 1 | 2 | 3;
const PACKS: Readonly<Record<CarId, CarPack>> = { swift, fortuner, brz, porsche };
/** The files of levels 0 and 1. */
const FILES: Readonly<Record<CarId, readonly [() => Promise<{ PARTS: CarParts }>, () => Promise<{ PARTS: CarParts }>]>> = {
  swift: [() => import('./models/swiftFine'), () => import('./models/swiftMid')],
  fortuner: [() => import('./models/fortunerFine'), () => import('./models/fortunerMid')],
  brz: [() => import('./models/brzFine'), () => import('./models/brzMid')],
  porsche: [() => import('./models/porscheFine'), () => import('./models/porscheMid')],
};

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
export const hasCar = (id: CarId, level: Level): boolean => level >= 2 || here[place(id, level)] === true;
/** The level to draw a car at when `wanted` is asked for: only one whose meshes are all made (`steps`), or the picture would stand still while they are. */
export const readyLevel = (id: CarId, wanted: number): Level => (wanted >= 2 || ready[place(id, Math.max(0, wanted) as Level)] === true ? Math.min(3, Math.max(0, wanted)) as Level : 2);
/** Fetch a level (0 or 1). Asked twice, it is fetched once; if it fails, it may be asked for again. */
export function loadCar(id: CarId, level: Level): Promise<void> {
  const key = `${id} ${level}`;
  if (hasCar(id, level)) return Promise.resolve();
  let p = coming.get(key);
  if (!p) coming.set(key, (p = FILES[id][level as 0 | 1]().then((m) => { loaded.set(key, m.PARTS); here[place(id, level)] = true; }).finally(() => coming.delete(key))));
  return p;
}
/** The level that can be drawn when `wanted` is asked for. */
export const drawable = (id: CarId, wanted: number): Level => { const l = Math.min(3, Math.max(0, wanted)) as Level; return hasCar(id, l) ? l : 2; };

/** One part of a car at a level that is here; null: the car has no such part. */
function raw(id: CarId, what: keyof CarParts, level: Level): Raw | null {
  return once(`raw ${id} ${what} ${level}`, () => {
    const pack = PACKS[id], q = (level === 3 ? pack.far : level === 2 ? pack.low : loaded.get(`${id} ${level}`)!)[what];
    return { r: q ? unpackMesh(q) : null };
  }).r;
}
const LOOKS_OF = (id: CarId): readonly Look[] => PACKS[id].looks as readonly Look[];
/** What a car's own materials (from OWN_LOOKS on) and the common ones look like. */
const drawn = (id: CarId, r: Raw): THREE.BufferGeometry => geometry(r, LOOKS_OF(id));

// ------------------------------------------------------------------ wheels

/** How bright a material is, 0..1. */
const shine = (id: CarId) => (mat: number): number => (mat < OWN_LOOKS ? bright(mat) : ((c) => Math.min(1, Math.max(c.r, c.g, c.b) * 1.9))(new THREE.Color(PACKS[id].looks[mat - OWN_LOOKS].color)));

/** Calipers in another colour than red. */
const CALIPERS: Partial<Record<CarId, number>> = { brz: 0x26282c };

/**
 * One front wheel around its middle, its outside toward +X, with its tyre and the dark round it. `fast`: as seen at speed. What
 * does not turn with it (the caliper) has `axle` z -1. The rear ones are the same in their own size (rearWheel).
 */
export function playerWheel(id: CarId, wanted = 2, fast = false): THREE.BufferGeometry {
  const level = drawable(id, wanted);
  return once(`wheel ${id} ${level} ${fast}`, () => {
    const w: WheelShape = SHAPES[id].front, size = { radius: w.radius, width: w.width, rim: PACKS[id].rim }, blur = fast && level < 3;
    // (Level 2 is seen from near by on Low: it blurs too.)
    const r = raw(id, 'wheel', level) ?? raw(id, 'wheel', 2)!, rim = blur ? fastRim(id, Math.max(1, level)) : drawn(id, r), round = [64, 40, 28, 10][level];
    rim.applyMatrix4(new THREE.Matrix4().makeScale(w.width / 0.6, w.radius, w.radius));
    if (!blur) {
      const a = rim.getAttribute('axle'), c = rim.getAttribute('color'), own = CALIPERS[id], k = own === undefined ? null : new THREE.Color(own);
      for (let i = 0; i < a.count; i++) if (r.m[i] === MAT.caliper) { a.setZ(i, -1); if (k) { const lit = 0.3 + 0.7 * r.a[i] / 255; c.setXYZ(i, k.r * lit, k.g * lit, k.b * lit); } }
    }
    return join([rim, geometry(tyre(size, level, blur && level < 2, round)), ...(level < 3 ? [geometry(well(size, level, round))] : [])]);
  });
}
/** The rim as the eye sees it when it turns quickly: rings of more or less metal. */
function fastRim(id: CarId, wanted: number): THREE.BufferGeometry {
  const level = drawable(id, wanted), { raw: q, share } = blurredRim(raw(id, 'wheel', level)!, PACKS[id].rim, Math.min(1, level), shine(id)), g = drawn(id, q), c = g.getAttribute('color'), f = g.getAttribute('finish'), ring = c.count / (share.length - 1);
  for (let i = 0; i < c.count; i++) { const k = Math.floor(i / ring), s = 0.06 + 0.9 * share[k + (i % 2)]; c.setXYZ(i, c.getX(i) * s, c.getY(i) * s, c.getZ(i) * s); f.setY(i, 0.5); }
  return g;
}
/** The size of a rear wheel in front wheels: across, and up and along. */
export const rearWheel = (id: CarId): readonly [number, number] => [SHAPES[id].rear.width / SHAPES[id].front.width, SHAPES[id].rear.radius / SHAPES[id].front.radius];

/** The dark lining over a wheel, seen from below and from the side: half a tube, open where the wheel is. */
function arches(id: CarId): THREE.BufferGeometry[] {
  const s = SHAPES[id], out: THREE.BufferGeometry[] = [];
  for (const [w, z] of [[s.front, s.front.z], [s.rear, s.rear.z]] as const) for (const side of [-1, 1]) {
    const r = w.radius + 0.03, inside = w.x - w.width / 2 - 0.08, edge = Math.min(w.x + w.width / 2 - 0.03, s.width / 2 - 0.05), p: number[] = [], n: number[] = [], t: number[] = [], steps = 12;
    for (let i = 0; i <= steps; i++) {
      const a = -0.35 + (i / steps) * (Math.PI + 0.7), c = Math.cos(a), h = Math.sin(a);
      for (const x of [inside, edge]) { p.push(side * x, w.radius + h * r, z + c * r); n.push(0, -h * 127, -c * 127); }
      if (i < steps) { const k = i * 2; t.push(...(side > 0 ? [k, k + 2, k + 1, k + 1, k + 2, k + 3] : [k, k + 1, k + 2, k + 1, k + 3, k + 2])); }
    }
    const inner = p.length / 3; // the wall behind the wheel
    for (let i = 0; i <= steps; i++) { p.push(p[i * 6], p[i * 6 + 1], p[i * 6 + 2]); n.push(side * 127, 0, 0); }
    p.push(side * inside, w.radius - 0.1, z); n.push(side * 127, 0, 0);
    for (let i = 0; i < steps; i++) t.push(...(side > 0 ? [inner + steps + 1, inner + i + 1, inner + i] : [inner + steps + 1, inner + i, inner + i + 1]));
    const count = p.length / 3;
    out.push(geometry({ p: Float32Array.from(p), n: Int8Array.from(n), m: new Uint8Array(count).fill(MAT.trim), a: new Uint8Array(count).fill(40), t: Uint16Array.from(t) }));
  }
  return out;
}

// ------------------------------------------------------------------ the car

/** The middle of the steering wheel's rim (heights above the road), how far it leans back, its radius. */
export const steeringOf = (id: CarId): { at: readonly number[]; tilt: number; radius: number } => PACKS[id].steering;
/** From the steering wheel's own space (radius 1, facing -Z) to the car's, `low` metres lower than above the road. */
export const steeringPlace = (id: CarId, low = 0): THREE.Matrix4 => { const { at, tilt, radius } = steeringOf(id); return new THREE.Matrix4().makeRotationX(tilt).scale(new THREE.Vector3(radius, radius, radius)).setPosition(at[0], at[1] - low, at[2]); };

/** The inside as it shows through the windows. */
function inside(id: CarId, level: Level): THREE.BufferGeometry[] {
  const from: Level = level < 2 ? 2 : 3, out: THREE.BufferGeometry[] = [];
  for (const what of ['cabin', 'shell'] as const) { const r = raw(id, what, from); if (r) out.push(drawn(id, r)); }
  const wheel = raw(id, 'steering', from); if (wheel) out.push(drawn(id, wheel).applyMatrix4(steeringPlace(id)));
  if (out.length === 0) { const w = SHAPES[id].width - 0.3; out.push(slab(w, 0.03, 2.5, 0, 0.3, -0.2, MAT.leather, 0.15)); }
  return out;
}

/** The third brake light where it is not between the tail lamps: at the top of the rear window, or on the edge of the boot. */
const THIRD: Partial<Record<CarId, { y: number; z: number }>> = { swift: { y: 1.343, z: -1.516 }, fortuner: { y: 1.7, z: -2.126 }, brz: { y: 0.955, z: -1.82 } };

/** A player's car at one level of detail. Each mesh is made when it is first asked for, and once (`steps`: ahead of time). */
export class PlayerModel {
  constructor(readonly id: CarId, readonly level: Level) {}
  private one<T>(what: string, make: () => T): T { return once(`${what} ${this.id} ${this.level}`, make); }
  // What is asked for in every picture.
  private body_?: THREE.BufferGeometry; private hood_?: THREE.BufferGeometry; private windows_?: THREE.BufferGeometry; private lamps_?: HeroLamps; private third_?: { y: number; z: number }; private stand_?: Stand;

  get length(): number { return SHAPES[this.id].length; }
  get width(): number { return SHAPES[this.id].width; }
  /** Body with the inside, without glass and wheels. */
  get body(): THREE.BufferGeometry {
    return this.body_ ??= this.one('body', () => join([drawn(this.id, raw(this.id, 'body', this.level)!), ...(this.level < 3 ? arches(this.id) : []), ...inside(this.id, this.level)]));
  }
  /** What the driver sees of the body: all ahead of the windscreen, and the door mirrors. */
  get hood(): THREE.BufferGeometry {
    return this.hood_ ??= this.one('hood', () => {
      const from = this.windscreen[0].z - 0.35, door = SHAPES[this.id].width / 2 - 0.07;
      const g = drawn(this.id, part(raw(this.id, 'body', this.level)!, (_, x, y, z) => (z > from && y > 0.45) || (Math.abs(x) > door && y > 0.72 && z > 0.05)));
      g.computeBoundingSphere();
      return g;
    });
  }
  /** All windows; without the windscreen; and the windscreen alone (with `uv`: 0..1 across toward the driver's side, 0..1 up). */
  get glass(): THREE.BufferGeometry { return this.one('glass', () => sphered(drawn(this.id, this.panes))); }
  get windows(): THREE.BufferGeometry { return this.windows_ ??= this.one('windows', () => sphered(drawn(this.id, part(this.panes, (m) => m !== MAT.screen)))); }
  get screen(): THREE.BufferGeometry { return this.pane.screen; }
  /** Corners of the windscreen: bottom right, bottom left, top left, top right (as seen from the driver's seat). */
  get windscreen(): readonly THREE.Vector3[] { return this.pane.corners; }
  private get panes(): Raw { return raw(this.id, 'glass', this.level)!; }
  private get pane(): { screen: THREE.BufferGeometry; corners: THREE.Vector3[] } {
    return this.one('screen', () => { const screen = drawn(this.id, part(this.panes, (m) => m === MAT.screen)), corners = screenUv(screen); return { screen: sphered(screen), corners }; });
  }

  /** The whole car in one mesh with its wheels, dark side windows and nothing where the windscreen was: a wreck (glass.ts draws what is left of the glass). */
  get whole(): THREE.BufferGeometry {
    return this.one('whole', () => {
      const s = SHAPES[this.id], [wide, high] = rearWheel(this.id), parts = [this.body.clone(), this.windows.clone()];
      for (const [w, sx, sy] of [[s.front, 1, 1], [s.rear, wide, high]] as const) for (const side of [1, -1]) {
        const g = playerWheel(this.id, this.level).clone(); (g.getAttribute('axle').array as Float32Array).fill(0);
        g.applyMatrix4(new THREE.Matrix4().makeScale(sx, sy, sy)); if (side < 0) g.rotateY(Math.PI);
        parts.push(g.translate(side * w.x, w.radius, w.z));
      }
      return join(parts);
    });
  }

  /** Where its lights are; the same at every level. */
  get lamps(): HeroLamps {
    return this.lamps_ ??= once(`lamps ${this.id}`, () => { const r = raw(this.id, 'body', 2)!; return lampsAt(PACKS[this.id].lamps, r.p, r.t); });
  }
  get thirdLight(): { y: number; z: number } { return this.third_ ??= THIRD[this.id] ?? { y: this.lamps.tailY, z: this.lamps.thirdZ ?? this.lamps.tailZ }; }
  /** How it stands on the road, for its shadow. */
  get stand(): Stand {
    return this.stand_ ??= once(`stand ${this.id}`, () => { const s = SHAPES[this.id]; return { length: s.length, width: s.width, low: s.low - 0.23, tall: s.height, cabin: Math.min(0.34, s.length * 0.072), track: s.front.x, front: s.front.z, rear: s.rear.z, rearHalf: 0 }; });
  }
}
const sphered = (g: THREE.BufferGeometry): THREE.BufferGeometry => { g.computeBoundingSphere(); return g; };

const models: PlayerModel[] = [];
/** A player's car at a level of detail (or at 2 while that one is not here). */
export function playerCar(id: CarId, wanted = 2): PlayerModel {
  const level = drawable(id, wanted);
  return models[place(id, level)] ??= new PlayerModel(id, level);
}

/** Everything that has to be made before a car can be drawn at a level that is here, in pieces of a few milliseconds each. After the last one `readyLevel` knows it. */
export function steps(id: CarId, level: Level): (() => void)[] {
  const m = playerCar(id, level);
  return [() => raw(id, 'body', m.level), () => void m.body, () => void m.hood, () => { void m.windows; void m.screen; }, () => void playerWheel(id, m.level), () => void playerWheel(id, m.level, true), () => void m.whole, () => { ready[place(id, m.level)] = true; }];
}

/** The same for the inside; the last piece is the cabin as the cockpit draws it (cabinKit.ts, cabinOf). */
export const insideSteps = (id: CarId, level: Level): (() => void)[] => [() => raw(id, 'cabin', drawable(id, level)), () => void cabinParts(id, level)];

// ------------------------------------------------------------------ the inside, for whoever sits in it (cabinKit.ts)

/** The parts of the inside at a level (2 while it is not here): what stands still, roof and pillars, the steering wheel (radius 1, facing -Z). Heights above the road. */
export function cabinParts(id: CarId, wanted: number): { level: Level; cabin: THREE.BufferGeometry; shell: THREE.BufferGeometry | null; rim: THREE.BufferGeometry | null } {
  const level = Math.min(2, drawable(id, wanted)) as Level;
  return once(`inside ${id} ${level}`, () => {
    const of = (what: 'cabin' | 'shell' | 'steering'): THREE.BufferGeometry | null => { const r = raw(id, what, level); return r && drawn(id, r); };
    return { level, cabin: of('cabin') ?? slab(1.4, 0.03, 2.5, 0, 0.3, -0.2, MAT.leather, 0.3), shell: of('shell'), rim: of('steering') };
  });
}
