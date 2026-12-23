// The life in a car's body (P7C): it leans out of a bend, dives when braking, sits down on its rear wheels when the engine
// pulls, nods at every gear change and trembles over the road. Only drawn: physics, camera distance and what others are
// sent know nothing of it. It is worked out from the car's velocity alone, so a friend's car moves just like your own.
import * as THREE from 'three';

/** How far the body goes at 1 g, rad: outward in a bend, nose down when braking (the springs of the physics add 2 degrees). */
const LEAN = 0.052, DIVE = 0.036;
const MOST = 0.085;
/** The body on its springs: how fast it swings (rad/s) and how much of a swing dies at once (1: no swing back). */
const SWING = 11, DAMPING = 0.5;
/** How quickly a change of speed is felt, 1/s. */
const FEEL = 16;
/** A jump in speed no tyre can make, m/s in one frame: the car was put somewhere else, or crashed. */
const JUMP = 7;
/** The body turns about a line this far below its origin, m. */
const PIVOT = 0.27;
const G = 9.81;

export class BodyMotion {
  /** Where the body is drawn, from the car's own pose: turned by `turn` about its origin, moved by `offset` (car axes). */
  readonly turn = new THREE.Quaternion();
  readonly offset = new THREE.Vector3();
  /** Left side up, nose down, and up, with their speeds. */
  private roll = 0;
  private pitch = 0;
  private rollSpeed = 0;
  private pitchSpeed = 0;
  private travelled = 0;
  private started = false;
  private readonly felt = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly euler = new THREE.Euler();

  reset(): void {
    this.started = false;
    this.roll = this.pitch = this.rollSpeed = this.pitchSpeed = 0;
    this.turn.identity();
    this.offset.set(0, 0, 0);
  }

  /** One frame of `dt` seconds (0 in a pause) for a car standing at `rot` and moving with `vel`. */
  step(rot: THREE.Quaternion, vel: THREE.Vector3, dt: number): void {
    if (!(dt > 0)) return;
    const f = this.felt;
    if (!this.started) { this.started = true; f.copy(vel); }
    // The acceleration, as the lag behind the velocity: smooth, whatever the rate of frames and physics steps.
    let ax = vel.x - f.x, ay = vel.y - f.y, az = vel.z - f.z;
    if (ax * ax + ay * ay + az * az > JUMP * JUMP) { f.copy(vel); ax = ay = az = 0; }
    const k = 1 - Math.exp(-FEEL * dt), felt = k / dt / G; // (the same at any frame rate)
    f.x += ax * k; f.y += ay * k; f.z += az * k;
    const left = this.axis.set(1, 0, 0).applyQuaternion(rot), side = (ax * left.x + ay * left.y + az * left.z) * felt;
    const ahead = this.axis.set(0, 0, 1).applyQuaternion(rot), pull = (ax * ahead.x + ay * ahead.y + az * ahead.z) * felt, speed = Math.abs(vel.x * ahead.x + vel.y * ahead.y + vel.z * ahead.z);
    const roll = clamp(side * LEAN), pitch = clamp(-pull * DIVE);
    for (let left = Math.min(dt, 0.1); left > 1e-6;) {
      const h = Math.min(left, 1 / 120);
      this.rollSpeed += (SWING * SWING * (roll - this.roll) - 2 * DAMPING * SWING * this.rollSpeed) * h;
      this.pitchSpeed += (SWING * SWING * (pitch - this.pitch) - 2 * DAMPING * SWING * this.pitchSpeed) * h;
      this.roll += this.rollSpeed * h;
      this.pitch += this.pitchSpeed * h;
      left -= h;
    }
    // The road is never quite even.
    this.travelled = (this.travelled + speed * dt) % 10000;
    const s = this.travelled, rough = Math.min(1, speed / 30);
    const up = rough * (0.0035 * Math.sin(s * 0.41) + 0.0025 * Math.sin(s * 1.13 + 1)), nod = rough * 0.0016 * Math.sin(s * 0.63 + 2), rock = rough * 0.0018 * Math.sin(s * 0.37 + 4);
    const x = this.pitch + nod, z = this.roll + rock;
    this.turn.setFromEuler(this.euler.set(x, 0, z));
    this.offset.set(PIVOT * z, up, -PIVOT * x);
  }

  /** The drawn pose of the body: `share` 1 for all of it, less for a calmer view from inside. */
  pose(pos: THREE.Vector3, rot: THREE.Quaternion, outPos: THREE.Vector3, outRot: THREE.Quaternion, share = 1): void {
    outPos.copy(this.offset).multiplyScalar(share).applyQuaternion(rot).add(pos);
    outRot.identity().slerp(this.turn, share).premultiply(rot);
  }
}

const clamp = (x: number): number => Math.max(-MOST, Math.min(MOST, x));
