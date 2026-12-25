// The windscreen and how it breaks (P4, P7C): intact, cracked by a hard hit, shattered in a crash.
// - One picture (CRACK_W x CRACK_H), drawn once at load from a fixed seed, holds a web of broken pieces round the point of
//   the hit: where the cracks run (a few, and all of them), a number for each piece, and how far from the hit it lies. The
//   shaders do the rest: the web spreads from the hit in a tenth of a second, every piece is tilted a little and mirrors
//   something else, and in a crash the pieces round the hit are gone: a hole the size of whoever went through.
// - Outside: the windscreens of all player cars, on the real glass of each (one instanced mesh per kind of car). The hit
//   lies before the driver or the passenger, and a little elsewhere each time (`shift`).
// - Inside: the same picture on the same glass, in the cockpit's own pass (cockpit.ts).
// - Shards: one instanced mesh of small glass chips for every burst (ring buffer, Low bursts 24 chips, others 120),
//   simulated with a few lines of ballistic maths over a preallocated Float32Array. The chips use the traffic material's
//   shader: no new shader.
// - warmCrashEffects() compiles the shaders and uploads the picture at load, so the first crash doesn't stall a frame.
// Texture u runs across the car toward +X (its left, the driver's side), v from bottom to top.
// No allocation per frame.
import * as THREE from 'three';
import { CAR_IDS, DEFAULT_CAR, type CarId } from '../vehicle/cars';
import { playerCar } from './carModel';
import { isShown, known, readyLevel } from './playerModels';
import { PLAYER_REST_HEIGHT } from './ghostWreck';
import { moving, sendFirst, showInstances } from './uploads';
import { patchSurface, WORLD } from './worldShading';

/** Windshield states: intact, cracked (hard hit), shattered (crash). */
export const INTACT = 0;
export const CRACKED = 1;
export const SHATTERED = 2;
export type WindshieldState = typeof INTACT | typeof CRACKED | typeof SHATTERED;

/** Size of the picture, and the point of the hit in it (before the driver). */
export const CRACK_W = 1024;
export const CRACK_H = 512;
export const CRACK_IMPACT_U = 0.72;
export const CRACK_IMPACT_V = 0.52;
/** All windows, looked at squarely; the flatter the view, the more they mirror (worldShading.ts, KD_GLASS). */
export const GLASS_OPACITY = 0.5;
/** Pieces nearer to the hit than this (share of the picture's width) fall out in a crash. */
export const HOLE = 0.27;
/** Seconds until the cracks have run to the edge. */
export const CRACK_SECONDS = 0.14;
/** Seed of the shared picture (any; fixed so the look never changes between loads). */
const CRACK_SEED = 20261212;

/** mulberry32 over a module-level state: no allocation (the picture and shard bursts). */
let rngState = 0;
function seedRng(seed: number): void {
  rngState = seed >>> 0;
}
function rand(): number {
  rngState = (rngState + 0x6d2b79f5) >>> 0;
  let t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const range = (lo: number, hi: number) => lo + (hi - lo) * rand();

/**
 * The web of cracks, RGBA per pixel (row 0 = bottom): R the few cracks of a hard hit, G all cracks of a crash, B a number
 * of its own for each piece of glass, A how far the piece lies from the hit (share of the width). Rays run out from the
 * hit, crooked, more of them further out; rings cross them, a little off in every sector: so there are pieces with edges.
 */
export function drawCracks(seed: number, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4), cx = CRACK_IMPACT_U * (w - 1), cy = CRACK_IMPACT_V * (h - 1), k = w / 1024, far = Math.ceil(Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy))) + 2, TAU = Math.PI * 2;
  seedRng(seed);
  const rays = 34, base = new Float32Array(rays), from = new Float32Array(rays), to = new Float32Array(rays), angle = new Float32Array(rays * far);
  for (let i = 0; i < rays; i++) {
    base[i] = ((i + range(-0.3, 0.3)) / rays) * TAU;
    from[i] = (i % 2 === 0 ? 0 : i % 4 === 1 ? range(34, 80) : range(110, 220)) * k; // the web grows finer outward
    to[i] = i % 4 === 0 ? range(90, 300) * k * (rand() < 0.3 ? 2.2 : 1) : 0; // how long it is after a hard hit only
    const f1 = range(0.012, 0.03) / k, f2 = range(0.05, 0.09) / k, p1 = range(0, TAU), p2 = range(0, TAU);
    for (let r = 0; r < far; r++) angle[i * far + r] = base[i] + (TAU / rays) * (0.17 * Math.sin(r * f1 + p1) + 0.06 * Math.sin(r * f2 + p2)) * Math.min(1, r / (40 * k));
  }
  const rings: number[] = [];
  for (let r = 13 * k; r < far; r *= range(1.32, 1.6)) rings.push(r);
  const off = new Float32Array(rays * (rings.length + 1)), lean = new Float32Array(off.length), id = new Uint8Array(off.length + rays), gone = new Uint8Array(off.length);
  for (let i = 0; i < off.length; i++) { off[i] = range(0.86, 1.14); lean[i] = range(-0.16, 0.16); id[i] = Math.floor(rand() * 255); gone[i] = rand() < 0.16 ? 1 : 0; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy), ri = Math.min(far - 1, Math.round(r)), o = (y * w + x) * 4;
    let a = Math.atan2(dy, dx); if (a < 0) a += TAU;
    // The sector: the last ray before this angle and the first after it, of those that have begun by here.
    let lo = -1, hi = -1, da = TAU, db = TAU, few = 0;
    for (let i = 0; i < rays; i++) {
      if (r < from[i]) continue;
      let d = a - angle[i * far + ri]; d -= Math.floor(d / TAU) * TAU;
      if (d < da) { da = d; lo = i; }
      if (TAU - d < db) { db = TAU - d; hi = i; }
      if (r < to[i]) few = Math.max(few, (1.3 - Math.min(d, TAU - d) * r / k) * (1 - 0.7 * (r / to[i])));
    }
    if (lo < 0) { lo = hi = 0; da = db = 1; }
    const across = da / Math.max(1e-4, da + db), near = Math.min(da, db) * r;
    let ring = 0, edge = 99;
    for (let j = 0; j < rings.length; j++) { const n = lo * (rings.length + 1) + j, at = rings[j] * (off[n] + lean[n] * (across - 0.5)); if (!gone[n]) edge = Math.min(edge, Math.abs(r - at)); if (r > at && !gone[n]) ring = j + 1; }
    const n = lo * (rings.length + 1) + ring, inner = ring ? rings[ring - 1] : 0, line = Math.max(1.7 - near / k, 1.55 - edge / k);
    if (r < 46 * k) few = Math.max(few, 1.1 - edge / k);
    if (r < 9 * k) few = 1;
    out[o] = 255 * Math.min(1, Math.max(0, few));
    out[o + 1] = 255 * Math.min(1, Math.max(0, line));
    out[o + 2] = id[n];
    out[o + 3] = Math.min(255, 255 * Math.min(1, (inner / w) * 1.25 + (id[n] / 255 - 0.5) * 0.07 + 0.035));
    void hi;
  }
  return out;
}

let cracks: THREE.DataTexture | null = null;
/** The picture of the cracks, made on first use and shared. */
export function crackTexture(): THREE.DataTexture {
  if (cracks) return cracks;
  const tex = new THREE.DataTexture(drawCracks(CRACK_SEED, CRACK_W, CRACK_H), CRACK_W, CRACK_H, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  WORLD.kdCracks.value = tex;
  return (cracks = tex);
}
/** Where the glass is hit this time: `shift` moves the picture along u. By the seat and the crash. */
export const hitShift = (seed: number, seat = 0): number => (seat % 2 === 1 ? -0.44 : 0) + (((seed >>> 3) % 101) / 100 - 0.5) * 0.12;

/**
 * At load: upload the crack textures, then draw each pass once into a tiny offscreen target with every
 * hidden instanced mesh (ragdolls, chips, overlays, ghost wrecks, cabin people) shown for that one draw,
 * so their shaders, shadow-pass shaders and buffers all exist before the first hard hit or crash. Pass
 * the world scene with the main camera and the cockpit scene with its camera. Call it again after a
 * tier change that switches shadow maps (that recompiles every material). Other effects that are hidden most of the
 * time (rain, spray, glows, skid marks: P7) take part by `userData.warm`.
 * `hdr`: the frame is drawn into targets (picture.ts). Shaders differ between a target and the canvas, so they are
 * compiled for the one that will be used.
 */
export function warmCrashEffects(renderer: THREE.WebGLRenderer, passes: Passes, hdr = false): void {
  renderer.initTexture(crackTexture());
  const target = new THREE.WebGLRenderTarget(16, 16);
  const before = renderer.getRenderTarget();
  for (const [scene, camera] of passes) {
    withAllShown(scene, () => {
      renderer.setRenderTarget(hdr ? target : before);
      renderer.compile(scene, camera);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    });
  }
  renderer.setRenderTarget(before);
  target.dispose();
}

type Passes = readonly (readonly [THREE.Object3D, THREE.Camera])[];

/**
 * three.js asks a shader for its report when something is first drawn with it, and the page waits for the answer. What is made ahead but
 * out of the picture then (drawing leaves it out, compiling does not) cost the first picture from the driver's seat a quarter of a second and
 * more. Asked here, when they are made, all of them together take some milliseconds.
 */
export function settleShaders(renderer: THREE.WebGLRenderer): void {
  for (const p of renderer.info.programs ?? []) if ((p as typeof p & { isReady(): boolean }).isReady()) p.getUniforms();
}

/**
 * The first part of warmCrashEffects without holding up the page: resolves when the browser has compiled the shaders. Drawn to the canvas (not `hdr`) everything is made
 * twice, for that and for a target: the mirrors draw into one. Without the second half the page stood still for 12 s at the first start on Low.
 */
export async function compileAhead(renderer: THREE.WebGLRenderer, passes: Passes, hdr = false): Promise<void> {
  const target = new THREE.WebGLRenderTarget(16, 16);
  for (const to of hdr ? [target] : [null, target]) { // (one after the other: three.js waits only for the shader a material was given last)
    const before = renderer.getRenderTarget(), done: Promise<unknown>[] = [];
    for (const [scene, camera] of passes) {
      withAllShown(scene, () => {
        renderer.setRenderTarget(to);
        done.push(renderer.compileAsync(scene, camera));
      });
    }
    renderer.setRenderTarget(before);
    await Promise.all(done);
  }
  settleShaders(renderer);
  target.dispose();
}

/** Run `f` with every hidden instanced mesh and `userData.warm` effect of the scene shown, then hide them again. */
function withAllShown(scene: THREE.Object3D, f: () => void): void {
  const shown: THREE.InstancedMesh[] = [];
  const counts: number[] = [];
  const effects: THREE.Object3D[] = [];
  scene.traverse((o) => {
    const im = o as THREE.InstancedMesh;
    if (o.userData.warm && !o.visible) { effects.push(o); o.visible = true; return; }
    if (!im.isInstancedMesh || im.visible) return;
    shown.push(im);
    counts.push(im.count);
    im.visible = true;
    if (im.count === 0) im.count = 1;
  });
  f();
  for (let i = 0; i < shown.length; i++) {
    shown[i].visible = false;
    shown[i].count = counts[i];
  }
  for (const e of effects) e.visible = false;
}

// ---------------------------------------------------------------- exterior overlays

const panes = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
/** A car's windscreen from its body's origin. */
export function screenOf(car: CarId, level: number): THREE.BufferGeometry {
  const from = playerCar(car, level).screen;
  let g = panes.get(from);
  if (!g) panes.set(from, (g = from.clone().translate(0, -PLAYER_REST_HEIGHT, 0)));
  return g;
}

const screens = new Map<CarId, THREE.Vector3[]>();
/** A player car's windscreen, car-local (body origin), a finger's width in front of its glass: bottom right, bottom left, top left, top right. */
export function windscreenOf(id: CarId): readonly THREE.Vector3[] {
  const car = known(id); let c = screens.get(car);
  if (!c) {
    const [a, b, d] = playerCar(car).windscreen, out = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize().multiplyScalar(0.012);
    c = playerCar(car).windscreen.map((p) => p.clone().add(out).add(new THREE.Vector3(0, -PLAYER_REST_HEIGHT, 0)));
    screens.set(car, c);
  }
  return c;
}

/**
 * The windscreens of the player cars in the world pass, whole or broken (the car the camera sits in shows its own through
 * Cockpit.setWindshield). Fill per frame: begin, add per car, end.
 */
export class WindshieldDecals {
  /** One per kind of car, in the order of CAR_IDS. */
  private readonly meshes: THREE.InstancedMesh[];
  /** Per car: state, seconds since the hit, where it was hit. */
  private readonly damage: THREE.InstancedBufferAttribute[] = [];
  private readonly counts: number[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly one = new THREE.Vector3(1, 1, 1);

  constructor(parent: THREE.Object3D, capacity: number) {
    crackTexture();
    const mat = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: GLASS_OPACITY, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }), 'screen');
    this.meshes = CAR_IDS.map((car) => {
      const g = isShown(car) ? screenOf(car, 2) : new THREE.BufferGeometry(), damage = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3), im = new THREE.InstancedMesh(g, mat, capacity);
      g.setAttribute('damage', damage.setUsage(THREE.DynamicDrawUsage));
      this.damage.push(damage);
      this.counts.push(0);
      im.count = 0;
      im.visible = false;
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = false;
      im.renderOrder = 2; // after the other windows (1)
      parent.add(moving(im));
      return im;
    });
  }

  /** The glass in the detail of the quality level (0 High to 2 Low), as far as it is here. */
  setDetail(level: number): void {
    this.meshes.forEach((im, i) => {
      if (!isShown(CAR_IDS[i])) return; // (each has the numbers of its own cracks on its glass: none is shared)
      const g = screenOf(CAR_IDS[i], readyLevel(CAR_IDS[i], level));
      if (im.geometry === g) return;
      g.setAttribute('damage', this.damage[i]);
      im.geometry = g;
    });
  }

  begin(): void {
    this.counts.fill(0);
  }

  /** The windscreen of a car (body-origin pose, render coordinates) in `state`, `age` seconds after the hit at `shift` (hitShift). */
  add(pos: THREE.Vector3, rot: THREE.Quaternion, state: WindshieldState, car: CarId = DEFAULT_CAR, age = 1, shift = 0): void {
    const k = CAR_IDS.indexOf(car), im = this.meshes[k];
    if (this.counts[k] >= im.instanceMatrix.count) return;
    this.damage[k].setXYZ(this.counts[k], state, Math.max(0, age), shift);
    im.setMatrixAt(this.counts[k]++, this.m.compose(pos, rot, this.one));
  }

  end(): void {
    for (let k = 0; k < this.meshes.length; k++) {
      showInstances(this.meshes[k], this.counts[k]);
      if (this.counts[k] > 0) sendFirst(this.damage[k], this.counts[k] * 3);
    }
  }
}

// ---------------------------------------------------------------- shards

/** Chips per burst: Low tier, other tiers. */
export const GLASS_SHARDS_LOW = 24;
export const GLASS_SHARDS = 120;
/** Chips in the pool (bursts overwrite the oldest). */
export const GLASS_SHARDS_MAX = 240;
/** A chip lies on the road this long after its burst (shrinking away over the last SHARD_FADE_S), seconds. */
export const SHARD_LIFE_S = 4.5;
const SHARD_FADE_S = 0.6;
const GRAVITY = 9.81;
/**
 * Floats per chip: position (0-2), velocity (3-5), spin axis (6-8), spin angle (9), spin rate (10),
 * floor height (11), size (12), age (13; < 0 = unused).
 */
export const SHARD_STRIDE = 14;

/**
 * Advance `n` chips by `dt`: ballistic flight, a damped bounce on the floor, then lying still; chips
 * older than SHARD_LIFE_S are retired (age < 0). Returns how many are still alive.
 */
export function stepShards(s: Float32Array, n: number, dt: number): number {
  let alive = 0;
  for (let i = 0; i < n; i++) {
    const o = i * SHARD_STRIDE;
    if (s[o + 13] < 0) continue;
    if (dt > 0) {
      s[o + 13] += dt;
      if (s[o + 13] > SHARD_LIFE_S) {
        s[o + 13] = -1;
        continue;
      }
      const resting = s[o + 3] === 0 && s[o + 4] === 0 && s[o + 5] === 0;
      if (!resting) {
        s[o + 4] -= GRAVITY * dt;
        s[o] += s[o + 3] * dt;
        s[o + 1] += s[o + 4] * dt;
        s[o + 2] += s[o + 5] * dt;
        s[o + 9] += s[o + 10] * dt;
        const floor = s[o + 11];
        if (s[o + 1] <= floor) {
          s[o + 1] = floor;
          const up = -s[o + 4] * 0.3;
          if (up < 1) {
            s[o + 3] = s[o + 4] = s[o + 5] = 0;
            s[o + 10] = 0;
          } else {
            s[o + 4] = up;
            s[o + 3] *= 0.45;
            s[o + 5] *= 0.45;
            s[o + 10] *= 0.4;
          }
        }
      }
    }
    alive++;
  }
  return alive;
}

/** A small flat chip of glass (a squashed tetrahedron), white vertex colours for the instance tint. */
function chipGeometry(): THREE.BufferGeometry {
  const g = new THREE.TetrahedronGeometry(0.5).scale(1, 0.35, 1.2);
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  // Polished: it mirrors the sky and flashes in the sun as it turns (worldShading.ts, KD_PAINT).
  g.setAttribute('surface', new THREE.BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 || i % 4 === 3 ? 1 : 0)), 4));
  g.deleteAttribute('uv');
  return g;
}

const GLASS_TINT = new THREE.Color(0xcfe7ef);

/** Glass chips thrown out of crashed windshields, in the world pass (one draw call while any are alive). */
export class GlassShards {
  readonly capacity: number;
  private readonly mesh: THREE.InstancedMesh;
  private readonly s: Float32Array;
  private perBurst = GLASS_SHARDS;
  private shift = 0;
  private next = 0;
  private used = 0;
  private alive = 0;
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly fwd = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly left = new THREE.Vector3();

  /** `material`: share the traffic material (Lambert with vertex colours) so no shader compiles at a crash. */
  constructor(parent: THREE.Object3D, material: THREE.Material = new THREE.MeshLambertMaterial({ vertexColors: true }), capacity = GLASS_SHARDS_MAX) {
    this.capacity = capacity;
    this.s = new Float32Array(capacity * SHARD_STRIDE);
    for (let i = 0; i < capacity; i++) this.s[i * SHARD_STRIDE + 13] = -1;
    this.mesh = new THREE.InstancedMesh(chipGeometry(), material, capacity);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.setColorAt(0, this.c.set(0xffffff));
    parent.add(moving(this.mesh));
  }

  /** Chips per burst: GLASS_SHARDS_LOW on the Low tier, GLASS_SHARDS otherwise. */
  setPerBurst(n: number): void {
    this.perBurst = Math.max(0, Math.min(this.capacity, Math.floor(n)));
  }

  /**
   * A windshield bursts on a car at `pos`/`rot` (body origin, render coordinates) moving at `vel` (its
   * pre-impact velocity): chips leave the windshield carried by the car's speed, thrown forward and up,
   * and settle on a floor at `floorY` (default: the road under a car on its wheels). Same seed, same burst.
   */
  burst(pos: THREE.Vector3, rot: THREE.Quaternion, vel: THREE.Vector3, seed: number, floorY = pos.y - PLAYER_REST_HEIGHT, car: CarId = DEFAULT_CAR, shift = 0): void {
    this.shift = shift;
    const [br, bl, tl, tr] = windscreenOf(car);
    seedRng(seed);
    this.fwd.set(0, 0, 1).applyQuaternion(rot);
    this.up.set(0, 1, 0).applyQuaternion(rot);
    this.left.set(1, 0, 0).applyQuaternion(rot);
    const s = this.s;
    for (let k = 0; k < this.perBurst; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.capacity;
      if (this.used < this.capacity) this.used++;
      const o = i * SHARD_STRIDE;
      // Most come from round the hole, some from everywhere.
      const wide = rand() < 0.3, across = wide ? range(0.05, 0.95) : Math.min(0.97, Math.max(0.03, CRACK_IMPACT_U + this.shift + range(-0.2, 0.2))), up = range(0, 1);
      this.p.lerpVectors(br, bl, across).lerp(this.axis.lerpVectors(tr, tl, across), up).applyQuaternion(rot).add(pos);
      s[o] = this.p.x; s[o + 1] = this.p.y; s[o + 2] = this.p.z;
      this.v.copy(vel).multiplyScalar(range(0.7, 1))
        .addScaledVector(this.fwd, range(1, 4))
        .addScaledVector(this.up, range(0.5, 3))
        .addScaledVector(this.left, range(-2, 2));
      s[o + 3] = this.v.x; s[o + 4] = this.v.y; s[o + 5] = this.v.z;
      this.axis.set(range(-1, 1), range(-1, 1), range(-1, 1));
      if (this.axis.lengthSq() < 1e-6) this.axis.set(0, 1, 0);
      this.axis.normalize();
      s[o + 6] = this.axis.x; s[o + 7] = this.axis.y; s[o + 8] = this.axis.z;
      s[o + 9] = range(0, Math.PI * 2);
      s[o + 10] = range(6, 22);
      s[o + 11] = Math.min(floorY, this.p.y);
      s[o + 12] = rand() < 0.35 ? range(0.045, 0.085) : range(0.014, 0.036);
      s[o + 13] = 0;
      this.mesh.setColorAt(i, this.c.copy(GLASS_TINT).multiplyScalar(range(0.75, 1.25)));
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Step the chips and place their instances (call every frame; cheap when none are alive). */
  update(dt: number): void {
    if (this.used === 0) return;
    const s = this.s;
    this.alive = stepShards(s, this.used, dt);
    if (this.alive === 0) {
      this.used = 0;
      this.next = 0;
      this.mesh.count = 0;
      this.mesh.visible = false;
      return;
    }
    for (let i = 0; i < this.used; i++) {
      const o = i * SHARD_STRIDE;
      const age = s[o + 13];
      let size = 0;
      if (age >= 0) {
        const left = SHARD_LIFE_S - age;
        size = s[o + 12] * (left < SHARD_FADE_S ? left / SHARD_FADE_S : 1);
      }
      this.p.set(s[o], s[o + 1] + size * 0.2, s[o + 2]);
      this.axis.set(s[o + 6], s[o + 7], s[o + 8]);
      this.q.setFromAxisAngle(this.axis, s[o + 9]);
      this.sc.set(size, size, size);
      this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.sc));
    }
    this.mesh.count = this.used;
    this.mesh.visible = true;
    sendFirst(this.mesh.instanceMatrix, this.used * 16);
  }

  /** Follow a floating-origin shift (render z of everything moves by dz). */
  shiftZ(dz: number): void {
    for (let i = 0; i < this.used; i++) this.s[i * SHARD_STRIDE + 2] += dz;
  }

  /** Remove every chip (new run). */
  clear(): void {
    for (let i = 0; i < this.capacity; i++) this.s[i * SHARD_STRIDE + 13] = -1;
    this.used = this.next = this.alive = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** Chips alive after the last update. */
  get active(): number {
    return this.alive;
  }
}
