// Windshield damage (P4, plan 5.5): a cracked windshield after a hard hit, a shattered one and a burst
// of glass shards on a crash. Cheap on every tier:
// - Two crack textures (512 x 256 RGBA, alpha = the crack mask) drawn once at load from a fixed seed,
//   shared by the cockpit overlay and the exterior overlays. Nothing is built at the moment of a hit.
// - Exterior: one instanced quad mesh per state on the front of the cabin glass (cracked, shattered),
//   drawn only while some car has that state: 0-2 draw calls.
// - Shards: one instanced mesh of small glass chips for every burst (ring buffer, Low bursts 24 chips,
//   others 64), simulated with a few lines of ballistic maths over a preallocated Float32Array. The
//   chips use the traffic material's shader (Lambert, vertex and instance colours): no new shader.
// - warmCrashEffects() compiles the overlay shaders and uploads the textures at load, so the first
//   crash doesn't stall a frame.
// Texture u runs across the car toward +X (its left, the driver's side), v from bottom to top.
// No allocation per frame.
import * as THREE from 'three';
import { CAR_IDS, DEFAULT_CAR, type CarId } from '../vehicle/cars';
import { playerCar } from './carModel';
import { PLAYER_REST_HEIGHT } from './ghostWreck';

/** Windshield states: intact, cracked (hard hit), shattered (crash). */
export const INTACT = 0;
export const CRACKED = 1;
export const SHATTERED = 2;
export type WindshieldState = typeof INTACT | typeof CRACKED | typeof SHATTERED;

/** Crack texture size, and the impact point in texture space (in front of the driver). */
export const CRACK_W = 512;
export const CRACK_H = 256;
export const CRACK_IMPACT_U = 0.72;
export const CRACK_IMPACT_V = 0.5;
/** Seed of the shared crack textures (any; fixed so the look never changes between loads). */
const CRACK_SEED = 20261212;

// ---------------------------------------------------------------- crack masks (pure)

/** mulberry32 over a module-level state: no allocation (crack drawing and shard bursts). */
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

let maskW = 0, maskH = 0;
let mask: Uint8Array = new Uint8Array(0);

function plot(x: number, y: number, a: number): void {
  const xi = Math.round(x), yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= maskW || yi >= maskH) return;
  const i = yi * maskW + xi;
  if (mask[i] < a) mask[i] = a;
}

/** A straight crack segment, `width` 1 or 2 pixels. */
function line(x0: number, y0: number, x1: number, y1: number, a: number, width: number): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(len * 2));
  for (let s = 0; s <= steps; s++) {
    const x = x0 + ((x1 - x0) * s) / steps, y = y0 + ((y1 - y0) * s) / steps;
    plot(x, y, a);
    if (width > 1) {
      plot(x + 1, y, a);
      plot(x, y + 1, a);
    }
  }
}

/** A jagged crack from (x, y) heading `angle` for `length` pixels; may branch. */
function crack(x: number, y: number, angle: number, length: number, a0: number, wide: number, branches: number): void {
  let done = 0;
  while (done < length) {
    const seg = Math.min(length - done, range(7, 15));
    angle += range(-0.3, 0.3);
    const nx = x + Math.cos(angle) * seg, ny = y + Math.sin(angle) * seg;
    const a = Math.round(a0 * (1 - 0.4 * (done / length)));
    line(x, y, nx, ny, a, done < wide ? 2 : 1);
    if (branches > 0 && rand() < 0.22) {
      crack(nx, ny, angle + (rand() < 0.5 ? -1 : 1) * range(0.4, 0.9), (length - done) * range(0.25, 0.5), a * 0.85, 0, branches - 1);
    }
    x = nx;
    y = ny;
    done += seg;
  }
}

/** A broken ring of short jagged segments round (cx, cy). */
function ring(cx: number, cy: number, r: number, a: number, gaps: number): void {
  const n = Math.max(8, Math.round(r / 5));
  let px = 0, py = 0;
  for (let i = 0; i <= n; i++) {
    const ang = (i / n) * Math.PI * 2;
    const rr = r * range(0.85, 1.15);
    const x = cx + Math.cos(ang) * rr, y = cy + Math.sin(ang) * rr;
    if (i > 0 && rand() > gaps) line(px, py, x, y, a, 1);
    px = x;
    py = y;
  }
}

function star(cx: number, cy: number, radius: number, a: number): void {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy <= radius * radius) plot(cx + dx, cy + dy, a);
    }
  }
}

/**
 * Draw a crack mask (alpha 0..255 per pixel, row 0 = bottom) into `out` (w * h): CRACKED is a star of
 * cracks round the impact point with clear glass elsewhere; SHATTERED is a dense web reaching the edges
 * over a milky haze. Deterministic for a seed. Called at load only.
 */
export function drawCrackMask(kind: typeof CRACKED | typeof SHATTERED, seed: number, w: number, h: number, out: Uint8Array): Uint8Array {
  maskW = w;
  maskH = h;
  mask = out;
  out.fill(0);
  seedRng(seed);
  const cx = CRACK_IMPACT_U * (w - 1), cy = CRACK_IMPACT_V * (h - 1);
  const scale = w / CRACK_W;
  if (kind === SHATTERED) {
    for (let i = 0; i < out.length; i++) out[i] = 22 + Math.floor(rand() * 18);
    const n = 18;
    for (let i = 0; i < n; i++) {
      crack(cx, cy, (i / n) * Math.PI * 2 + range(-0.12, 0.12), range(260, 420) * scale, 235, 60 * scale, 3);
    }
    for (const r of [10, 22, 38, 58, 84, 118]) ring(cx, cy, r * scale, 200, 0.15);
    // A second, smaller impact on the passenger side.
    const sx = 0.3 * (w - 1), sy = 0.42 * (h - 1);
    for (let i = 0; i < 10; i++) crack(sx, sy, (i / 10) * Math.PI * 2 + range(-0.2, 0.2), range(60, 160) * scale, 215, 20 * scale, 2);
    for (const r of [8, 20, 36]) ring(sx, sy, r * scale, 185, 0.25);
    // Crazing: short random cracks round the main impact.
    for (let i = 0; i < 90; i++) {
      const ang = rand() * Math.PI * 2, d = range(4, 70) * scale;
      const x = cx + Math.cos(ang) * d, y = cy + Math.sin(ang) * d;
      line(x, y, x + range(-6, 6) * scale, y + range(-6, 6) * scale, 190, 1);
    }
    star(cx, cy, Math.round(7 * scale), 240);
    star(sx, sy, Math.round(4 * scale), 230);
  } else {
    const n = 11;
    for (let i = 0; i < n; i++) {
      crack(cx, cy, (i / n) * Math.PI * 2 + range(-0.2, 0.2), range(55, 150) * scale, 230, 25 * scale, 2);
    }
    for (const r of [12, 26]) ring(cx, cy, r * scale, 200, 0.3);
    star(cx, cy, Math.round(4 * scale), 240);
  }
  return out;
}

export interface GlassTextures { cracked: THREE.DataTexture; shattered: THREE.DataTexture }
let textures: GlassTextures | null = null;

function maskTexture(kind: typeof CRACKED | typeof SHATTERED): THREE.DataTexture {
  const m = drawCrackMask(kind, CRACK_SEED, CRACK_W, CRACK_H, new Uint8Array(CRACK_W * CRACK_H));
  const data = new Uint8Array(CRACK_W * CRACK_H * 4);
  for (let i = 0; i < m.length; i++) {
    data[i * 4] = 236;
    data[i * 4 + 1] = 243;
    data[i * 4 + 2] = 247;
    data[i * 4 + 3] = m[i];
  }
  const tex = new THREE.DataTexture(data, CRACK_W, CRACK_H, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** The two crack textures, built on first use and shared (cockpit and exterior). */
export function glassTextures(): GlassTextures {
  if (!textures) textures = { cracked: maskTexture(CRACKED), shattered: maskTexture(SHATTERED) };
  return textures;
}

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
export function warmCrashEffects(renderer: THREE.WebGLRenderer, passes: readonly (readonly [THREE.Object3D, THREE.Camera])[], hdr = false): void {
  const t = glassTextures();
  renderer.initTexture(t.cracked);
  renderer.initTexture(t.shattered);
  const target = new THREE.WebGLRenderTarget(16, 16);
  const before = renderer.getRenderTarget();
  const shown: THREE.InstancedMesh[] = [];
  const counts: number[] = [];
  const effects: THREE.Mesh[] = [];
  for (const [scene, camera] of passes) {
    scene.traverse((o) => {
      const im = o as THREE.InstancedMesh;
      if (o.userData.warm && !o.visible) { effects.push(o as THREE.Mesh); o.visible = true; return; }
      if (!im.isInstancedMesh || im.visible) return;
      shown.push(im);
      counts.push(im.count);
      im.visible = true;
      if (im.count === 0) im.count = 1;
    });
    renderer.setRenderTarget(hdr ? target : before);
    renderer.compile(scene, camera);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    for (let i = 0; i < shown.length; i++) {
      shown[i].visible = false;
      shown[i].count = counts[i];
    }
    for (const e of effects) e.visible = false;
    shown.length = counts.length = effects.length = 0;
  }
  renderer.setRenderTarget(before);
  target.dispose();
}

// ---------------------------------------------------------------- exterior overlays

const screens = new Map<CarId, THREE.Vector3[]>();
/** A player car's windscreen, car-local (body origin), a finger's width in front of its glass: bottom right, bottom left, top left, top right. */
export function windscreenOf(car: CarId): readonly THREE.Vector3[] {
  let c = screens.get(car);
  if (!c) {
    const [a, b, d] = playerCar(car).windscreen, out = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize().multiplyScalar(0.012);
    c = playerCar(car).windscreen.map((p) => p.clone().add(out).add(new THREE.Vector3(0, -PLAYER_REST_HEIGHT, 0)));
    screens.set(car, c);
  }
  return c;
}

/** A two-sided quad (seen from outside, and through the cabin glass from behind). */
function windshieldQuad(car: CarId): THREE.BufferGeometry {
  const [br, bl, tl, tr] = windscreenOf(car);
  const g = new THREE.BufferGeometry();
  // u grows toward +X (the car's left, the driver's side); v from bottom to top.
  g.setAttribute('position', new THREE.Float32BufferAttribute([br, bl, tl, br, tl, tr].flatMap((p) => p.toArray()), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
  g.computeVertexNormals();
  return g;
}

/**
 * Cracked and shattered windshields of player cars in the world pass (the car the camera sits in shows
 * its own through Cockpit.setWindshield). Fill per frame: begin, add per damaged car, end.
 */
export class WindshieldDecals {
  /** Cracked and shattered, for each car of CAR_IDS. */
  private readonly meshes: THREE.InstancedMesh[];
  private readonly materials: THREE.MeshBasicMaterial[];
  private readonly counts: number[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly one = new THREE.Vector3(1, 1, 1);

  constructor(parent: THREE.Object3D, capacity: number) {
    const t = glassTextures();
    // Unlit, so the cracks read the same from the front and through the cabin from behind (chase view).
    const mats = [t.cracked, t.shattered].map((map) => new THREE.MeshBasicMaterial({ map, color: 0xd5dde2, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.materials = mats;
    this.meshes = CAR_IDS.flatMap((car) => mats.map((mat) => ({ car, mat }))).map(({ car, mat }) => {
      const im = new THREE.InstancedMesh(windshieldQuad(car), mat, capacity);
      this.counts.push(0);
      im.count = 0;
      im.visible = false;
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = false;
      im.renderOrder = 2; // after the cabin glass (1)
      parent.add(im);
      return im;
    });
  }

  /** The cracks are unlit: give them the light of the moment (1: full daylight). */
  setLight(k: number): void {
    for (const m of this.materials) m.color.setHex(0xd5dde2).multiplyScalar(k);
  }

  begin(): void {
    this.counts.fill(0);
  }

  /** A car (body-origin pose, render coordinates) whose windshield is in `state` (INTACT adds nothing). */
  add(pos: THREE.Vector3, rot: THREE.Quaternion, state: WindshieldState, car: CarId = DEFAULT_CAR): void {
    if (state !== CRACKED && state !== SHATTERED) return;
    const k = CAR_IDS.indexOf(car) * 2 + state - 1;
    const im = this.meshes[k];
    if (this.counts[k] >= im.instanceMatrix.count) return;
    im.setMatrixAt(this.counts[k]++, this.m.compose(pos, rot, this.one));
  }

  end(): void {
    for (let k = 0; k < this.meshes.length; k++) {
      const im = this.meshes[k];
      im.count = this.counts[k];
      im.visible = this.counts[k] > 0;
      if (im.visible) im.instanceMatrix.needsUpdate = true;
    }
  }
}

// ---------------------------------------------------------------- shards

/** Chips per burst: Low tier, other tiers. */
export const GLASS_SHARDS_LOW = 24;
export const GLASS_SHARDS = 64;
/** Chips in the pool (bursts overwrite the oldest). */
export const GLASS_SHARDS_MAX = 96;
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
    parent.add(this.mesh);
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
  burst(pos: THREE.Vector3, rot: THREE.Quaternion, vel: THREE.Vector3, seed: number, floorY = pos.y - PLAYER_REST_HEIGHT, car: CarId = DEFAULT_CAR): void {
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
      const across = range(0.05, 0.95), up = range(0, 1);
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
      s[o + 12] = range(0.025, 0.06);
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
    this.mesh.instanceMatrix.needsUpdate = true;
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
