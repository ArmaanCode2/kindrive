// Three camera modes: cockpit, close chase and wide chase. Cameras follow the interpolated car pose
// (never the raw physics pose) so the view does not judder between physics steps.
//
// P4 adds two things on top of the modes:
// - Shake: shake(dv) after a hard hit or crash; amplitude from the speed change, decaying to exactly
//   nothing in SHAKE_DECAY_S. Applied to the finished camera each frame, never to the smoothing state,
//   so the path afterwards is the same as without it. The cockpit pass copies the camera, so it shakes too.
// - The ragdoll camera: followRagdoll() makes update() follow a ragdoll's pelvis (setRagdollTarget each
//   frame) from behind and above, smoothed, instead of the car. Meanwhile `mode` reads 'chase' (so the
//   game draws the car's exterior and no cockpit pass), the camera key does nothing, and a mode change
//   is kept for endRagdoll(), which gives the player's own view back.
import * as THREE from 'three';

export type CameraMode = 'cockpit' | 'chase' | 'wide';
export const CAMERA_ORDER: CameraMode[] = ['chase', 'cockpit', 'wide'];

interface ChaseSetup { distance: number; height: number; lookAhead: number; lookHeight: number; fov: number; stiffness: number }

const CHASE: Record<'chase' | 'wide', ChaseSetup> = {
  chase: { distance: 6.2, height: 2.0, lookAhead: 4, lookHeight: 1.0, fov: 64, stiffness: 9 },
  wide: { distance: 11.5, height: 4.4, lookAhead: 6, lookHeight: 1.0, fov: 68, stiffness: 6 },
};

/** Driver's eye in car-local coordinates (left-hand drive: driver sits on the +X side). */
export const DRIVER_EYE = new THREE.Vector3(0.37, 0.47, -0.12);

/** In the car the camera sits a little higher than the eyes and looks a little down: more road, less dash. */
export const COCKPIT_RAISE = 0.05;
const COCKPIT_DOWN = 0.045;

/** Shake lasts this long (envelope (1 - t / SHAKE_DECAY_S)^2), seconds. */
export const SHAKE_DECAY_S = 0.4;
/** Largest shake amplitude, metres (rotation: SHAKE_ROT_PER_M radians per metre of amplitude). */
export const SHAKE_MAX = 0.2;
const SHAKE_ROT_PER_M = 0.3;
/** Speed changes up to this (m/s) don't shake; each m/s above adds SHAKE_PER_MS metres. */
const SHAKE_FLOOR = 2;
const SHAKE_PER_MS = 0.02;

/** Shake amplitude (metres) for a speed change of `dv` m/s: 4 m/s (hard hit) 0.04, 9 m/s (crash) 0.14. */
export function shakeAmplitude(dv: number): number {
  if (!(dv > SHAKE_FLOOR)) return 0;
  return Math.min(SHAKE_MAX, (dv - SHAKE_FLOOR) * SHAKE_PER_MS);
}

/** 1 at the hit, falling to exactly 0 at SHAKE_DECAY_S. */
export function shakeEnvelope(age: number): number {
  if (!(age < SHAKE_DECAY_S)) return 0;
  if (age <= 0) return 1;
  const k = 1 - age / SHAKE_DECAY_S;
  return k * k;
}

/** Camera offset of a shake: position (m, world axes) and small rotations (rad, camera axes). */
export interface ShakeOffset { x: number; y: number; z: number; pitch: number; yaw: number; roll: number }

/** Deterministic shake offset `age` seconds into a shake of `amplitude` metres (sums of sines, no randomness). */
export function shakeOffset(amplitude: number, age: number, out: ShakeOffset): ShakeOffset {
  const a = amplitude * shakeEnvelope(age);
  if (!(a > 0)) {
    out.x = out.y = out.z = out.pitch = out.yaw = out.roll = 0;
    return out;
  }
  const t = age;
  out.x = a * (0.6 * Math.sin(t * 71 + 0.4) + 0.4 * Math.sin(t * 113 + 2.1));
  out.y = a * (0.6 * Math.sin(t * 83 + 1.7) + 0.4 * Math.sin(t * 127 + 0.2));
  out.z = a * (0.6 * Math.sin(t * 67 + 2.9) + 0.4 * Math.sin(t * 101 + 1.0));
  const r = a * SHAKE_ROT_PER_M;
  out.pitch = r * (0.6 * Math.sin(t * 59 + 1.3) + 0.4 * Math.sin(t * 97 + 0.7));
  out.yaw = r * (0.6 * Math.sin(t * 53 + 0.9) + 0.4 * Math.sin(t * 89 + 2.5));
  out.roll = r * (0.6 * Math.sin(t * 61 + 2.2) + 0.4 * Math.sin(t * 107 + 1.6));
  return out;
}

/** Ragdoll camera: horizontal distance behind and height above the pelvis, metres; field of view. */
const RAGDOLL_DISTANCE = 4.2;
const RAGDOLL_HEIGHT = 2.8; // steep enough to look over a car roof between camera and body
const RAGDOLL_LOOK_HEIGHT = 0.3;
const RAGDOLL_FOV = 62;
/** Smoothing rates (1/s): pelvis target, camera position, swing round behind the motion. */
const RAGDOLL_TARGET_RATE = 10;
const RAGDOLL_CAMERA_RATE = 5;
const RAGDOLL_SWING_RATE = 1.5;
/** The camera swings round behind the pelvis's motion only above this horizontal speed, m/s. */
const RAGDOLL_SWING_SPEED = 2;

export class CameraRig {
  mode: CameraMode = 'chase';
  readonly camera: THREE.PerspectiveCamera;
  /** Cockpit eye in car-local coordinates: the driver's, or a passenger seat's (P3). */
  readonly eye = DRIVER_EYE.clone();
  /** How much higher than the eyes the camera in the car sits, metres: the coupe's roof leaves no room for it. */
  eyeRaise = COCKPIT_RAISE;
  /** Degrees added to every view's field of view (settings). */
  fovOffset = 0;
  /**
   * Cockpit view only: a head direction the free-look is added to (a spectator follows the watched
   * driver's head). Yaw positive = left, pitch positive = up, radians.
   */
  baseYaw = 0;
  basePitch = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private readonly smoothed = new THREE.Vector3();
  private initialised = false;
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpF = new THREE.Vector3();
  private readonly tmpTarget = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly lookQ = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly headSway = new THREE.Vector3();
  private readonly prevVel = new THREE.Vector3();
  private readonly accel = new THREE.Vector3();
  // Shake.
  private shakeAmp = 0;
  private shakeAge = 0;
  private readonly shakeOut: ShakeOffset = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 };
  private readonly shakeEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly shakeQ = new THREE.Quaternion();
  // Ragdoll camera.
  private ragdoll = false;
  private ragdollStarted = false;
  private hasRagdollTarget = false;
  private savedMode: CameraMode = 'chase';
  private readonly rRaw = new THREE.Vector3();
  private readonly rTarget = new THREE.Vector3();
  private readonly rPrev = new THREE.Vector3();
  private readonly rVel = new THREE.Vector3();
  private readonly rPos = new THREE.Vector3();
  /** Unit horizontal direction from the pelvis toward the camera. */
  private readonly rBack = new THREE.Vector3(0, 0, -1);
  /** The followed car's horizontal heading at the last car-mode update (the ragdoll camera's first "behind"). */
  private readonly heading = new THREE.Vector3(0, 0, 1);

  constructor(aspect: number, far: number) {
    this.camera = new THREE.PerspectiveCamera(64, aspect, 0.5, far);
  }

  /** Forget smoothing state (new run), so the chase camera does not sweep across the map. Ends the ragdoll camera and any shake. */
  reset(): void {
    if (this.ragdoll) this.endRagdoll();
    this.initialised = false;
    this.headSway.set(0, 0, 0);
    this.prevVel.set(0, 0, 0);
    this.lookYaw = this.lookPitch = 0;
    this.shakeAmp = 0;
  }

  /** Follow a floating-origin shift so the smoothed chase position does not lag across it. */
  shiftZ(dz: number): void {
    this.smoothed.z += dz;
    this.camera.position.z += dz;
    this.rRaw.z += dz;
    this.rTarget.z += dz;
    this.rPrev.z += dz;
    this.rPos.z += dz;
  }

  next(): void {
    if (this.ragdoll) return;
    this.setMode(CAMERA_ORDER[(CAMERA_ORDER.indexOf(this.mode) + 1) % CAMERA_ORDER.length]);
  }

  setMode(mode: CameraMode): void {
    if (this.ragdoll) {
      this.savedMode = mode;
      return;
    }
    if (mode === this.mode) return;
    this.mode = mode;
    this.initialised = false;
  }

  /**
   * Shake after a hard hit or crash: `dv` is the speed change in m/s (snapshot.hardHit, or ~12 for a
   * crash). A new shake replaces the current one only if it is stronger than what is left of it.
   */
  shake(dv: number): void {
    const a = shakeAmplitude(dv);
    if (a <= 0 || a < this.shakeAmp * shakeEnvelope(this.shakeAge)) return;
    this.shakeAmp = a;
    this.shakeAge = 0;
  }

  get shaking(): boolean {
    return this.shakeAmp > 0;
  }

  /**
   * Ragdoll camera on: update() follows the pelvis given by setRagdollTarget (until the first target,
   * the car position it is passed), starting from the current camera position. `mode` reads 'chase'
   * meanwhile; endRagdoll() (or reset()) restores the player's mode.
   */
  followRagdoll(): void {
    if (!this.ragdoll) {
      this.savedMode = this.mode;
      this.mode = 'chase';
    }
    this.ragdoll = true;
    this.ragdollStarted = false;
    this.hasRagdollTarget = false;
  }

  /** The followed pelvis this frame (render coordinates), e.g. from ragdollPelvis(). */
  setRagdollTarget(x: number, y: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    this.rRaw.set(x, y, z);
    this.hasRagdollTarget = true;
  }

  /** Back to the player's camera mode (the chase cameras pick up behind the car at once). */
  endRagdoll(): void {
    if (!this.ragdoll) return;
    this.ragdoll = false;
    this.mode = this.savedMode;
    this.initialised = false;
  }

  get followingRagdoll(): boolean {
    return this.ragdoll;
  }

  /** Free-look angles (yaw positive = left, pitch positive = up), radians. */
  get yaw(): number { return this.lookYaw; }
  get pitch(): number { return this.lookPitch; }

  /** Accumulate free-look; when not looking, ease back to straight ahead. */
  look(dx: number, dy: number, active: boolean, dt: number): void {
    if (active) {
      this.lookYaw = THREE.MathUtils.clamp(this.lookYaw - dx, -2.6, 2.6);
      this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - dy, -0.9, 0.6);
    } else {
      const k = 1 - Math.exp(-6 * dt);
      this.lookYaw += (0 - this.lookYaw) * k;
      this.lookPitch += (0 - this.lookPitch) * k;
    }
  }

  /**
   * Place the camera for this frame.
   * pos/rot: interpolated car pose (render coordinates); vel: car velocity; dt: frame time.
   */
  update(pos: THREE.Vector3, rot: THREE.Quaternion, vel: THREE.Vector3, speed: number, dt: number): void {
    if (this.ragdoll) {
      if (!this.hasRagdollTarget) this.rRaw.copy(pos);
      this.updateRagdoll(dt);
    } else {
      this.updateCar(pos, rot, vel, speed, dt);
    }
    this.applyShake(dt);
  }

  private updateCar(pos: THREE.Vector3, rot: THREE.Quaternion, vel: THREE.Vector3, speed: number, dt: number): void {
    const cam = this.camera;
    // Horizontal heading, kept for the ragdoll camera's first "behind".
    this.tmpF.set(0, 0, 1).applyQuaternion(rot);
    this.tmpF.y = 0;
    if (this.tmpF.lengthSq() > 1e-6) this.heading.copy(this.tmpF).normalize();
    if (this.mode === 'cockpit') {
      const pitch = THREE.MathUtils.clamp(this.basePitch + this.lookPitch - COCKPIT_DOWN, -1.4, 1.4);
      this.euler.set(pitch, this.baseYaw + this.lookYaw, 0);
      this.lookQ.setFromEuler(this.euler);
      // Head sway from low-passed acceleration (small, comfort-limited).
      this.accel.copy(vel).sub(this.prevVel).divideScalar(Math.max(dt, 1e-3));
      this.prevVel.copy(vel);
      const k = 1 - Math.exp(-4 * dt);
      this.tmpV.copy(this.accel).multiplyScalar(-0.0035).clampLength(0, 0.05);
      this.headSway.lerp(this.tmpV, k);
      this.tmpV.set(this.eye.x, this.eye.y + this.eyeRaise, this.eye.z + 0.04);
      cam.position.copy(this.tmpV).applyQuaternion(rot).add(pos).add(this.headSway);
      cam.quaternion.copy(rot).multiply(this.tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.PI)).multiply(this.lookQ);
      cam.fov = 72 + this.fovOffset;
      cam.updateProjectionMatrix();
      return;
    }

    const setup = CHASE[this.mode];
    // Follow behind the car's horizontal heading, rotated by free-look around the car.
    this.tmpF.set(0, 0, 1).applyQuaternion(rot);
    this.tmpF.y = 0;
    if (this.tmpF.lengthSq() < 1e-6) this.tmpF.set(0, 0, 1);
    this.tmpF.normalize().applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.lookYaw);
    const desired = this.tmpV.copy(pos)
      .addScaledVector(this.tmpF, -setup.distance)
      .add(this.tmpTarget.set(0, setup.height - this.lookPitch * 3, 0));
    if (!this.initialised) {
      this.smoothed.copy(desired);
      this.initialised = true;
    } else {
      this.smoothed.lerp(desired, 1 - Math.exp(-setup.stiffness * dt));
    }
    cam.position.copy(this.smoothed);
    this.tmpTarget.copy(pos).addScaledVector(this.tmpF, setup.lookAhead);
    this.tmpTarget.y += setup.lookHeight;
    cam.lookAt(this.tmpTarget);
    cam.fov = setup.fov + this.fovOffset + Math.min(12, Math.max(0, speed - 15) * 0.22);
    cam.updateProjectionMatrix();
  }

  /** Behind and above the (smoothed) pelvis, swinging round behind its motion; free-look orbits. */
  private updateRagdoll(dt: number): void {
    const cam = this.camera;
    if (!this.ragdollStarted) {
      this.ragdollStarted = true;
      this.rTarget.copy(this.rRaw);
      this.rPrev.copy(this.rRaw);
      this.rVel.set(0, 0, 0);
      this.rPos.copy(cam.position);
      // Keep the camera on the side it already is (chase: behind the car), else behind the car's heading.
      this.tmpV.copy(cam.position).sub(this.rRaw);
      this.tmpV.y = 0;
      if (this.tmpV.lengthSq() > 1) this.rBack.copy(this.tmpV).normalize();
      else this.rBack.copy(this.heading).negate();
    }
    // Paused (dt 0): nothing moves on, not even by the smallest step.
    if (dt > 0) this.smoothRagdoll(dt);
    cam.position.copy(this.rPos);
    this.tmpTarget.copy(this.rTarget);
    this.tmpTarget.y += RAGDOLL_LOOK_HEIGHT;
    if (this.tmpTarget.distanceToSquared(cam.position) > 1e-6) cam.lookAt(this.tmpTarget);
    cam.fov = RAGDOLL_FOV + this.fovOffset;
    cam.updateProjectionMatrix();
  }

  /** One step of the ragdoll camera's smoothing: target, travel direction and position. */
  private smoothRagdoll(step: number): void {
    this.rTarget.lerp(this.rRaw, 1 - Math.exp(-RAGDOLL_TARGET_RATE * step));
    this.tmpV.copy(this.rTarget).sub(this.rPrev).divideScalar(step);
    this.rPrev.copy(this.rTarget);
    this.rVel.lerp(this.tmpV, 1 - Math.exp(-4 * step));
    const hx = this.rVel.x, hz = this.rVel.z;
    const hs = Math.hypot(hx, hz);
    if (hs > RAGDOLL_SWING_SPEED) {
      this.tmpV.set(-hx / hs, 0, -hz / hs);
      this.tmpF.copy(this.rBack).lerp(this.tmpV, 1 - Math.exp(-RAGDOLL_SWING_RATE * step));
      if (this.tmpF.lengthSq() > 1e-6) this.rBack.copy(this.tmpF).normalize();
    }
    this.tmpF.copy(this.rBack).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.lookYaw);
    const desired = this.tmpV.copy(this.rTarget)
      .addScaledVector(this.tmpF, RAGDOLL_DISTANCE)
      .add(this.tmpTarget.set(0, RAGDOLL_HEIGHT - this.lookPitch * 3, 0));
    this.rPos.lerp(desired, 1 - Math.exp(-RAGDOLL_CAMERA_RATE * step));
  }

  /** Add the shake to the finished camera (not to the smoothing state). */
  private applyShake(dt: number): void {
    if (this.shakeAmp <= 0) return;
    const age = this.shakeAge;
    this.shakeAge += Math.max(0, dt);
    if (age >= SHAKE_DECAY_S) {
      this.shakeAmp = 0;
      return;
    }
    const o = shakeOffset(this.shakeAmp, age, this.shakeOut);
    const cam = this.camera;
    cam.position.x += o.x;
    cam.position.y += o.y;
    cam.position.z += o.z;
    this.shakeEuler.set(o.pitch, o.yaw, o.roll);
    cam.quaternion.multiply(this.shakeQ.setFromEuler(this.shakeEuler));
  }
}
