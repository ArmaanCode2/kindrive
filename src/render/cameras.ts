// Three camera modes: cockpit, close chase and wide chase. Cameras follow the interpolated car pose
// (never the raw physics pose) so the view does not judder between physics steps.
//
// P4 adds two things on top of the modes:
// - Shake: shake(dv) after a hard hit or crash; amplitude from the speed change, decaying to exactly
//   nothing in SHAKE_DECAY_S. Applied to the finished camera each frame, never to the smoothing state,
//   so the path afterwards is the same as without it. The cockpit pass copies the camera, so it shakes too.
// - The ragdoll camera: followRagdoll() makes update() follow a ragdoll's pelvis (setRagdollTarget each
//   frame) close by (crashCamera.ts) instead of the car. Meanwhile `mode` reads 'chase', the camera key does
//   nothing, and a mode change is kept for endRagdoll(), which gives the player's own view back.
import * as THREE from 'three';
import { CrashCamera } from './crashCamera';

export type CameraMode = 'cockpit' | 'chase' | 'wide';
export const CAMERA_ORDER: CameraMode[] = ['chase', 'cockpit', 'wide'];

interface ChaseSetup { distance: number; height: number; lookAhead: number; lookHeight: number; fov: number }

const CHASE: Record<'chase' | 'wide', ChaseSetup> = {
  chase: { distance: 5.3, height: 1.72, lookAhead: 7, lookHeight: 0.98, fov: 60 },
  wide: { distance: 9.2, height: 3.3, lookAhead: 9, lookHeight: 0.9, fov: 62 },
};

/**
 * The view widens with speed: by this many degrees at most, most of it between 60 and 160 km/h. That, and a camera low
 * over the road, is what makes 100 km/h look like 100 km/h.
 */
const WIDER = 17, WIDER_SPEED = 38;
export function widerAt(speed: number): number {
  const x = Math.max(0, speed) / WIDER_SPEED;
  return WIDER * (1 - Math.exp(-x * Math.sqrt(x)));
}
/** The chase camera swings round behind the car this fast, 1/s: slow enough to see the car turn in. */
const SWING_RATE = 6.5;
/** It falls back when the car pulls away and closes in when it brakes: metres per m/s2, and at most. */
const PULL = 0.055, PULL_MAX = 0.7;
/** Up and down hill it follows the car's slope this much, and this fast. */
const SLOPE_SHARE = 0.75, SLOPE_RATE = 5, HEIGHT_RATE = 14;
/** In the car the head turns into the bend: radians per rad/s of turning, and at most. */
const HEAD_TURN = 0.22, HEAD_TURN_MAX = 0.11;
/** Wind and road shake a fast car's camera: metres at 250 km/h outside and inside, from this speed on. */
const BUFFET = 0.011, BUFFET_INSIDE = 0.0022, BUFFET_FROM = 24, BUFFET_FULL = 70;

/** Driver's eye in car-local coordinates (left-hand drive: driver sits on the +X side). */
export const DRIVER_EYE = new THREE.Vector3(0.37, 0.47, -0.12);

/** In the car the camera sits a little higher than the eyes and looks a little down: more road, less dash. */
export const COCKPIT_RAISE = 0.05;
const COCKPIT_DOWN = 0.045;

/**
 * The car on show, behind the menu and in the lobby: seen from its front left, from the lane beside it, swaying slowly.
 * It stands in the right part of a wide picture (`side`: how far from the middle, 1 = the edge): the panel is on the left.
 * With friends in the lobby (`ROW`) from further away and with room on the right, where their cars stand in a line behind it.
 */
export const SHOW = { angle: 0.6, sway: 0.2, period: 26, distance: 7.3, height: 0.62, fov: 34, side: 0.33, wide: 1.25 } as const;
export const ROW = { angle: 0.52, sway: 0.05, distance: 10, height: 1.15, side: 0 } as const;

/** Share of a window this wide (CSS px) that the menu takes on its left; 0: it stands in the middle (#ui in style.css). */
export const panelShare = (width: number): number => (width > 820 ? (400 + Math.min(84, Math.max(16, width * 0.045))) / width : 0);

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

/** An angle, the short way round. */
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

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
  /** No shaking by wind and road (for people whose system asks for less motion). */
  steady = false;
  // The chase camera: which way it stands behind the car, its height, how far it fell back, the slope it follows.
  private swing = 0;
  private level = 0;
  private pull = 0;
  private slope = 0;
  private lastSpeed = 0;
  private lastHeading = 0;
  private turning = 0;
  private buffetTime = 0;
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
  /** The car is on show (menu, lobby) instead of driven: see SHOW. */
  private onShow = false;
  private showTime = 0;
  /** 0 the car alone, 1 with the row of friends; `row` is where it goes. */
  private rowShare = 0;
  private row = 0;
  // Shake.
  private shakeAmp = 0;
  private shakeAge = 0;
  private readonly shakeOut: ShakeOffset = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 };
  private readonly shakeEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly shakeQ = new THREE.Quaternion();
  // Ragdoll camera.
  private ragdoll = false;
  private hasRagdollTarget = false;
  private savedMode: CameraMode = 'chase';
  /** Share of the window's width under the menu (panelShare). */
  panel = 0;
  /** What follows the body after a crash; the game tells it what stands around. */
  readonly crash = new CrashCamera();
  /** The followed car's horizontal heading at the last car-mode update. */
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

  /** Follow a floating-origin shift: the camera and what the ragdoll camera remembers. */
  shiftZ(dz: number): void {
    this.camera.position.z += dz;
    this.crash.shiftZ(dz);
  }

  get showing(): boolean { return this.onShow; }

  /** Show the car (menu, lobby; `friends`: whether others' cars stand behind it), or go back to the player's own view of it. */
  show(on: boolean, friends = false): void {
    this.row = friends ? 1 : 0;
    if (on === this.onShow) return;
    this.onShow = on;
    this.showTime = 0;
    this.rowShare = this.row;
    this.initialised = false;
  }

  next(): void {
    if (this.ragdoll || this.onShow) return;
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
   * meanwhile; endRagdoll() (or reset()) restores the player's mode. `seed`: which side it is shown from; `vel`: how the car moved.
   */
  followRagdoll(seed = 0, vel: THREE.Vector3 = this.tmpV.copy(this.heading)): void {
    if (!this.ragdoll) {
      this.savedMode = this.mode;
      this.mode = 'chase';
    }
    this.ragdoll = true;
    this.hasRagdollTarget = false;
    this.crash.begin(this.camera, seed, vel, this.savedMode === 'cockpit');
  }

  /** The view the player had before the crash: from inside the car. */
  get fromInside(): boolean {
    return this.ragdoll && this.savedMode === 'cockpit';
  }

  /** The followed pelvis this frame (render coordinates), e.g. from ragdollPelvis(). */
  setRagdollTarget(x: number, y: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    this.crash.setTarget(x, y, z, !this.hasRagdollTarget);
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
      if (!this.hasRagdollTarget) this.crash.setTarget(pos.x, pos.y, pos.z);
      this.crash.update(this.camera, this.lookYaw, this.lookPitch, dt, this.fovOffset);
    } else if (this.onShow) {
      this.updateShow(pos, rot, dt);
    } else {
      this.updateCar(pos, rot, vel, speed, dt);
    }
    this.applyShake(dt);
  }

  private updateShow(pos: THREE.Vector3, rot: THREE.Quaternion, dt: number): void {
    const cam = this.camera;
    this.showTime += dt;
    this.tmpF.set(0, 0, 1).applyQuaternion(rot).setY(0).normalize();
    this.rowShare += (this.row - this.rowShare) * (this.steady ? 1 : 1 - Math.exp(-3 * dt));
    const k = this.rowShare, mix = THREE.MathUtils.lerp;
    const angle = mix(SHOW.angle, ROW.angle, k) + (this.steady ? 0 : mix(SHOW.sway, ROW.sway, k) * Math.sin((this.showTime * 2 * Math.PI) / SHOW.period));
    // A narrow window (the panel over the picture): further away, in the middle. Half a screen (the panel on the left, and
    // little room beside it): further away, in the middle of what is left.
    const wide = cam.aspect >= SHOW.wide, half = !wide && this.panel > 0;
    const far = mix(SHOW.distance, ROW.distance, k) * (wide ? 1 : half ? ((SHOW.wide / cam.aspect) * 0.77) / (1 - this.panel) : 1.35 / Math.max(0.5, cam.aspect));
    const ahead = Math.cos(angle) * far, left = Math.sin(angle) * far; // left of the car is +X when it points along +Z
    cam.position.set(pos.x + this.tmpF.x * ahead + this.tmpF.z * left, pos.y + mix(SHOW.height, ROW.height, k), pos.z + this.tmpF.z * ahead - this.tmpF.x * left);
    cam.fov = SHOW.fov;
    this.tmpTarget.copy(pos);
    this.tmpTarget.y += wide || half ? 0.02 : -0.5;
    cam.lookAt(this.tmpTarget);
    if (wide || half) cam.rotateY(Math.atan((mix(SHOW.side, ROW.side, k) + (half ? this.panel - SHOW.side : 0)) * Math.tan((SHOW.fov * Math.PI) / 360) * cam.aspect));
    cam.updateProjectionMatrix();
  }

  private updateCar(pos: THREE.Vector3, rot: THREE.Quaternion, vel: THREE.Vector3, speed: number, dt: number): void {
    const cam = this.camera;
    // Horizontal heading, kept for the ragdoll camera's first "behind".
    this.tmpF.set(0, 0, 1).applyQuaternion(rot);
    this.tmpF.y = 0;
    if (this.tmpF.lengthSq() > 1e-6) this.heading.copy(this.tmpF).normalize();
    // How fast it turns (for the head in the car), and which way it points.
    const heading = Math.atan2(this.heading.x, this.heading.z);
    if (!this.initialised) {
      this.swing = this.lastHeading = heading;
      this.level = pos.y;
      this.pull = this.turning = this.slope = 0;
      this.lastSpeed = speed;
      this.initialised = true;
    }
    if (dt > 0) {
      const turning = wrap(heading - this.lastHeading) / dt;
      this.turning += (Math.max(-2, Math.min(2, turning)) - this.turning) * (1 - Math.exp(-5 * dt));
      const push = Math.max(-PULL_MAX, Math.min(PULL_MAX, ((speed - this.lastSpeed) / dt) * PULL));
      this.pull += (push - this.pull) * (1 - Math.exp(-3.5 * dt));
      this.lastHeading = heading;
      this.lastSpeed = speed;
      this.buffetTime = (this.buffetTime + dt) % 1000;
    }
    if (this.mode === 'cockpit') {
      const pitch = THREE.MathUtils.clamp(this.basePitch + this.lookPitch - COCKPIT_DOWN, -1.4, 1.4);
      const into = Math.max(-HEAD_TURN_MAX, Math.min(HEAD_TURN_MAX, this.turning * HEAD_TURN));
      this.euler.set(pitch, this.baseYaw + this.lookYaw + into, 0);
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
      cam.fov = 70 + this.fovOffset + 0.55 * widerAt(speed);
      this.sway(dt);
      this.buffet(speed, BUFFET_INSIDE);
      cam.updateProjectionMatrix();
      return;
    }

    const setup = CHASE[this.mode];
    // Behind the car, but swinging round a little later than it turns; it never falls behind along the road.
    if (dt > 0) {
      this.swing += wrap(heading - this.swing) * (1 - Math.exp(-SWING_RATE * dt));
      this.level += (pos.y - this.level) * (1 - Math.exp(-HEIGHT_RATE * dt));
      this.tmpF.set(0, 0, 1).applyQuaternion(rot);
      this.slope += (this.tmpF.y * SLOPE_SHARE - this.slope) * (1 - Math.exp(-SLOPE_RATE * dt));
    }
    if (Math.abs(this.level - pos.y) > 1.5) this.level = pos.y; // it was put somewhere else
    const back = setup.distance + this.pull, from = this.swing + this.lookYaw, to = heading + this.lookYaw;
    cam.position.set(pos.x - Math.sin(from) * back, this.level + setup.height - this.slope * back - this.lookPitch * 3, pos.z - Math.cos(from) * back);
    // It looks where the car points: into the bend.
    this.tmpTarget.set(pos.x + Math.sin(to) * setup.lookAhead, this.level + setup.lookHeight + this.slope * setup.lookAhead, pos.z + Math.cos(to) * setup.lookAhead);
    cam.lookAt(this.tmpTarget);
    cam.fov = setup.fov + this.fovOffset + widerAt(speed);
    this.sway(dt);
    this.buffet(speed, BUFFET);
    cam.updateProjectionMatrix();
  }

  /** The air of a truck we pass moves the picture a little (`gust`, -1..1, to the left). */
  gust = 0;
  private felt = 0;
  private sway(dt: number): void {
    this.felt += ((this.steady ? 0 : this.gust) - this.felt) * (1 - Math.exp(-14 * Math.max(0, dt)));
    if (Math.abs(this.felt) < 0.002) return;
    this.camera.translateX(-0.03 * this.felt);
    this.camera.rotateZ(0.005 * this.felt);
  }

  /** The trembling of a fast car, added to the finished camera. */
  private buffet(speed: number, most: number): void {
    const share = Math.min(1, Math.max(0, (Math.abs(speed) - BUFFET_FROM) / (BUFFET_FULL - BUFFET_FROM)));
    if (share <= 0 || this.steady) return;
    const t = this.buffetTime, a = most * share * (0.75 + 0.25 * Math.sin(t * 1.7)), cam = this.camera;
    cam.position.x += a * (0.6 * Math.sin(t * 61) + 0.4 * Math.sin(t * 97 + 1));
    cam.position.y += a * (0.6 * Math.sin(t * 73 + 2) + 0.4 * Math.sin(t * 111 + 3));
    cam.quaternion.multiply(this.shakeQ.setFromEuler(this.shakeEuler.set(0.05 * a * Math.sin(t * 67), 0, 0.08 * a * Math.sin(t * 53 + 1))));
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
