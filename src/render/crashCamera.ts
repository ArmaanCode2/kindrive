// The camera of a crash (P7C): from wherever the player was looking, it goes along with the body that is thrown out, from
// the first moment at the body's own speed, comes close, and shows the fall from one of five sides. Which one the crash
// decides, so no two look the same; a side where something stands in the way is left out. It never cuts: position,
// direction and width of the view all move on from where they were. It stays above the ground and out of cars and walls.
import * as THREE from 'three';

export interface CrashSurroundings {
  /** How much of the way from a to b is free, 0..1. `cars`: whether cars count. */
  clear(a: THREE.Vector3, b: THREE.Vector3, cars: boolean): number;
  /** Height of the ground at a place. */
  floor(x: number, z: number): number;
  /** Bring a place back between the walls of a tunnel and under its vault, if it lies in one. */
  keep?(p: THREE.Vector3): void;
}

/** Where a shot stands: round the body from the way it flies (0 ahead of it, looking back), height above it as an angle, distance, how fast it goes round, and how far it leans. */
interface Shot { round: number; up: number; far: number; turn: number; lean: number }
const SHOTS: readonly Shot[] = [
  { round: 1.5, up: 0.2, far: 3.1, turn: -0.14, lean: 0.06 }, // beside it, low over the road
  { round: 0.4, up: 0.26, far: 3.5, turn: 0.18, lean: -0.05 }, // ahead: it comes flying at you, the wreck behind
  { round: 2.65, up: 0.3, far: 3.3, turn: -0.12, lean: 0.03 }, // close behind, along its way
  { round: 2.2, up: 0.92, far: 3.2, turn: -0.35, lean: 0.12 }, // from above
  { round: 2.8, up: 0.36, far: 3.3, turn: -0.95, lean: 0 }, // once round it
];
export const CRASH_SHOTS = SHOTS.length;

/** Seconds until the camera is where the shot wants it (more, the further it has to go round the body), and until it looks at the body. */
const ARRIVE = 0.75, ARRIVE_ROUND = 0.6, TURN_TO = 0.55, TURN_ROUND = 0.8;
/** After so many seconds the body is well inside the picture. */
const IN_SIGHT = 0.5;
/** When something stands in the way the camera goes round the body to where it has a better view, rad/s. */
const GO_ROUND = 1.7;
const FOV = 54;
/** How closely it follows, 1/s: what is left of the body's shaking. */
const FOLLOW = 10;
/** Further off than this, metres, it follows faster. */
const LOOSE = 0.3;
/** From the driver's seat it first goes along through the windscreen, seconds. */
const THROUGH = 0.32;
/** Nearest to the body, height over the ground, metres. */
const NEAREST = 1.7, OVER_GROUND = 0.34;
/** How quickly it rises over the body then, per second: a hop in one frame would be a jolt. */
const LIFT = 8;
/** For so long the body's own car is not in the way: it is still coming out of it. */
const LEAVES_CAR = 0.7;
/** Slower than this it has come to rest, m/s, after so many seconds. */
const STILL = 0.55, STILL_FOR = 0.5;

const ease = (x: number): number => { const t = Math.min(1, Math.max(0, x)); return t * t * t * (t * (6 * t - 15) + 10); };

export class CrashCamera {
  /** Set by the game; without it nothing is ever in the way and the ground is at 0. */
  around: CrashSurroundings | null = null;
  /** The body still moves (or has only just come out). */
  moving = false;
  /** Number of the shot taken, for tests. */
  shot = 0;
  private side = 1;
  private age = 0;
  private stillFor = 0;
  private known = false;
  private free = 1;
  private turned = 0;
  private startFov = FOV;
  private hold = 0;
  /** How far it is lifted where there is hardly any room beside the body, m. */
  private lift = 0;
  /** When it leaves its place, and when it begins to turn, s after the crash. */
  private leaveAt = 0;
  private lookAt = 0;
  private arrive = ARRIVE;
  private turnTo = TURN_TO;
  private startAngle = 0;
  private readonly raw = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly speed = new THREE.Vector3();
  /** The way it flies, level. */
  private readonly way = new THREE.Vector3(0, 0, 1);
  /** Where the camera was, seen from the body, and how it looked. */
  private readonly from = new THREE.Vector3();
  private readonly fromLook = new THREE.Quaternion();
  private readonly place = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly m = new THREE.Matrix4();
  private readonly start = new THREE.Vector3();

  /** Seconds since the crash. */
  get seconds(): number { return this.age; }

  /** From this camera, for a crash with this number; `vel`: how the car moved just before; `inside`: from a seat. */
  begin(cam: THREE.PerspectiveCamera, seed: number, vel: THREE.Vector3, inside = false): void {
    this.age = this.stillFor = this.turned = this.lift = 0;
    this.hold = inside ? THROUGH : 0;
    this.free = 1;
    this.moving = true;
    this.known = false;
    this.startFov = cam.fov;
    this.start.copy(cam.position);
    this.fromLook.copy(cam.quaternion);
    this.speed.copy(vel);
    this.way.set(vel.x, 0, vel.z);
    if (this.way.lengthSq() < 1) this.way.set(0, 0, -1).applyQuaternion(cam.quaternion).setY(0);
    if (this.way.lengthSq() < 1e-6) this.way.set(0, 0, 1);
    this.way.normalize();
    const n = Math.abs(Math.floor(seed)) >>> 0;
    this.shot = n % SHOTS.length;
    this.side = Math.floor(n / SHOTS.length) % 2 ? 1 : -1;
  }

  /** Where the body is now. `afresh`: it is known only from here on (before, the camera went by the car): it goes on from where it stands. */
  setTarget(x: number, y: number, z: number, afresh = false): void {
    this.raw.set(x, y, z);
    if (afresh) this.known = false;
  }

  /** Where the body is that it follows, without its shaking. */
  sight(out: THREE.Vector3): THREE.Vector3 { return out.copy(this.known ? this.target : this.raw); }

  shiftZ(dz: number): void {
    this.raw.z += dz; this.target.z += dz; this.start.z += dz;
  }

  /** Place the camera. `look`: free-look of the player, added to the shot (rad); `dt` 0: a pause, nothing moves on. */
  update(cam: THREE.PerspectiveCamera, lookYaw: number, lookPitch: number, dt: number, fovOffset: number): void {
    const t = this.target;
    if (!this.known) {
      this.known = true;
      if (this.age > 0) {
        // On from where the camera is and how it looks now, not from where it would be by this time.
        this.start.copy(cam.position);
        this.fromLook.copy(cam.quaternion);
        this.startFov = cam.fov;
      }
      this.leaveAt = Math.max(this.hold, this.age);
      this.lookAt = Math.max(this.hold * 0.35, this.age);
      t.copy(this.raw);
      this.from.subVectors(this.start, t);
      this.choose();
      const round = this.from.angleTo(this.spot(this.shot, this.side, 0, 0, this.w)) / Math.PI;
      this.arrive = ARRIVE + ARRIVE_ROUND * round;
      this.v.set(0, 0, -1).applyQuaternion(this.fromLook);
      this.startAngle = -1;
      this.turnTo = TURN_TO + TURN_ROUND * (this.v.angleTo(this.w.negate()) / Math.PI);
    } else if (dt > 0) {
      // The target moves on at the body's speed; what is wrong with that corrects place and speed, each by its share. So
      // it keeps up with a body at any speed, and shakes little with it.
      // (After a sudden knock it is far off for a moment: then it hurries, or the body would leave the picture.)
      this.v.subVectors(this.raw, t.addScaledVector(this.speed, dt));
      const k = 1 - Math.exp(-FOLLOW * (1 + Math.max(0, this.v.length() - LOOSE) * 6) * dt);
      t.addScaledVector(this.v, k);
      this.speed.addScaledVector(this.v, (k * k) / (2 - k) / dt);
      this.stillFor = this.speed.length() < STILL ? this.stillFor + dt : 0;
      this.moving = this.stillFor < STILL_FOR;
    }
    if (dt > 0) {
      this.age += dt;
      const s = SHOTS[this.shot], slow = this.moving ? 1 : 0.35;
      this.turned += s.turn * this.side * slow * dt * (this.age > 2.6 ? 0.45 : 1);
    }
    this.spot(this.shot, this.side, lookYaw, lookPitch, this.place);
    // From where the camera was: round the body, not through it.
    const k = ease((this.age - this.leaveAt) / this.arrive), r0 = Math.max(0.05, this.from.length()), r1 = this.place.length();
    this.v.copy(this.from).divideScalar(r0);
    this.w.copy(this.place).divideScalar(r1);
    if (this.v.dot(this.w) < -0.98) this.v.addScaledVector(this.v.y > 0.9 ? this.way : THREE.Object3D.DEFAULT_UP, 0.35).normalize();
    this.v.lerp(this.w, k).normalize().multiplyScalar(r0 + (r1 - r0) * k);
    this.place.addVectors(t, this.v);
    // What stands between the body and the camera brings it closer, at once; it goes back slowly.
    if (this.around) {
      const cars = this.age > LEAVES_CAR, far = this.v.length(), free = this.around.clear(t, this.place, cars), want = free < 1 ? Math.max(0.12, free * 0.9) : 1;
      this.free = want < this.free ? want : this.free + (want - this.free) * (1 - Math.exp(-2 * dt));
      if (free < 0.85 && k >= 1 && dt > 0) {
        const left = this.view(0.55, cars, lookYaw, lookPitch), right = this.view(-0.55, cars, lookYaw, lookPitch);
        if (Math.max(left, right) > free) this.turned += (left > right ? 1 : -1) * GO_ROUND * dt;
      }
      this.place.copy(t).addScaledVector(this.v, this.age > 0.12 ? this.free : 1);
      // Hardly any room beside it: from above, then. (Only for what something takes away: on its way out of the car it is near by itself.)
      const near = far * this.free, room = Math.min(NEAREST, far);
      const up = this.age > 0.12 && near < room ? Math.sqrt(room * room - near * near) : 0;
      this.lift += (up - this.lift) * (1 - Math.exp(-LIFT * dt));
      this.place.y += this.lift;
      this.place.y = Math.max(this.place.y, this.around.floor(this.place.x, this.place.z) + OVER_GROUND);
    } else this.place.y = Math.max(this.place.y, OVER_GROUND);
    this.around?.keep?.(this.place); // (last: a lift, or the first moment out of the car, may have put it behind the lining)
    cam.position.copy(this.place);
    // It turns to the body, a little ahead of it and above.
    this.w.copy(t).addScaledVector(this.speed, 0.02);
    this.w.y += 0.08;
    if (this.w.distanceToSquared(cam.position) > 1e-4) {
      this.q.setFromRotationMatrix(this.m.lookAt(cam.position, this.w, THREE.Object3D.DEFAULT_UP));
      const lean = SHOTS[this.shot].lean * this.side * k;
      this.q.multiply(this.leanQ.setFromAxisAngle(this.axis, lean));
      cam.quaternion.copy(this.fromLook).slerp(this.q, ease((this.age - this.lookAt) / this.turnTo));
      // However it turns, the body does not leave the picture on the way: it may be this far from the middle, less and less.
      const soon = ease((this.age - this.lookAt) / IN_SIGHT), off = cam.quaternion.angleTo(this.q);
      if (this.startAngle < 0) this.startAngle = Math.max(0.3, off);
      const most = this.startAngle * (1 - soon) + 0.3 * soon;
      if (off > most) cam.quaternion.slerp(this.q, 1 - most / off);
    }
    cam.fov = this.startFov + (FOV + fovOffset * 0.5 - this.startFov) * k;
    cam.updateProjectionMatrix();
  }

  private readonly leanQ = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3(0, 0, 1);

  /** The place of a shot, seen from the body. */
  private spot(shot: number, side: number, yaw: number, pitch: number, out: THREE.Vector3): THREE.Vector3 {
    const s = SHOTS[shot], a = Math.atan2(this.way.x, this.way.z) + s.round * side + this.turned + yaw, up = Math.min(1.35, Math.max(0.06, s.up - pitch)), far = s.far + (this.moving ? 0 : 0.35) * ease((this.stillFor - STILL_FOR) / 1.5);
    return out.set(Math.sin(a) * Math.cos(up) * far, Math.sin(up) * far, Math.cos(a) * Math.cos(up) * far);
  }

  /** How free the view is from `by` further round the body. */
  private view(by: number, cars: boolean, yaw: number, pitch: number): number {
    return this.around!.clear(this.target, this.spot(this.shot, this.side, yaw + by, pitch, this.w).add(this.target), cars);
  }

  /** The crash's own shot, or the next one with a free view. */
  private choose(): void {
    if (!this.around) return;
    for (let i = 0; i < SHOTS.length * 2; i++) {
      const shot = (this.shot + (i >> 1)) % SHOTS.length, side = i & 1 ? -this.side : this.side;
      this.v.copy(this.target).setY(this.target.y + 0.3);
      if (this.around.clear(this.v, this.spot(shot, side, 0, 0, this.w).add(this.v), false) < 0.97) continue;
      this.shot = shot;
      this.side = side;
      return;
    }
  }
}
