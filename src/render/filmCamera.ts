// Camera moves as a film crew makes them, for the moments nobody is driving by them: the hand that holds the camera, the way
// from the car on show into the driver's view, and the cameras beside the road for who watches. No allocation per frame.
import * as THREE from 'three';
import { terrainHeight } from '../world/chunkGeometry';
import { landmarkAt, STRETCH, underBridge } from '../world/landmarks';
import { ROAD, type Road } from '../world/road';
import { TUNNEL, workNear } from '../world/works';

const TAU = Math.PI * 2;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
/** 0 to 1 with a soft start and end. */
export const ease = (x: number): number => { const t = clamp(x, 0, 1); return t * t * t * (t * (6 * t - 15) + 10); };
const smooth = (x: number): number => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- spring

/** A value on a spring, and how fast it moves. */
export interface Sprung { x: number; v: number }
/** How stiff a spring is that has gone about half its way after `half` seconds. */
const stiffness = (half: number): number => 1.386294 / half;

/**
 * Pull `s` to `goal` without swinging past it. The exact solution, not a step of it: the same path at 30 and at 144 pictures
 * a second.
 */
export function spring(s: Sprung, goal: number, half: number, dt: number): number {
  if (!(dt > 0)) return s.x;
  const y = stiffness(half), j0 = s.x - goal, j1 = s.v + j0 * y, e = Math.exp(-y * dt);
  s.x = e * (j0 + j1 * dt) + goal;
  s.v = e * (s.v - j1 * y * dt);
  return s.x;
}

/** A push on a spring that rests at 0: it goes out by `far` and comes back. */
export function push(s: Sprung, far: number, half: number): void {
  s.v += far * Math.E * stiffness(half);
}

/** The same for a place: `off` (from where it wants to be) and its speed go to nothing. */
function springHome(off: THREE.Vector3, speed: THREE.Vector3, half: number, dt: number): void {
  const y = stiffness(half), e = Math.exp(-y * dt);
  speed.addScaledVector(off, y); // (now what the solution calls j1)
  off.addScaledVector(speed, dt).multiplyScalar(e);
  speed.multiplyScalar(e).addScaledVector(off, -y);
}

// ---------------------------------------------------------------- hand and dolly

/**
 * How a hand moves the camera it holds, -1..1, at time `t`: slow swaying (0.35 a second), breathing (0.9) and a little unrest
 * (2.1). Each place and each turn takes its own `n`, so they never go together. The same every time: no chance in it.
 */
export function hand(t: number, n: number): number {
  const own = 1 + 0.06 * Math.sin(n * 2.4);
  return 0.55 * Math.sin(TAU * 0.35 * own * t + n * 1.9) + 0.3 * Math.sin(TAU * 0.927 * own * t + n * 4.1) + 0.15 * Math.sin((TAU * 2.1 * t) / own + n * 2.7);
}

/** A camera on rails, there and back in `period` seconds: how far it is, 0..1, slow at both ends. */
export const dolly = (t: number, period: number): number => 0.5 - 0.5 * Math.cos((TAU * t) / period);

// ---------------------------------------------------------------- from the car on show into the driver's view

/** Pressing the pedals or steering cuts the rest of the way down to this, s. */
const HURRY = 0.35;
/** On its way round it rises first and then goes round: over the cars that stand beside ours at the start. */
const RISE_BY = 0.35, OVER = 0.35;
/** Half way round it is at least this high over the body's middle, also where the way ends lower: over the roof of a friend's car beside it, m. */
const CLEAR = 1.72;
/** Half the width and length of what counts as inside our car, m. */
const INSIDE_X = 1, INSIDE_Z = 2.3;

/**
 * How long the way may take, s: `left` is the time until the run starts by itself (a room), null when it waits for the
 * player. Into the seat (`inside`) a little longer: the camera turns right round on it. 0: no time for it, a cut.
 */
export const startSeconds = (left: number | null, inside = false): number => (left === null ? (inside ? 1.4 : 1.1) : left > 0.6 ? Math.min(1.5, left - 0.25) : 0);

/**
 * The way from the car on show into the view of its driver. The run stands on another road and in another lane than the car
 * on show, so the way is measured from the car: that stays where it is in the picture. Outside views: round the car on its
 * left, over whoever stands there. The view from inside: along its left side and in through the driver's window.
 */
export class StartShot {
  /** The camera is not in the car (yet): the car is drawn from outside. */
  outside = false;
  private far = 1;
  private rate = 0;
  private inside = false;
  private known = false;
  // The view on show, in the car's axes: x to its left, y up, z ahead.
  private readonly from = new THREE.Vector3();
  private readonly fromLook = new THREE.Quaternion();
  private fromFov = 40;
  private readonly to = new THREE.Vector3();
  private readonly toLook = new THREE.Quaternion();
  private readonly place = new THREE.Vector3();
  private readonly turnA = new THREE.Quaternion();
  private readonly turnB = new THREE.Quaternion();
  private readonly atCar = new THREE.Quaternion();
  private readonly yaw = new THREE.Quaternion();
  private readonly m = new THREE.Matrix4();
  private readonly middle = new THREE.Vector3(0, 0.1, 0);

  get running(): boolean { return this.far < 1; }
  /** Share of the way that is still to come. */
  get left(): number { return 1 - this.far; }

  /** Each frame the car is on show: where the camera is, from a car at `pos` that points to `heading`. */
  remember(cam: THREE.PerspectiveCamera, pos: THREE.Vector3, heading: number): void {
    this.known = true;
    this.fromFov = cam.fov;
    this.local(cam, pos, heading, this.from, this.fromLook);
  }

  /** Set off, for `seconds`; `inside`: the way ends in the driver's seat. */
  begin(seconds: number, inside: boolean): void {
    if (!this.known || !(seconds > 0)) return;
    this.far = 0;
    this.rate = 1 / seconds;
    this.inside = inside;
    this.outside = true;
  }

  /** The player drives already. */
  hurry(): void {
    if (this.running) this.rate = Math.max(this.rate, (1 - this.far) / HURRY);
  }

  stop(): void {
    this.far = 1;
    this.outside = false;
  }

  /** `cam` stands in the view the way ends in: put it where the way is. The first call is exactly the view on show. */
  apply(cam: THREE.PerspectiveCamera, pos: THREE.Vector3, heading: number, dt: number): void {
    const k = ease(this.far), { from, to, place } = this;
    this.local(cam, pos, heading, to, this.toLook);
    if (this.inside) {
      // One curve: past the front of the car, back along its side, and in at the window from the left.
      const u = 1 - k, a = u * u * u, b = 3 * u * u * k, c = 3 * u * k * k, d = k * k * k;
      place.set(
        a * from.x + b * 1.25 + c * (to.x + 1.65) + d * to.x,
        a * from.y + b * (0.6 * from.y + 0.4 * to.y + 0.1) + c * (to.y + 0.06) + d * to.y,
        a * from.z + b * 0.6 * from.z + c * to.z + d * to.z,
      );
      // It looks at the car, and turns to the road ahead while it comes along its side.
      this.lookAtCar(from, this.turnA).invert().multiply(this.fromLook);
      this.turnB.copy(this.lookAtCar(place, this.atCar)).multiply(this.turnA).slerp(this.toLook, smooth(k));
    } else {
      const a0 = Math.atan2(from.x, from.z), side = a0 < 0 ? -1 : 1, r0 = Math.hypot(from.x, from.z), r1 = Math.hypot(to.x, to.z);
      let a1 = Math.atan2(to.x, to.z);
      if (a1 * side < 0) a1 += side * TAU; // always on by the side it stands on
      const a = a0 + (a1 - a0) * k, r = r0 + (r1 - r0) * k, over = Math.sin(Math.PI * k);
      place.set(Math.sin(a) * r, from.y + (to.y - from.y) * smooth(k / RISE_BY) + (OVER + Math.max(0, CLEAR - to.y)) * over * over, Math.cos(a) * r);
      if (k <= 0) place.copy(from); else if (k >= 1) place.copy(to);
      // It keeps looking at the car; where both views do not look right at it, that part goes from the one to the other.
      this.lookAtCar(from, this.turnA).invert().multiply(this.fromLook);
      this.lookAtCar(to, this.turnB).invert().multiply(this.toLook);
      this.turnA.slerp(this.turnB, k);
      this.turnB.copy(this.lookAtCar(place, this.atCar)).multiply(this.turnA);
    }
    this.outside = !(Math.abs(place.x) < INSIDE_X && Math.abs(place.z) < INSIDE_Z);
    const s = Math.sin(heading), c = Math.cos(heading);
    cam.position.set(pos.x + c * place.x + s * place.z, pos.y + place.y, pos.z - s * place.x + c * place.z);
    cam.quaternion.copy(this.yaw.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, heading)).multiply(this.turnB);
    cam.fov = this.fromFov + (cam.fov - this.fromFov) * k;
    cam.updateProjectionMatrix();
    this.far = Math.min(1, this.far + this.rate * Math.max(0, dt));
    if (!this.running) this.outside = false; // the next frame is the driver's own view
  }

  /** The way a camera at `at` (car's axes) looks when it looks at the car. */
  private lookAtCar(at: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
    return out.setFromRotationMatrix(this.m.lookAt(at, this.middle, THREE.Object3D.DEFAULT_UP));
  }

  private local(cam: THREE.PerspectiveCamera, pos: THREE.Vector3, heading: number, at: THREE.Vector3, look: THREE.Quaternion): void {
    const s = Math.sin(heading), c = Math.cos(heading), dx = cam.position.x - pos.x, dz = cam.position.z - pos.z;
    at.set(c * dx - s * dz, cam.position.y - pos.y, s * dx + c * dz);
    look.copy(this.yaw.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -heading)).multiply(cam.quaternion);
  }
}

// ---------------------------------------------------------------- beside the road

/** What a camera beside the road has to know (game.ts). */
export interface Roadside {
  readonly road: Road;
  /** World z of the picture's z = 0. */
  originZ(): number;
  /** World z of the finish gate; NaN: no race. */
  gate(): number;
  /** How much of the way from a to b is free, 0..1 (crashCamera.ts). */
  clear(a: THREE.Vector3, b: THREE.Vector3, cars: boolean): number;
}

export const TRACKSIDE = {
  /** A post stands this far ahead of the car when it is taken, m: more the faster it drives. */
  near: 70, far: 110,
  /** How far outside the paved edge: behind the rail (0.2 to 0.5 m) and the legs of the gantries (1.1), before the trees (4.4). */
  out: 2,
  /** The next post when the car is so far past this one, m. */
  past: 35,
  /** Field of view, degrees. In between, the car keeps its size. */
  narrow: 14, wide: 50,
  /** The post of a race's finish: so far before the gate (its banner is painted on that side only), and kept until the car is this far past. */
  beforeGate: 24, pastGate: 60,
} as const;
/** Heights over the road, m, in turn. Lower than the first the rail hides half the car. */
const HEIGHTS = [1.7, 2.6, 2, 3.2, 2.3] as const, GATE_HEIGHT = 1.8;
/** From this far outside the paved edge on trees may stand in the way, m. */
const TREES = 4.2;
/** How high the picture is at the car, m (a car is 1.4 m high and 4.5 m long). */
const TALL = 8.6;
/** How closely it follows, and how much further ahead it looks, s. */
const FOLLOW = 0.18, LEAD = 0.05;
/** The car is somewhere else all of a sudden, m: another car, or a new run. */
const JUMP = 6;
/** Slower than this for so long it stands, m/s and s; backwards: it has turned round. Faster than GOING for so long it drives again. */
const STANDS = 2, STANDS_FOR = 4, BACK_FOR = 0.8, GOING = 9, GOING_FOR = 1.2;
/** The hand: metres, and share of the picture's angle. */
const HAND = 0.006, HAND_TURN = 0.006;

/**
 * The camera of who watches from beside the road: it stands behind the rail ahead of the car, turns with it as it comes by,
 * and is at the next place when it has gone. Everything on the way is checked before a place is taken: the ground, bridges
 * and where trees begin. While the car stands or has turned round there is nothing to see from there: `update` is false and
 * the car is shown from behind.
 */
export class TracksideCamera {
  /** Set by the game; without it there is no road to stand at. */
  beside: Roadside | null = null;
  /** The car it follows is a wreck: it stays with it, moving or not. */
  wreck = false;
  /** It stands at a post in this frame, and has come to it just now. */
  on = false;
  cut = false;
  /** Posts taken so far. */
  posts = 0;
  readonly post = new THREE.Vector3();
  private postZ = 0;
  private past: number = TRACKSIDE.past;
  private subject = -2;
  private known = false;
  private resting = true;
  private stood = 0;
  private back = 0;
  private going = 0;
  private time = 0;
  private readonly last = new THREE.Vector3();
  /** How the car moves on the picture, m/s: a wreck has no speed of its own. */
  private readonly move = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();
  private readonly aimMove = new THREE.Vector3();
  private readonly goal = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly pt = { x: 0, y: 0, z: 0 };
  private readonly way = { x: 0, z: 0 };

  /** Afresh: the view was chosen just now, or a new run began. */
  restart(): void {
    this.known = this.on = this.cut = false;
  }

  /** The number of the car on the picture. */
  follow(id: number): void {
    if (id === this.subject) return;
    this.subject = id;
    this.restart();
  }

  shiftZ(dz: number): void {
    this.post.z += dz; this.last.z += dz; this.aim.z += dz; this.goal.z += dz;
  }

  /** Place the camera for a car at `pos`; `unrest` 0..1: how much the hand moves it. False: the car is to be shown from behind. */
  update(cam: THREE.PerspectiveCamera, pos: THREE.Vector3, vel: THREE.Vector3, dt: number, unrest: number): boolean {
    const b = this.beside;
    this.cut = false;
    if (!b) return (this.on = false);
    const z = pos.z + b.originZ();
    this.watch(b.road, pos, vel, z, dt);
    if (this.resting) return (this.on = false);
    if (!this.on || (!this.wreck && (z - this.postZ > this.past || this.postZ - z > 190))) {
      this.on = this.choose(b, pos, z);
      if (!this.on) { this.resting = true; this.going = 0; return false; } // from behind for a while, then again
      this.cut = true;
    }
    this.turn(pos, dt);
    this.time = (this.time + Math.max(0, dt)) % 1000;
    const t = this.time, d = this.post.distanceTo(pos), size = TALL * Math.max(1, 1.5 / cam.aspect), a = HAND * unrest;
    cam.fov = clamp((Math.atan(size / 2 / Math.max(0.1, d)) * 360) / Math.PI, TRACKSIDE.narrow, TRACKSIDE.wide);
    // What the spring is behind never takes the car out of the picture.
    const most = 0.6 * d * Math.tan((cam.fov * Math.PI) / 360), off = this.v.subVectors(this.aim, this.goal).length();
    if (off > most) this.aim.copy(this.goal).addScaledVector(this.v, most / off);
    cam.position.set(this.post.x + a * hand(t, 1), this.post.y + a * hand(t, 2), this.post.z + a * hand(t, 3));
    cam.lookAt(this.aim);
    if (unrest > 0) {
      const r = (HAND_TURN * unrest * cam.fov * Math.PI) / 180;
      cam.rotateX(r * hand(t, 4));
      cam.rotateY(r * hand(t, 5));
    }
    cam.updateProjectionMatrix();
    return true;
  }

  /** How the car moves, and whether there is something to see from beside the road. */
  private watch(road: Road, pos: THREE.Vector3, vel: THREE.Vector3, z: number, dt: number): void {
    const jumped = this.known && dt > 0 && this.v.copy(this.move).multiplyScalar(-dt).add(pos).distanceToSquared(this.last) > JUMP * JUMP;
    const fresh = !this.known || jumped;
    if (fresh) {
      this.known = true;
      this.on = false;
      this.stood = this.back = this.going = 0;
      this.move.copy(vel);
    } else if (dt > 0) this.move.lerp(this.v.subVectors(pos, this.last).divideScalar(dt), 1 - Math.exp(-8 * dt));
    this.last.copy(pos);
    road.tangent(z, this.way);
    const along = this.move.x * this.way.x + this.move.z * this.way.z;
    if (fresh) { this.resting = along < GOING; return; }
    if (!(dt > 0)) return;
    if (this.resting) {
      this.going = along > GOING ? this.going + dt : 0;
      if (this.going > GOING_FOR) { this.resting = false; this.stood = this.back = 0; }
    } else if (!this.wreck) {
      this.stood = Math.abs(along) < STANDS ? this.stood + dt : 0;
      this.back = along < -STANDS ? this.back + dt : 0;
      if (this.stood > STANDS_FOR || this.back > BACK_FOR) { this.resting = true; this.going = 0; }
    }
  }

  /** Turn to the car: on a spring, but measured from how the car moves, or at speed it would hang back by metres. */
  private turn(pos: THREE.Vector3, dt: number): void {
    const { aim, aimMove, goal, v, w } = this;
    v.copy(pos).addScaledVector(this.move, LEAD);
    v.y += 0.25;
    if (this.cut) {
      goal.copy(v);
      aim.copy(v);
      aimMove.copy(this.move);
      return;
    }
    if (!(dt > 0)) return;
    w.subVectors(v, goal).divideScalar(dt); // how the goal moved in this frame
    aim.sub(goal);
    aimMove.sub(w);
    springHome(aim, aimMove, FOLLOW, dt);
    aim.add(v);
    aimMove.add(w);
    goal.copy(v);
  }

  /** The next place to stand, for a car at `z` along the road. */
  private choose(b: Roadside, pos: THREE.Vector3, z: number): boolean {
    const off = b.road.offsetAt(pos.x, z), side = off > 0 ? 1 : -1, lane = side * clamp(Math.abs(off), 2, ROAD.outerEdge - 1);
    const gate = b.gate() - TRACKSIDE.beforeGate - z; // (NaN without a race: none of this then)
    if (gate > 30 && gate < 150) for (let i = 0; i < 3; i++) if (this.stand(b, pos, z, lane, side, z + gate - i * 9, GATE_HEIGHT, TRACKSIDE.pastGate + i * 9)) return true;
    // Not so far that the car would be past the post at the gate before that one's turn comes.
    const most = gate >= 150 ? clamp(gate - 80, TRACKSIDE.near, TRACKSIDE.far) : TRACKSIDE.far, room = TRACKSIDE.far - TRACKSIDE.near;
    const first = room * clamp((this.move.length() - 15) / 35, 0, 1);
    for (let i = 0; i < 12; i++) {
      const ahead = Math.min(most, TRACKSIDE.near + ((first + i * 11) % (room + 0.5)));
      if (this.stand(b, pos, z, lane, side, z + ahead, HEIGHTS[(this.posts + i) % HEIGHTS.length], TRACKSIDE.past)) return true;
    }
    return false;
  }

  /** Take the place at `at` along the road, if one can stand there and see the car all the way past it. */
  private stand(b: Roadside, pos: THREE.Vector3, z: number, lane: number, side: number, at: number, height: number, past: number): boolean {
    const { road } = b, seed = road.seed, off = side * (ROAD.outerEdge + TRACKSIDE.out), v = this.v;
    road.pointAt(at, off, this.pt);
    if (underBridge(seed, at, off) || underBridge(seed, this.pt.z, off)) return false; // (in a bend it stands some metres off that distance)
    // From before the mouth of a tunnel to behind it there is rock between, and beside a bridge nothing to stand on.
    const work = workNear(seed, at, TRACKSIDE.far);
    if (work && (work.kind === TUNNEL ? z < work.to + 10 && at + past > work.from - 10 : at > work.from - 4 && at < work.to + 4)) return false;
    // The leg of a gantry a little before the post would stand in the picture for as long as the car is far off.
    const sign = landmarkAt(seed, Math.floor(at / STRETCH)), gate = b.gate();
    if (sign && sign.kind === 'signs' && inFront(sign.z, at)) return false;
    if (inFront(gate, at) || inFront(gate - 500, at) || inFront(gate - 1000, at)) return false;
    v.set(this.pt.x, Math.max(road.elevation(at) + height, terrainHeight(road, at, off) + 0.6), this.pt.z);
    for (let s = z; s < at + past; s += 15) if (!this.sees(road, v, s, lane)) return false;
    // What stands on the road (wrecks). Aimed over the rail: one looks over that, but it is higher for what drives into it.
    v.z -= b.originZ();
    this.w.set(pos.x, pos.y + 1.1, pos.z);
    this.goal.copy(v).setY(Math.max(v.y, road.elevation(at) + 1.6));
    if (b.clear(this.w, this.goal, false) < 0.97) return false;
    this.post.copy(v);
    this.postZ = at;
    this.past = past;
    this.posts++;
    return true;
  }

  /** Whether one sees a car at `z` in its lane from `eye` (world): nothing of the land between. */
  private sees(road: Road, eye: THREE.Vector3, z: number, lane: number): boolean {
    const p = road.pointAt(z, lane, this.pt), x = p.x, y = p.y + 0.9, end = p.z;
    for (let i = 1; i < 8; i++) {
      const t = i / 8, at = eye.z + (end - eye.z) * t, off = road.offsetAt(eye.x + (x - eye.x) * t, at), out = Math.abs(off) - ROAD.outerEdge;
      if (out > TREES || (out > 0.5 && underBridge(road.seed, at, off))) return false;
      if (eye.y + (y - eye.y) * t < (out > 0 ? terrainHeight(road, at, off) : road.elevation(at)) + 0.1) return false;
    }
    return true;
  }
}

/** Whether what stands at `z` is right in front of a post at `at`, or beside it. */
const inFront = (z: number, at: number): boolean => z > at - 16 && z < at + 8;
