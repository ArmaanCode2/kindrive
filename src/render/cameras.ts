// Four camera modes: low and close behind the car (chase), a little higher (behind), cockpit and wide; who watches has a
// fifth, beside the road. Cameras follow the
// interpolated car pose (never the raw physics pose) so the view does not judder between physics steps. What moves like a
// film camera (the car on show, the way into the driver's view, the posts beside the road) is in filmCamera.ts.
//
// P4 adds two things on top of the modes:
// - Shake: shake(dv) after a hard hit or crash; amplitude from the speed change, decaying to exactly
//   nothing in SHAKE_DECAY_S. Applied to the finished camera each frame, never to the smoothing state,
//   so the path afterwards is the same as without it. The cockpit pass copies the camera, so it shakes too.
// - The ragdoll camera: followRagdoll() makes update() follow a ragdoll's pelvis (setRagdollTarget each
//   frame) close by (crashCamera.ts) instead of the car. Meanwhile `mode` reads 'chase', the camera key does
//   nothing, and a mode change is kept for endRagdoll(), which gives the player's own view back.
import * as THREE from 'three';
import { DEFAULT_CAR, type CarId } from '../vehicle/cars';
import { ORIGIN } from '../vehicle/shapes';
import { seatEye } from './avatar';
import { CrashCamera } from './crashCamera';
import { dolly, hand, push, spring, StartShot, TracksideCamera, type Sprung } from './filmCamera';
import { newPosture, pitchLimit, posture, turnLimit } from './lookRound';

/** The views of who drives. */
export type DriverView = 'cockpit' | 'chase' | 'behind' | 'wide';
export type CameraMode = DriverView | 'trackside';
export const CAMERA_ORDER: readonly CameraMode[] = ['chase', 'behind', 'cockpit', 'wide'];
/** What the camera key goes through while watching friends. */
export const WATCH_ORDER: readonly CameraMode[] = [...CAMERA_ORDER, 'trackside'];

interface ChaseSetup { distance: number; height: number; lookAhead: number; lookHeight: number; fov: number }

const CHASE: Record<'behind' | 'wide', ChaseSetup> = {
  behind: { distance: 5.3, height: 1.72, lookAhead: 7, lookHeight: 0.98, fov: 60 },
  wide: { distance: 9.2, height: 3.3, lookAhead: 9, lookHeight: 0.9, fov: 62 },
};

/** Low behind the car: so far off its tail and over its roof, just high enough to see the road ahead over it (metres; a tall car asks for a higher camera). */
const CLOSE = { gap: 2.6, over: 0.15, lookAhead: 9, lookDown: 0.5, fov: 61 };
/** Looking up takes the camera down, but never nearer to the road than this, m: from under it there is no road. */
const LOWEST = 0.5;
/** The low view of a car of this length and height, from the body's origin. */
export function closeBehind(length: number, height: number, out: ChaseSetup): ChaseSetup {
  out.distance = length / 2 + CLOSE.gap;
  out.height = height + CLOSE.over - ORIGIN;
  out.lookHeight = out.height - CLOSE.lookDown;
  out.lookAhead = CLOSE.lookAhead;
  out.fov = CLOSE.fov;
  return out;
}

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
/** It falls back when the car pulls away and closes in when it brakes: metres per m/s2, at most, and how soon (s, half the way). */
const PULL = 0.055, PULL_MAX = 0.7, PULL_HALF = 0.15;
/** Up and down hill it follows the car's slope this much, and this fast. */
const SLOPE_SHARE = 0.75, SLOPE_RATE = 5, HEIGHT_RATE = 14;
/** In the car the head turns into the bend: radians per rad/s of turning, and at most. */
const HEAD_TURN = 0.22, HEAD_TURN_MAX = 0.11;
/**
 * Wind and road shake a fast car's camera: metres at 250 km/h outside and inside, from this speed on. At 4 to 8 Hz, as the
 * shaking of a hit: at 30 pictures a second anything faster turns into jitter.
 */
const BUFFET = 0.011, BUFFET_INSIDE = 0.0022, BUFFET_FROM = 24, BUFFET_FULL = 70;
/** It leans into a bend: radians in a bend that pulls with 0.8 g (0.6 degrees), half as much in the car, and how soon. */
const LEAN = 0.0105, LEAN_FULL = 0.8 * 9.81, LEAN_HALF = 0.22;
/** The air of a car passed closely nudges it away and lets it come back: metres, radians (0.25 degrees), and how soon. */
const NUDGE = 0.02, NUDGE_TURN = 0.0044, NUDGE_HALF = 0.12;
/** Nearest thing drawn, m; closer while the camera comes in through the window of the car. */
const NEAR = 0.5, NEAR_WINDOW = 0.12;

/** Driver's eye in the car one starts with, car-local (left-hand drive: driver sits on the +X side); in the others: avatar.ts, seatEye. */
export const DRIVER_EYE = seatEye(DEFAULT_CAR, 0, new THREE.Vector3());

const COCKPIT_DOWN = 0.045;

/**
 * The car on show, behind the menu and in the lobby: seen from its front left, from the lane beside it. The camera goes
 * slowly between the two ends of `dolly`, from high in front with a long lens to low beside it with a wider one, and back
 * in `period` seconds. The numbers before that are the one view of who wants no movement.
 * The car stands in the right part of a wide picture (`side`: how far from the middle, 1 = the edge): the panel is on the left.
 * With friends in the lobby (`ROW`) from further away and with room on the right, where their cars stand in a line behind it.
 * `aim`: how far over the middle of the car the camera looks, m. Under it, and the car stands higher: over the panel with the players.
 */
export const SHOW = {
  angle: 0.6, distance: 7.3, height: 0.62, fov: 34, side: 0.33, aim: 0.02, wide: 1.25, period: 26,
  dolly: { angle: [0.48, 0.9], distance: [8.2, 7.6], height: [1.05, 0.48], fov: [31, 35.5] },
} as const;
export const ROW = {
  angle: 0.52, distance: 10, height: 1.15, fov: 34, side: 0, aim: -0.8,
  dolly: { angle: [0.46, 0.56], distance: [10.2, 10.1], height: [1.4, 1], fov: [33, 34.5] },
} as const;
/** A little life in it: metres, and radians. */
const SHOW_HAND = 0.006, SHOW_HAND_TURN = 0.0017;
/** Of a camera that goes from `way[0]` to `way[1]`, `s` 0..1 of it; `still` when it does not (s < 0). */
const onWay = (still: number, way: readonly [number, number], s: number): number => (s < 0 ? still : way[0] + (way[1] - way[0]) * s);
/** The camera on show stays so far above the ground, m. */
const SHOW_OVER_GROUND = 0.4;

/** Share of a window this wide (CSS px) that the menu takes on its left; 0: it stands in the middle (#ui in style.css). */
export const panelShare = (width: number): number => (width > 820 ? (400 + Math.min(84, Math.max(16, width * 0.045))) / width : 0);

/** Shake lasts this long (envelope (1 - t / SHAKE_DECAY_S)^2), seconds. */
export const SHAKE_DECAY_S = 0.4;
/** Largest shake amplitude, metres (rotation: SHAKE_ROT_PER_M radians per metre of amplitude). */
export const SHAKE_MAX = 0.2;
const SHAKE_ROT_PER_M = 0.3;
/** How far the camera leans at a finish, rad. */
const DRAMA_LEAN = 0.05;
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
  const t = age; // (4 to 8 Hz: 25 to 50 rad/s)
  out.x = a * (0.6 * Math.sin(t * 29 + 0.4) + 0.4 * Math.sin(t * 45 + 2.1));
  out.y = a * (0.6 * Math.sin(t * 34 + 1.7) + 0.4 * Math.sin(t * 50 + 0.2));
  out.z = a * (0.6 * Math.sin(t * 27 + 2.9) + 0.4 * Math.sin(t * 41 + 1.0));
  const r = a * SHAKE_ROT_PER_M;
  out.pitch = r * (0.6 * Math.sin(t * 28 + 1.3) + 0.4 * Math.sin(t * 43 + 0.7));
  out.yaw = r * (0.6 * Math.sin(t * 25 + 0.9) + 0.4 * Math.sin(t * 39 + 2.5));
  out.roll = r * (0.6 * Math.sin(t * 31 + 2.2) + 0.4 * Math.sin(t * 47 + 1.6));
  return out;
}

/** An angle, the short way round. */
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class CameraRig {
  mode: CameraMode = 'chase';
  private readonly close: ChaseSetup = closeBehind(4.3, 1.4, { ...CHASE.behind });
  readonly camera: THREE.PerspectiveCamera;
  /** Cockpit eye in car-local coordinates: the driver's, or a passenger seat's (P3). */
  readonly eye = DRIVER_EYE.clone();
  /** In which car and seat that is, and how one sits there who looks round. */
  private car: CarId = DEFAULT_CAR;
  private seat = 0;
  private readonly posture = newPosture();
  /** How much higher than the eyes the camera in the car sits, metres: the coupe's roof leaves no room for it. */
  eyeRaise = 0;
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
  /** No shaking by wind, road and hits, no way round the car, no hand: for people whose system asks for less motion. */
  steady = false;
  /** How much of all that there is, 0..1 (settings). At 0 it is as steady. */
  movement = 1;
  /** The finish of a race (finishShow.ts), 0..1: the picture closes in on the car and leans a little. */
  drama = 0;
  /** How the camera itself moves along with what it shows, m/s: the rain and the streaks of speed go by it. */
  readonly velocity = new THREE.Vector3();
  // The chase camera: which way it stands behind the car, its height, how far it fell back, the slope it follows.
  private swing = 0;
  private level = 0;
  private readonly pull: Sprung = { x: 0, v: 0 };
  private readonly lean: Sprung = { x: 0, v: 0 };
  private readonly nudged: Sprung = { x: 0, v: 0 };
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
  // Watching friends: the camera beside the road, whether it was the last one chosen, and the view to drive with again.
  readonly trackside = new TracksideCamera();
  private watching = false;
  private likesTrackside = false;
  private driverMode: CameraMode = 'chase';
  /** The way from the car on show into the driver's view. */
  private readonly start = new StartShot();
  /** Share of the window's width under the menu (panelShare). */
  panel = 0;
  /** What follows the body after a crash; the game tells it what stands around. */
  readonly crash = new CrashCamera();
  /** The car is somewhere else from this picture on: behind it at once, nothing swings there. */
  cut(): void {
    this.initialised = false;
    this.headSway.set(0, 0, 0);
    this.lean.x = this.lean.v = this.nudged.x = this.nudged.v = 0;
  }
  /** The followed car's horizontal heading at the last car-mode update. */
  private readonly heading = new THREE.Vector3(0, 0, 1);

  constructor(aspect: number, far: number) {
    this.camera = new THREE.PerspectiveCamera(64, aspect, NEAR, far);
  }

  /** How much of the shaking and swaying there is now. */
  private get unrest(): number { return this.steady ? 0 : this.movement; }

  /** Forget smoothing state (new run), so the chase camera does not sweep across the map. Ends the ragdoll camera and any shake. */
  reset(): void {
    if (this.ragdoll) this.endRagdoll();
    this.initialised = false;
    this.headSway.set(0, 0, 0);
    this.prevVel.set(0, 0, 0);
    this.lookYaw = this.lookPitch = 0;
    this.shakeAmp = 0;
    this.lean.x = this.lean.v = this.nudged.x = this.nudged.v = 0;
    this.start.stop();
    this.trackside.restart();
  }

  /** Follow a floating-origin shift: the camera and what the ragdoll camera remembers. */
  shiftZ(dz: number): void {
    this.camera.position.z += dz;
    this.crash.shiftZ(dz);
    this.trackside.shiftZ(dz);
  }

  get showing(): boolean { return this.onShow; }

  /**
   * Show the car (menu, lobby; `friends`: whether others' cars stand behind it), or go back to the player's own view of it:
   * round the car in `seconds`, or at once (0).
   */
  show(on: boolean, friends = false, seconds = 0): void {
    this.row = friends ? 1 : 0;
    if (on === this.onShow) return;
    this.onShow = on;
    this.showTime = 0;
    this.rowShare = this.row;
    this.initialised = false;
    if (!on && this.unrest > 0) this.start.begin(seconds, this.mode === 'cockpit');
    else this.start.stop();
  }

  /** On its way from the car on show into the driver's view. */
  get arriving(): boolean { return this.start.running; }
  /** Share of that way that is still to come, 0..1. */
  get toCome(): number { return this.start.left; }
  /** The player drives already: be there sooner. */
  hurry(): void { this.start.hurry(); }

  /** The seat that the view from inside is from. */
  sit(car: CarId, seat: number): void {
    seatEye(car, seat, this.eye);
    this.car = car;
    this.seat = seat;
  }

  /** The camera is in the car (not while it is still on its way there). */
  get seated(): boolean { return this.mode === 'cockpit' && !(this.start.running && this.start.outside); }

  /** The camera stands beside the road in this picture. */
  get standing(): boolean { return this.trackside.on; }

  /** A long lens brings things near: distances count this much for how fine they are drawn. */
  get lens(): number { return this.trackside.on ? Math.min(1, Math.tan((this.camera.fov * Math.PI) / 360) / 0.577) : 1; }

  /**
   * Watching friends, or not: only then the camera key also goes to the camera beside the road. It is remembered for the next
   * time there is somebody to watch; whoever drives again gets the view they drove with.
   */
  watch(on: boolean): void {
    if (on === this.watching) return;
    this.watching = on;
    const mode = this.ragdoll ? this.savedMode : this.mode;
    if (on) {
      this.driverMode = mode;
      if (this.likesTrackside) this.setMode('trackside');
    } else if (mode === 'trackside') this.setMode(this.driverMode);
  }

  /** How long and how high the car is that it follows, metres. */
  follow(length: number, height: number): void { closeBehind(length, height, this.close); }

  next(): void {
    if (this.ragdoll || this.onShow) return;
    const order = this.watching ? WATCH_ORDER : CAMERA_ORDER;
    this.setMode(order[(order.indexOf(this.mode) + 1) % order.length]);
  }

  setMode(mode: CameraMode): void {
    if (this.watching) this.likesTrackside = mode === 'trackside';
    if (this.ragdoll) {
      this.savedMode = mode;
      return;
    }
    if (mode === this.mode) return;
    this.mode = mode;
    this.initialised = false;
    this.start.stop();
    this.trackside.restart();
  }

  /** A car passed closely, on the left (1) or right (-1): its air nudges the camera away. */
  nudge(side: number): void {
    push(this.nudged, -Math.sign(side), NUDGE_HALF);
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
    this.start.stop();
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

  /** Accumulate free-look; when not looking, ease back to straight ahead. In the car one turns as far as to who sits behind (lookRound.ts). */
  look(dx: number, dy: number, active: boolean, dt: number): void {
    if (active) {
      const inside = this.mode === 'cockpit';
      this.lookYaw = inside ? this.turned(this.lookYaw - dx) : THREE.MathUtils.clamp(this.lookYaw - dx, -2.6, 2.6);
      this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - dy, inside ? -pitchLimit(this.lookYaw, -1) : -0.9, inside ? pitchLimit(this.lookYaw, 1) : 0.6);
    } else {
      const k = 1 - Math.exp(-6 * dt);
      this.lookYaw += (0 - this.lookYaw) * k;
      this.lookPitch += (0 - this.lookPitch) * k;
    }
  }

  private turned(yaw: number): number { return THREE.MathUtils.clamp(yaw, -turnLimit(this.car, this.seat, -1), turnLimit(this.car, this.seat, 1)); }

  /**
   * Place the camera for this frame.
   * pos/rot: interpolated car pose (render coordinates); vel: car velocity; dt: frame time.
   */
  update(pos: THREE.Vector3, rot: THREE.Quaternion, vel: THREE.Vector3, speed: number, dt: number): void {
    this.velocity.copy(vel);
    this.camera.near = this.start.running && this.mode === 'cockpit' ? NEAR_WINDOW : NEAR;
    if (this.ragdoll) {
      this.trackside.on = false;
      if (!this.hasRagdollTarget) this.crash.setTarget(pos.x, pos.y, pos.z);
      this.crash.update(this.camera, this.lookYaw, this.lookPitch, dt, this.fovOffset);
    } else if (this.onShow) {
      this.trackside.on = false;
      this.velocity.set(0, 0, 0);
      this.updateShow(pos, rot, dt);
    } else if (this.mode === 'trackside' && this.trackside.update(this.camera, pos, vel, dt, this.unrest)) {
      this.velocity.set(0, 0, 0);
      this.initialised = false; // back to the car: behind it at once
    } else {
      this.updateCar(pos, rot, vel, speed, dt);
      if (this.start.running) this.start.apply(this.camera, pos, Math.atan2(this.heading.x, this.heading.z), dt);
    }
    this.applyShake(dt);
  }

  private updateShow(pos: THREE.Vector3, rot: THREE.Quaternion, dt: number): void {
    const cam = this.camera, unrest = this.unrest, still = unrest <= 0;
    this.showTime += dt;
    this.tmpF.set(0, 0, 1).applyQuaternion(rot).setY(0).normalize();
    this.rowShare += (this.row - this.rowShare) * (still ? 1 : 1 - Math.exp(-3 * dt));
    const k = this.rowShare, mix = THREE.MathUtils.lerp, t = this.showTime, s = still ? -1 : dolly(t + SHOW.period / 5, SHOW.period), a = SHOW.dolly, b = ROW.dolly;
    // A narrow window (the panel over the picture): further away, in the middle. Half a screen (the panel on the left, and
    // little room beside it): further away, in the middle of what is left.
    const wide = cam.aspect >= SHOW.wide, half = !wide && this.panel > 0;
    // Little room beside the car: it is not shown so much from the side, or its ends leave the picture.
    const turn = wide ? Math.min(1, Math.max(0.35, (cam.aspect - SHOW.wide) / 0.35)) : half ? 0.35 : 1, middle = mix(SHOW.angle, ROW.angle, k);
    const angle = middle + (mix(onWay(SHOW.angle, a.angle, s), onWay(ROW.angle, b.angle, s), k) - middle) * turn;
    const fov = mix(onWay(SHOW.fov, a.fov, s), onWay(ROW.fov, b.fov, s), k), height = mix(onWay(SHOW.height, a.height, s), onWay(ROW.height, b.height, s), k);
    const far = mix(onWay(SHOW.distance, a.distance, s), onWay(ROW.distance, b.distance, s), k)
      * (wide ? Math.max(1, 1.42 / cam.aspect) : half ? ((SHOW.wide / cam.aspect) * 0.8) / (1 - this.panel) : 1.35 / Math.max(0.5, cam.aspect));
    const ahead = Math.cos(angle) * far, left = Math.sin(angle) * far; // left of the car is +X when it points along +Z
    const shift = SHOW_HAND * unrest;
    cam.position.set(
      pos.x + this.tmpF.x * ahead + this.tmpF.z * left + shift * hand(t, 1),
      pos.y + height + shift * hand(t, 2),
      pos.z + this.tmpF.z * ahead - this.tmpF.x * left + shift * hand(t, 3),
    );
    const around = this.crash.around;
    if (around) cam.position.y = Math.max(cam.position.y, around.floor(cam.position.x, cam.position.z) + SHOW_OVER_GROUND);
    cam.fov = fov;
    this.tmpTarget.copy(pos);
    this.tmpTarget.y += (wide || half ? mix(SHOW.aim, ROW.aim, k) : -0.5) + SHOW_HAND_TURN * unrest * far * hand(t, 4);
    cam.lookAt(this.tmpTarget);
    if (wide || half) cam.rotateY(Math.atan((mix(SHOW.side, ROW.side, k) + (half ? this.panel - SHOW.side : 0)) * Math.tan((fov * Math.PI) / 360) * cam.aspect) + SHOW_HAND_TURN * unrest * hand(t, 5));
    cam.updateProjectionMatrix();
    this.start.remember(cam, pos, Math.atan2(this.tmpF.x, this.tmpF.z));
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
      this.pull.x = this.pull.v = this.turning = this.slope = 0;
      this.lastSpeed = speed;
      this.initialised = true;
    }
    if (dt > 0) {
      const turning = wrap(heading - this.lastHeading) / dt;
      this.turning += (Math.max(-2, Math.min(2, turning)) - this.turning) * (1 - Math.exp(-5 * dt));
      spring(this.pull, Math.max(-PULL_MAX, Math.min(PULL_MAX, ((speed - this.lastSpeed) / dt) * PULL)), PULL_HALF, dt);
      spring(this.lean, Math.max(-1, Math.min(1, (this.turning * speed) / LEAN_FULL)), LEAN_HALF, dt);
      spring(this.nudged, 0, NUDGE_HALF, dt);
      this.lastHeading = heading;
      this.lastSpeed = speed;
      this.buffetTime = (this.buffetTime + dt) % 1000;
    }
    if (this.mode === 'cockpit') {
      const pitch = THREE.MathUtils.clamp(this.basePitch + this.lookPitch - COCKPIT_DOWN, -1.4, 1.4);
      const into = Math.max(-HEAD_TURN_MAX, Math.min(HEAD_TURN_MAX, this.turning * HEAD_TURN)) * this.unrest;
      const yaw = this.turned(this.baseYaw + this.lookYaw), lean = posture(this.car, this.seat, yaw, this.posture);
      this.euler.set(pitch, yaw + into, 0);
      this.lookQ.setFromEuler(this.euler);
      // Head sway from low-passed acceleration (small, comfort-limited).
      this.accel.copy(vel).sub(this.prevVel).divideScalar(Math.max(dt, 1e-3));
      this.prevVel.copy(vel);
      const k = 1 - Math.exp(-4 * dt);
      this.tmpV.copy(this.accel).multiplyScalar(-0.0035).clampLength(0, 0.05);
      this.headSway.lerp(this.tmpV, k);
      this.tmpV.set(this.eye.x + lean.x, this.eye.y + this.eyeRaise, this.eye.z + 0.04 + lean.z);
      // (Between the seats there is less room to sway.)
      cam.position.copy(this.tmpV).applyQuaternion(rot).add(pos).addScaledVector(this.headSway, this.unrest * (1 - 0.6 * lean.share));
      cam.quaternion.copy(rot).multiply(this.tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.PI)).multiply(this.lookQ);
      cam.fov = 70 + this.fovOffset + 0.55 * widerAt(speed) - 5 * this.drama * this.unrest;
      this.sway(dt);
      this.buffet(speed, BUFFET_INSIDE);
      this.tilt(0.5);
      cam.updateProjectionMatrix();
      return;
    }

    const setup = this.mode === 'wide' ? CHASE.wide : this.mode === 'behind' ? CHASE.behind : this.close; // (watching from beside the road: a car that stands is shown from behind)
    // Behind the car, but swinging round a little later than it turns; it never falls behind along the road.
    if (dt > 0) {
      this.swing += wrap(heading - this.swing) * (1 - Math.exp(-SWING_RATE * dt));
      this.level += (pos.y - this.level) * (1 - Math.exp(-HEIGHT_RATE * dt));
      this.tmpF.set(0, 0, 1).applyQuaternion(rot);
      this.slope += (this.tmpF.y * SLOPE_SHARE - this.slope) * (1 - Math.exp(-SLOPE_RATE * dt));
    }
    if (Math.abs(this.level - pos.y) > 1.5) this.level = pos.y; // it was put somewhere else
    const back = setup.distance + this.pull.x, from = this.swing + this.lookYaw, to = heading + this.lookYaw;
    const wanted = setup.height - this.lookPitch * 3, high = Math.max(LOWEST - ORIGIN, wanted);
    cam.position.set(pos.x - Math.sin(from) * back, this.level + high - this.slope * back, pos.z - Math.cos(from) * back);
    // It looks where the car points: into the bend. (Kept off the road it looks up as far as it would have from below.)
    this.tmpTarget.set(pos.x + Math.sin(to) * setup.lookAhead, this.level + setup.lookHeight + high - wanted + this.slope * setup.lookAhead, pos.z + Math.cos(to) * setup.lookAhead);
    cam.lookAt(this.tmpTarget);
    cam.fov = setup.fov + this.fovOffset + widerAt(speed) - 11 * this.drama * this.unrest;
    this.sway(dt);
    this.buffet(speed, BUFFET);
    this.tilt(1);
    cam.updateProjectionMatrix();
  }

  /** The lean into a bend and the nudge of a close pass, added to the finished camera: where it looks stays as exact as it was. */
  private tilt(share: number): void {
    const unrest = this.unrest, n = Math.max(-1, Math.min(1, this.nudged.x)) * unrest * share, lean = (this.lean.x * LEAN + DRAMA_LEAN * this.drama) * unrest * share;
    if (n !== 0) this.camera.translateX(-NUDGE * n); // (to the left is -x for a camera)
    if (n !== 0 || lean !== 0) this.camera.rotateZ(lean + NUDGE_TURN * n);
  }

  /** The air of a truck we pass moves the picture a little (`gust`, -1..1, to the left). */
  gust = 0;
  private felt = 0;
  private sway(dt: number): void {
    this.felt += (this.gust * this.unrest - this.felt) * (1 - Math.exp(-14 * Math.max(0, dt)));
    if (Math.abs(this.felt) < 0.002) return;
    this.camera.translateX(-0.03 * this.felt);
    this.camera.rotateZ(0.005 * this.felt);
  }

  /** The trembling of a fast car, added to the finished camera. */
  private buffet(speed: number, most: number): void {
    const share = Math.min(1, Math.max(0, (Math.abs(speed) - BUFFET_FROM) / (BUFFET_FULL - BUFFET_FROM)));
    if (share <= 0 || this.unrest <= 0) return;
    const t = this.buffetTime, a = most * share * this.unrest * (0.75 + 0.25 * Math.sin(t * 1.7)), cam = this.camera;
    cam.position.x += a * (0.6 * Math.sin(t * 29) + 0.4 * Math.sin(t * 43 + 1));
    cam.position.y += a * (0.6 * Math.sin(t * 34 + 2) + 0.4 * Math.sin(t * 49 + 3));
    cam.quaternion.multiply(this.shakeQ.setFromEuler(this.shakeEuler.set(0.05 * a * Math.sin(t * 31), 0, 0.08 * a * Math.sin(t * 26 + 1))));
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
    const o = shakeOffset(this.shakeAmp * this.unrest, age, this.shakeOut);
    const cam = this.camera;
    cam.position.x += o.x;
    cam.position.y += o.y;
    cam.position.z += o.z;
    this.shakeEuler.set(o.pitch, o.yaw, o.roll);
    cam.quaternion.multiply(this.shakeQ.setFromEuler(this.shakeEuler));
  }
}
