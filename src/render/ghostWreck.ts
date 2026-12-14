// Ghost wrecks (P4, plan 5.5): a crashed player's car or a traffic car someone else claimed, on the
// screens that don't simulate it. The car coasts from a known state (the crash event's, or the claim's)
// with a closed-form model, so any playback time gives the same pose without integrating per frame:
// - horizontal slide along the start velocity, slowed by friction plus drag (dv/dt = -A - k v), which
//   reaches exact rest at a finite time;
// - yaw spin about world +Y slowing the same way; tilt (roll and pitch) eases back upright over
//   WRECK_SETTLE_S, keeping the heading, so the car ends on its wheels;
// - height: a ballistic fall from the start, never below the road plus the car's rest height (a start
//   lower than that is eased up to it over the settle time, never sunk below the road).
// No allocation (writes into `out`). World coordinates in and out, like BodyState.
//
// GhostWreckView draws them faded: one instanced mesh per traffic model plus one for player cars, so
// each kind present costs one draw call (none when there are no ghost wrecks).
import * as THREE from 'three';
import type { BodyState, CrashReport } from '../net/protocol';
import { MODELS } from '../traffic/conveyor';
import { PALETTE } from '../traffic/trafficRenderer';
import { buildCarBody, buildWheel, merge, SHAPES, wheelPositions } from './carModel';

/** Sliding friction (m/s^2) and drag (1/s) of a wreck: ~100 km/h slides ~30 m in ~3 s. */
export const WRECK_SLIDE_FRICTION = 4;
export const WRECK_SLIDE_DRAG = 0.5;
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
export function ghostWreckRestTime(state: BodyState): number {
  const slide = stopTime(Math.hypot(state.vx, state.vz), WRECK_SLIDE_FRICTION, WRECK_SLIDE_DRAG);
  const spin = stopTime(Math.abs(state.wy), WRECK_SPIN_FRICTION, WRECK_SPIN_DRAG);
  return Math.max(slide, spin, WRECK_SETTLE_S);
}

/**
 * The wreck's state `tSeconds` after `state` (t < 0 counts as 0). `roadY(z)` is the road surface height
 * at world z (null: flat, at the start's rest height below the start). `restHeight`: the body origin's
 * height above the road when resting on its wheels (PLAYER_REST_HEIGHT, or trafficRestHeight(model)).
 * Writes position, rotation, velocity and spin into `out` and returns it.
 */
export function ghostWreckPose(
  state: BodyState, tSeconds: number, roadY: ((z: number) => number) | null | undefined, out: BodyState,
  restHeight = PLAYER_REST_HEIGHT,
): BodyState {
  const t = tSeconds > 0 && Number.isFinite(tSeconds) ? tSeconds : 0;
  // Horizontal slide along the start direction.
  const s0 = Math.hypot(state.vx, state.vz);
  const ux = s0 > 1e-9 ? state.vx / s0 : 0, uz = s0 > 1e-9 ? state.vz / s0 : 0;
  decayAt(s0, WRECK_SLIDE_FRICTION, WRECK_SLIDE_DRAG, t);
  const px = state.px + ux * decay.d, pz = state.pz + uz * decay.d;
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
  const airborne = yb > floor;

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
 * The state a crashed car's ghost coasts from: the crash report's pre-impact state with the velocity
 * into the obstacle taken out (a small bounce back) and some of the slide along it scraped off. Pose
 * and spin are kept. Writes a plain BodyState into `out` (no impact direction).
 */
export function crashWreckStart(crash: CrashReport, out: BodyState): BodyState {
  out.px = crash.px; out.py = crash.py; out.pz = crash.pz;
  out.qx = crash.qx; out.qy = crash.qy; out.qz = crash.qz; out.qw = crash.qw;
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

/** Ghost wrecks are drawn at this opacity (the same as faded player cars). */
export const GHOST_OPACITY = 0.35;

/** Render pose of a BodyState: world z minus the floating origin; rotation normalised. */
export function bodyStateToRender(s: BodyState, originZ: number, pos: THREE.Vector3, rot: THREE.Quaternion): void {
  pos.set(s.px, s.py, s.pz - originZ);
  rot.set(s.qx, s.qy, s.qz, s.qw).normalize();
}

/** A whole car (body and wheels) as one geometry, white body for the instance tint, origin `originUp` above the road. */
function wreckGeometry(shapeName: string, wheelWidth: number, originUp: number): THREE.BufferGeometry {
  const shape = SHAPES[shapeName];
  const parts = [buildCarBody(shape, 0, new THREE.Color(0xffffff))];
  const wheel = buildWheel(shape.wheelRadius, wheelWidth, 10);
  for (const [x, y, z] of wheelPositions(shape)) parts.push(wheel.clone().translate(x, y, z));
  const g = merge(parts).translate(0, -originUp, 0);
  g.computeBoundingBox();
  return g;
}

/**
 * Faded wrecks: crashed players' cars and traffic cars claimed by someone else, at poses from
 * ghostWreckPose (converted with bodyStateToRender). Fill per frame: begin, add..., end.
 */
export class GhostWreckView {
  /** One per traffic model (MODELS order), then the player car's (index MODELS.length). */
  readonly meshes: THREE.InstancedMesh[] = [];
  private readonly counts: number[] = [];
  private readonly palette = PALETTE.map((c) => new THREE.Color(c));
  private readonly m = new THREE.Matrix4();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly c = new THREE.Color();

  constructor(parent: THREE.Object3D, capacityPerKind = 8, material: THREE.Material = new THREE.MeshLambertMaterial({
    vertexColors: true, transparent: true, opacity: GHOST_OPACITY, depthWrite: false,
  })) {
    const geos: THREE.BufferGeometry[] = MODELS.map((m, i) => wreckGeometry(m.name, 0.26, trafficRestHeight(i)));
    geos.push(wreckGeometry('player', 0.24, PLAYER_REST_HEIGHT));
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

  begin(): void {
    for (let i = 0; i < this.counts.length; i++) this.counts[i] = 0;
  }

  /**
   * A traffic car: its physics box centre and rotation (render coordinates), model and palette index.
   * False if it was not added (that model's slots are full this frame, or no such model).
   */
  addTraffic(model: number, colorIndex: number, pos: THREE.Vector3, rot: THREE.Quaternion): boolean {
    if (model < 0 || model >= MODELS.length) return false;
    const n = this.palette.length;
    return this.put(model, pos, rot, this.palette[((colorIndex % n) + n) % n]);
  }

  /** A player's car: its body origin and rotation (render coordinates), body colour. False if full. */
  addPlayer(pos: THREE.Vector3, rot: THREE.Quaternion, color: number): boolean {
    return this.put(MODELS.length, pos, rot, this.c.set(color));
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
