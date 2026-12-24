// Ghost wrecks (P4, plan 5.5): a crashed player's car or a traffic car someone else claimed, on the
// screens that don't simulate it. The car coasts from a known state (the crash event's, or the claim's)
// with a closed-form model, so any playback time gives the same pose without integrating per frame:
// - horizontal slide along the start velocity, slowed by friction plus drag (dv/dt = -A - k v), which
//   reaches exact rest at a finite time; at a barrier (median or guardrail) it goes on along it;
// - yaw spin about world +Y slowing the same way; tilt (roll and pitch) eases back upright over
//   WRECK_SETTLE_S, keeping the heading, so the car ends on its wheels;
// - height: a ballistic fall from the start, never below the road plus the car's rest height (a start
//   lower than that is eased up to it over the settle time, never sunk below the road).
// No allocation (writes into `out`). World coordinates in and out, like BodyState.
//
// GhostWreckView draws them faded: one instanced mesh per traffic model plus one for player cars, so
// each kind present costs one draw call (none when there are no ghost wrecks).
import * as THREE from 'three';
import type { BodyMotion, BodyState, CrashReport } from '../net/protocol';
import { MODELS } from '../traffic/conveyor';
import { PALETTE } from '../traffic/trafficRenderer';
import { BARRIER_WALLS } from '../world/chunkGeometry';
import { SHAPES } from '../vehicle/shapes';
import { CAR_IDS, DEFAULT_CAR, type CarId } from '../vehicle/cars';
import { LOOKS, lookOf, playerCar, trafficCar } from './carModel';
import { readyLevel } from './playerModels';
import { policed } from './policeGlsl';
import { dented } from './worldShading';

/** Sliding friction (m/s^2) and drag (1/s) of a wreck, fitted to simulated ones (temp/tools/wreckfit.ts): a player's car, whose wheels lock, and a traffic car that was hit.
 * Half of them come to rest within 5 m of it, one in ten is 12 m off: what is left, the player who simulates the wreck tells (game/wreckNotes.ts). */
export const WRECK_SLIDE = { player: { friction: 7, drag: 0.2 }, traffic: { friction: 7, drag: 0.1 } };
/** What `model` is for a player's car: less than 0 (a traffic model: 0 and more). */
export const playerKind = (car: CarId): number => -1 - CAR_IDS.indexOf(car);
/** `model`: traffic model, or a player's car (playerKind). */
export const slideOf = (model: number): { friction: number; drag: number } => (model < 0 ? WRECK_SLIDE.player : WRECK_SLIDE.traffic);
/** Same for the yaw spin (rad/s^2, 1/s). */
export const WRECK_SPIN_FRICTION = 2.5;
export const WRECK_SPIN_DRAG = 0.8;
/** Tilt and a low start ease to upright and rest height over this long, seconds. */
export const WRECK_SETTLE_S = 0.8;
/** Share of the speed into the obstacle that bounces back, and of the slide along it that is kept. */
export const WRECK_RESTITUTION = 0.1;
export const WRECK_SCRAPE_KEEP = 0.7;
const GRAVITY = 9.81;

/** A player car's physics body origin above the road at rest (BODY_ORIGIN_HEIGHT in simulation.ts). */
export const PLAYER_REST_HEIGHT = 0.57;
/** Traffic physics boxes ride this far above the road (RIDE_HEIGHT in trafficPhysics.ts). */
const TRAFFIC_RIDE_HEIGHT = 0.08;

/** Road-facing faces of the median and of the guardrails, metres from the median's centre line (their colliders). */
const MEDIAN_FACE = BARRIER_WALLS[0].halfWidth;
const RAIL_FACE = BARRIER_WALLS[2].offset - BARRIER_WALLS[2].halfWidth;
/** Sizes of the players' cars, as MODELS has them for traffic. */
const PLAYER_BOXES = CAR_IDS.map((id) => ({ width: SHAPES[id].width, height: SHAPES[id].high - SHAPES[id].low, length: SHAPES[id].length }));

/** How far a box turned by q reaches from its centre across a road of sideways slope `slope`, metres along x. */
function reachAcross(box: { width: number; height: number; length: number }, qx: number, qy: number, qz: number, qw: number, slope: number): number {
  // Its axes along the road's normal (1, 0, -slope) / |..|; dividing by the normal's x part once more gives x.
  const w = 1 - 2 * (qy * qy + qz * qz) - slope * 2 * (qx * qz - qw * qy);
  const h = 2 * (qx * qy - qw * qz) - slope * 2 * (qy * qz + qw * qx);
  const l = 2 * (qx * qz + qw * qy) - slope * (1 - 2 * (qx * qx + qy * qy));
  return (Math.abs(w) * box.width + Math.abs(h) * box.height + Math.abs(l) * box.length) / 2;
}

/** A traffic car's physics box centre above the road at rest: where drawTraffic puts the model's wheels on the road. */
export function trafficRestHeight(model: number): number {
  const m = MODELS[model] ?? MODELS[0];
  return m.height / 2 + TRAFFIC_RIDE_HEIGHT;
}

export function newBodyState(): BodyState {
  return { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 };
}

/**
 * Closed-form decay under dv/dt = -a - k v from speed s0 >= 0: distance covered by time t (clamped to
 * the stop time), written to decay.d, and speed at t, written to decay.s.
 */
const decay = { d: 0, s: 0 };
function decayAt(s0: number, a: number, k: number, t: number): void {
  if (s0 <= 0) {
    decay.d = decay.s = 0;
    return;
  }
  const c = s0 + a / k;
  const stop = Math.log(1 + (k * s0) / a) / k;
  const te = t < stop ? t : stop;
  const e = Math.exp(-k * te);
  decay.d = (c * (1 - e)) / k - (a / k) * te;
  decay.s = t < stop ? c * e - a / k : 0;
  if (decay.s < 0) decay.s = 0;
}

function stopTime(s0: number, a: number, k: number): number {
  return s0 > 0 ? Math.log(1 + (k * s0) / a) / k : 0;
}

const smoothstep = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** Seconds until the slide and the spin have stopped and the car is upright (a fall may add a little). */
export function ghostWreckRestTime(state: BodyState, model = -1): number {
  const on = slideOf(model), slide = stopTime(Math.hypot(state.vx, state.vz), on.friction, on.drag);
  const spin = stopTime(Math.abs(state.wy), WRECK_SPIN_FRICTION, WRECK_SPIN_DRAG);
  return Math.max(slide, spin, WRECK_SETTLE_S);
}

/**
 * The wreck's state `tSeconds` after `state` (t < 0 counts as 0). `roadY(z)` is the road surface height
 * at world z (null: flat, at the start's rest height below the start). `restHeight`: the body origin's
 * height above the road when resting on its wheels (PLAYER_REST_HEIGHT, or trafficRestHeight(model)).
 * `roadX(z)`: x of the median's centre line; with it the whole car (`model`: traffic model, or playerKind)
 * stays between the barriers of its carriageway, however it turns.
 * Writes position, rotation, velocity and spin into `out` and returns it.
 */
export function ghostWreckPose(
  state: BodyState, tSeconds: number, roadY: ((z: number) => number) | null | undefined, out: BodyState,
  restHeight = PLAYER_REST_HEIGHT, roadX: ((z: number) => number) | null = null, model = -1,
): BodyState {
  const t = tSeconds > 0 && Number.isFinite(tSeconds) ? tSeconds : 0;
  // Horizontal slide along the start direction.
  const s0 = Math.hypot(state.vx, state.vz);
  const ux = s0 > 1e-9 ? state.vx / s0 : 0, uz = s0 > 1e-9 ? state.vz / s0 : 0;
  const on = slideOf(model);
  decayAt(s0, on.friction, on.drag, t);
  let px = state.px + ux * decay.d;
  const pz = state.pz + uz * decay.d;
  const speed = decay.s;

  // Yaw spin about world +Y.
  const w0 = Math.abs(state.wy), wSign = state.wy < 0 ? -1 : 1;
  decayAt(w0, WRECK_SPIN_FRICTION, WRECK_SPIN_DRAG, t);
  const yaw = wSign * decay.d, yawRate = wSign * decay.s;

  // Height: ballistic from the start, floored at the road plus the (eased) clearance.
  const settle = smoothstep(t / WRECK_SETTLE_S);
  const road0 = roadY ? roadY(state.pz) : state.py - restHeight;
  let c0 = state.py - road0;
  if (!(c0 > 0)) c0 = 0;
  if (c0 > restHeight) c0 = restHeight;
  const floor = (roadY ? roadY(pz) : road0) + c0 + (restHeight - c0) * settle;
  const yb = state.py + state.vy * t - 0.5 * GRAVITY * t * t;
  // Beside a high bridge it is already below the road: it goes on falling, there is no road under it and no rail beside it.
  const fell = roadY !== null && roadY !== undefined && state.py < road0 - 1.5;
  const airborne = fell || yb > floor;

  // Rotation: slerp(q0, upright(q0), settle), then the yaw turn premultiplied (world frame).
  let qx = state.qx, qy = state.qy, qz = state.qz, qw = state.qw;
  const n = Math.hypot(qx, qy, qz, qw) || 1;
  qx /= n; qy /= n; qz /= n; qw /= n;
  if (settle > 0) {
    // Heading of the forward axis; for a car pointing straight up or down, of the right axis.
    const fx = 2 * (qx * qz + qw * qy), fz = 1 - 2 * (qx * qx + qy * qy);
    const psi = Math.hypot(fx, fz) > 0.2
      ? Math.atan2(fx, fz)
      : Math.atan2(-2 * (qx * qz - qw * qy), 1 - 2 * (qy * qy + qz * qz));
    const ux2 = 0, uy2 = Math.sin(psi / 2), uz2 = 0, uw2 = Math.cos(psi / 2);
    // Slerp along the shorter arc.
    let dot = qx * ux2 + qy * uy2 + qz * uz2 + qw * uw2;
    let bx = ux2, by = uy2, bz = uz2, bw = uw2;
    if (dot < 0) { dot = -dot; bx = -bx; by = -by; bz = -bz; bw = -bw; }
    let ka: number, kb: number;
    if (dot > 0.9995) {
      ka = 1 - settle;
      kb = settle;
    } else {
      const th = Math.acos(dot), sn = Math.sin(th);
      ka = Math.sin((1 - settle) * th) / sn;
      kb = Math.sin(settle * th) / sn;
    }
    qx = qx * ka + bx * kb; qy = qy * ka + by * kb; qz = qz * ka + bz * kb; qw = qw * ka + bw * kb;
    const m = Math.hypot(qx, qy, qz, qw) || 1;
    qx /= m; qy /= m; qz /= m; qw /= m;
  }
  if (yaw !== 0) {
    // (0, sy, 0, cy) * q
    const sy = Math.sin(yaw / 2), cy = Math.cos(yaw / 2);
    const nx = cy * qx + sy * qz, ny = cy * qy + sy * qw, nz = cy * qz - sy * qx, nw = cy * qw - sy * qy;
    qx = nx; qy = ny; qz = nz; qw = nw;
  }

  if (roadX && !fell) {
    // Between the barriers of the side it started on. How far it was into one at the start (a crash pose touches
    // it, or lies beyond) it may stay: no jump back.
    const box = MODELS[model] ?? PLAYER_BOXES[-1 - model] ?? PLAYER_BOXES[0];
    const n0 = Math.hypot(state.qx, state.qy, state.qz, state.qw) || 1;
    const slope0 = (roadX(state.pz + 1) - roadX(state.pz - 1)) / 2, slope = (roadX(pz + 1) - roadX(pz - 1)) / 2;
    const reach0 = reachAcross(box, state.qx / n0, state.qy / n0, state.qz / n0, state.qw / n0, slope0);
    const reach = reachAcross(box, qx, qy, qz, qw, slope);
    const wide0 = Math.hypot(1, slope0), wide = Math.hypot(1, slope);
    let start = state.px - roadX(state.pz);
    const side = start < 0 ? -1 : 1;
    start *= side;
    const inner = MEDIAN_FACE * wide + reach - Math.max(0, MEDIAN_FACE * wide0 + reach0 - start);
    const outer = RAIL_FACE * wide - reach + Math.max(0, start - (RAIL_FACE * wide0 - reach0));
    const centre = roadX(pz);
    const off = (px - centre) * side;
    px = centre + side * (off < inner ? inner : off > outer ? outer : off);
  }

  out.px = px;
  out.py = airborne ? yb : floor;
  out.pz = pz;
  out.qx = qx; out.qy = qy; out.qz = qz; out.qw = qw;
  out.vx = ux * speed;
  out.vy = airborne ? state.vy - GRAVITY * t : 0;
  out.vz = uz * speed;
  out.wx = 0;
  out.wy = yawRate;
  out.wz = 0;
  return out;
}

/**
 * The state a crashed car's ghost coasts from: the crash report's pose with the motion after the impact
 * (`after`) when the crash came with it. Without it an estimate: the pre-impact velocity with the part into the
 * obstacle taken out (a small bounce back) and some of the slide along it scraped off, spin kept (right for a
 * wall, far off for a car that drives on). Writes a plain BodyState into `out` (no impact direction).
 */
export function crashWreckStart(crash: CrashReport, out: BodyState, after: BodyMotion | null = null): BodyState {
  out.px = crash.px; out.py = crash.py; out.pz = crash.pz;
  out.qx = crash.qx; out.qy = crash.qy; out.qz = crash.qz; out.qw = crash.qw;
  if (after) {
    out.vx = after.vx; out.vy = after.vy; out.vz = after.vz;
    out.wx = 0; out.wy = after.wy; out.wz = 0;
    return out;
  }
  out.wx = crash.wx; out.wy = crash.wy; out.wz = crash.wz;
  let vx = crash.vx, vy = crash.vy, vz = crash.vz;
  const dl = Math.hypot(crash.dx, crash.dy, crash.dz);
  if (dl > 1e-9) {
    const dx = crash.dx / dl, dy = crash.dy / dl, dz = crash.dz / dl;
    const vn = vx * dx + vy * dy + vz * dz;
    if (vn > 0) {
      // Normal part: reversed and scaled by the restitution; tangential part: partly scraped off.
      const nx = vn * dx, ny = vn * dy, nz = vn * dz;
      vx = (vx - nx) * WRECK_SCRAPE_KEEP - nx * WRECK_RESTITUTION;
      vy = (vy - ny) * WRECK_SCRAPE_KEEP - ny * WRECK_RESTITUTION;
      vz = (vz - nz) * WRECK_SCRAPE_KEEP - nz * WRECK_RESTITUTION;
    }
  }
  out.vx = vx; out.vy = vy; out.vz = vz;
  return out;
}

// ---------------------------------------------------------------- view

/** Ghost wrecks, and player cars nobody can hit, show this share of their pixels (worldShading.ts, KD_FADE). */
export const GHOST_OPACITY = 0.7;

/** Render pose of a BodyState: world z minus the floating origin; rotation normalised. */
export function bodyStateToRender(s: BodyState, originZ: number, pos: THREE.Vector3, rot: THREE.Quaternion): void {
  pos.set(s.px, s.py, s.pz - originZ);
  rot.set(s.qx, s.qy, s.qz, s.qw).normalize();
}

/** The slot of MODELS each of LOOKS belongs to (a roadster and a taxi drive in a sedan's slot, a pickup in an SUV's). */
const SLOT_OF_LOOK = LOOKS.map((look, i) => (look === 'roadster' || look === 'taxi' ? 1 : look === 'pickup' || look === 'crossover' ? 2 : i));

/** A whole car with its origin `originUp` above the road, where physics has it. */
function lowered(car: THREE.BufferGeometry, originUp: number): THREE.BufferGeometry {
  const g = car.clone().translate(0, -originUp, 0);
  g.computeBoundingBox();
  return g;
}

/**
 * Faded wrecks: crashed players' cars and traffic cars claimed by someone else, at poses from
 * ghostWreckPose (converted with bodyStateToRender). Fill per frame: begin, add..., end.
 */
export class GhostWreckView {
  /** One per look of traffic (LOOKS order), then the players' cars (CAR_IDS order). */
  readonly meshes: THREE.InstancedMesh[] = [];
  private readonly counts: number[] = [];
  private readonly palette = PALETTE.map((c) => new THREE.Color(c));
  private readonly m = new THREE.Matrix4();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly c = new THREE.Color();
  private readonly dentC = new THREE.Color();

  constructor(parent: THREE.Object3D, capacityPerKind = 8, material: THREE.Material = new THREE.MeshLambertMaterial({
    vertexColors: true, opacity: GHOST_OPACITY,
  })) {
    const geos = LOOKS.map((look, i) => lowered(trafficCar(look).near, trafficRestHeight(SLOT_OF_LOOK[i])));
    for (const id of CAR_IDS) geos.push(lowered(playerCar(id).whole, PLAYER_REST_HEIGHT));
    for (const geo of geos) {
      const im = new THREE.InstancedMesh(geo, material, capacityPerKind);
      im.count = 0;
      im.visible = false;
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = false;
      im.setColorAt(0, this.c.set(0xffffff));
      parent.add(im);
      this.meshes.push(im);
      this.counts.push(0);
    }
  }

  /** The players' cars in the detail of the quality level (0 High to 2 Low), as far as it is here. */
  setDetail(level: number): void {
    CAR_IDS.forEach((id, i) => {
      const from = playerCar(id, readyLevel(id, level)).whole;
      if (from === this.shown[i]) return;
      this.shown[i] = from;
      this.meshes[LOOKS.length + i].geometry = this.copyOf(from);
    });
  }
  /** Makes a car that has just come ready to be shown as a wreck: some milliseconds, in a picture of their own. */
  prepare(id: CarId, level: number): void { this.copyOf(playerCar(id, readyLevel(id, level)).whole); }
  private copyOf(from: THREE.BufferGeometry): THREE.BufferGeometry {
    let g = this.made.get(from);
    if (!g) this.made.set(from, (g = lowered(from, PLAYER_REST_HEIGHT)));
    return g;
  }
  private readonly shown: (THREE.BufferGeometry | null)[] = CAR_IDS.map(() => null);
  /** Each made once, whatever is changed in the settings: the graphics card keeps them. */
  private readonly made = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();

  /** Shadow maps on: they throw shadows like every other car. */
  setShadows(cast: boolean): void {
    for (const im of this.meshes) im.castShadow = cast;
  }

  begin(): void {
    for (let i = 0; i < this.counts.length; i++) this.counts[i] = 0;
  }

  /**
   * A traffic car: its physics box centre and rotation (render coordinates), model, number (for its look) and palette index.
   * `hit`: its rear is pushed in. False if it was not added (that model's slots are full this frame, or no such model).
   */
  addTraffic(model: number, id: number, colorIndex: number, pos: THREE.Vector3, rot: THREE.Quaternion, hit = true): boolean {
    if (model < 0 || model >= MODELS.length) return false;
    const n = this.palette.length;
    return this.put(lookOf(model, id), pos, rot, this.dent(this.palette[((colorIndex % n) + n) % n], 0, hit ? 0.8 : 0));
  }

  /** A player's car, its front pushed in: its body origin and rotation (render coordinates), body colour; `police`: the slot of a police car, or -1. False if full. */
  addPlayer(pos: THREE.Vector3, rot: THREE.Quaternion, color: number, car: CarId = DEFAULT_CAR, police = -1): boolean {
    const kind = CAR_IDS.indexOf(car), c = this.dent(this.c.set(color), 1, 0);
    if (police >= 0) c.r = policed(c.r, kind, police, true);
    return this.put(LOOKS.length + kind, pos, rot, c);
  }

  private dent(from: THREE.Color, front: number, rear: number): THREE.Color {
    return this.dentC.setRGB(dented(from.r, front, rear), from.g, from.b);
  }

  end(): void {
    for (let i = 0; i < this.meshes.length; i++) {
      const im = this.meshes[i];
      const n = this.counts[i];
      im.count = n;
      im.visible = n > 0;
      if (n > 0) {
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
    }
  }

  private put(kind: number, pos: THREE.Vector3, rot: THREE.Quaternion, color: THREE.Color): boolean {
    const im = this.meshes[kind];
    const i = this.counts[kind];
    if (i >= im.instanceMatrix.count) return false;
    this.counts[kind] = i + 1;
    im.setMatrixAt(i, this.m.compose(pos, rot, this.one));
    im.setColorAt(i, color);
    return true;
  }
}
