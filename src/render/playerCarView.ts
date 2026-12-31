// Visual for a player's car: body plus four wheels. The local car's wheels follow the vehicle
// controller (suspension travel, spin and steering) from the snapshot; hidden in cockpit view, where
// the cockpit model is drawn instead. Other players' cars (multiplayer) use the same view with their
// slot's body colour and made-up wheels (rest height, steering from the car state, spin from speed),
// drawn faded while their connection is stale or they are a ghost.
import * as THREE from 'three';
import { BODY_ORIGIN_HEIGHT } from '../game/simulation';
import type { WheelState } from '../game/snapshot';
import { steerFromWire } from '../vehicle/handling';
import { CAR_DIMENSIONS } from '../vehicle/playerCar';
import { CAR_IDS, DEFAULT_CAR, type CarId } from '../vehicle/cars';
import { SHAPES } from '../vehicle/shapes';
import { BodyMotion } from './bodyMotion';
import { isPictured, playerCar, playerWheel, readyLevel, rearWheel, shownAs, type Level } from './playerModels';
import { worn } from './playerColors';
import { CARS_LAYER, SHADOW_LAYER } from './scene';
import { coatOf } from './skins/coat';
import { policed } from './policeGlsl';
import { moving } from './uploads';
import { dented, dimmed } from './worldShading';

export { BODY_ORIGIN_HEIGHT };

export const PLAYER_RED = 0xc8302c;
/** Wheel centre below the body origin at rest: ride height minus the wheel radius. */
const WHITE = new THREE.Color(1, 1, 1), ONE = new THREE.Vector3(1, 1, 1);
/** No part of a car is further than this from its middle, metres. */
const REACH = 3;
/** From this speed on (m/s; back again below the second) a wheel is seen as a blur, not spoke by spoke: at 60 pictures a second those would seem to stand or to turn backward. */
const BLUR_FROM = 16, BLUR_UNTIL = 13;
/** Up to here a car is drawn in the detail of the quality level, and from here on with hardly any, metres. */
const NEAR = [30, 34, 60] as const, FAR = 110;
/** On High the finest model is for cars close by, m; from there to `MIDDLE` the one of Medium, once it is here. At every edge a car keeps the finer one a little longer than it takes to get it, or it would change all the time. */
const CLOSE = 16, MIDDLE = 45, KEEP = 1.5;
/** The sun sees every player's car in this detail at most: in the shadow map, a pixel of which is 2 to 4 cm, nobody tells it from the finest model, which has ten times the triangles. */
const SHADE: Level = 2;
/** So much is left of the glow over the headlamps while it indicates. */
const DIMMED_GLOW = 0.05;
const REST_WHEEL_Y = -(BODY_ORIGIN_HEIGHT - CAR_DIMENSIONS.wheelRadius);

/**
 * Wheels for a car we only know the pose of: rest positions, front wheels steered like the real car
 * (`steer` as in the car state), spin integrated from forward speed, sliding as far as the car moves sideways
 * (`sideSpeed`, positive left). `handbrake`: the rear ones stand still and slide. Writes into `wheels`.
 */
export function fillRemoteWheels(wheels: WheelState[], steer: number, forwardSpeed: number, dt: number, sideSpeed = 0, handbrake = false, car: CarId = DEFAULT_CAR): void {
  const angle = steerFromWire(steer);
  const dSpin = (forwardSpeed * dt) / CAR_DIMENSIONS.wheelRadius;
  for (let i = 0; i < 4; i++) {
    const w = wheels[i];
    const at = i < 2 ? SHAPES[car].front : SHAPES[car].rear;
    w.x = i % 2 === 0 ? at.x : -at.x;
    w.z = at.z;
    w.y = REST_WHEEL_Y;
    w.steer = i < 2 ? angle : 0;
    // Sideways over the road as the wheel stands: a countersteered front wheel rolls while the tail slides.
    const across = Math.abs(sideSpeed * Math.cos(w.steer) - forwardSpeed * Math.sin(w.steer));
    const locked = handbrake && i >= 2, over = locked ? Math.hypot(forwardSpeed, sideSpeed) : across;
    w.slide = Math.min(1, Math.max(0, (over - 1.6) / 4));
    if (!locked) w.spin = (w.spin + dSpin) % (Math.PI * 2);
  }
}

export class PlayerCarView {
  readonly root = new THREE.Group();
  /** How the body leans and dives on its wheels, and where it is drawn because of it. */
  readonly motion = new BodyMotion();
  readonly bodyPos = new THREE.Vector3();
  readonly bodyRot = new THREE.Quaternion();
  /** One instance: its instance colour paints the shared mesh. */
  private readonly body: THREE.InstancedMesh;
  private car: CarId = shownAs(DEFAULT_CAR);
  private rear = rearWheel(this.car);
  /** All four in one draw. */
  private readonly wheels: THREE.InstancedMesh;
  /** What throws the shadow while the car is drawn in more detail than SHADE: only the sun's camera sees them. */
  private readonly shade: THREE.InstancedMesh;
  private readonly wheelShade: THREE.InstancedMesh;
  private shadows: boolean;
  private readonly wheelPos = new THREE.Vector3();
  private readonly wheelRot = new THREE.Quaternion();
  private readonly wheelAt = new THREE.Matrix4();
  private readonly spinQ = new THREE.Quaternion();
  private readonly steerQ = new THREE.Quaternion();
  private readonly axisX = new THREE.Vector3(1, 0, 0);
  private readonly turned = new THREE.Quaternion(0, 1, 0, 0);
  private readonly remoteWheels: WheelState[] = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, spin: 0, steer: 0, slide: 0 }));
  private readonly paint = new THREE.Color();
  /** How far each wheel has turned, rad: physics turns wheels of one size, each car has its own. And where physics had them last. */
  private readonly turnedBy = new Float64Array(4);
  private readonly physicsSpin = new Float64Array(4);
  private readonly wheelSize = new THREE.Vector3(1, 1, 1);
  private color = -1;
  private dent = 0;
  /** Its hazard lights are on. */
  private blinks = false;
  /** A police car: with the number of this slot (-1: it is none). */
  private police = -1;
  private faded = false;
  /** Level of detail of the quality tier (0: High), and the one drawn now: further away it is one less. */
  private detail = 2;
  private drawn: Level = 2;
  private far = 0;
  /** The wheels turn too fast to see spokes. */
  private fast = false;
  private lastFront = 0;
  private lastRear = 0;
  /** On screen (or else not at all, or for its shadow only). */
  seen = true;
  private shadowOnly = false;
  private seenLayers = 1;
  /** Seconds since front and rear wheels last turned both: they do so with the physics steps, which a fast screen has pictures between. */
  private stood = 0;

  /**
   * `fadedMaterial` (optional) is swapped in by setFaded(true); without it the car is never faded.
   */
  constructor(
    private readonly material: THREE.Material, shadows: boolean, color = PLAYER_RED,
    private readonly fadedMaterial: THREE.Material | null = null,
  ) {
    // The glass is drawn by CabinRenderer (see-through, shared by every player car).
    this.body = new THREE.InstancedMesh(playerCar(this.car, this.drawn).body, material, 1);
    this.body.setMatrixAt(0, new THREE.Matrix4());
    // Out of the picture it is not drawn: without this three.js would measure the one instance once and never again.
    this.body.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, BODY_ORIGIN_HEIGHT, 0), REACH);
    this.setBodyColor(color);
    this.body.position.y = -BODY_ORIGIN_HEIGHT;
    this.root.add(this.body);
    this.wheels = new THREE.InstancedMesh(playerWheel(this.car, this.drawn), material, 4);
    this.body.renderOrder = this.wheels.renderOrder = -2; // before the road: what they hide of it is then not worked out
    playerWheel(this.car, this.drawn, true); // as for dress()
    // Instances with a colour like the body: the same shader. White is a wheel as it is; the green of it says how far the
    // wheel has turned, so that its caliper can stay behind (worldShading.ts, STILL).
    for (let i = 0; i < 4; i++) this.wheels.setColorAt(i, WHITE);
    moving(this.wheels);
    this.wheels.boundingSphere = new THREE.Sphere(new THREE.Vector3(), REACH);
    this.root.add(this.wheels);
    // (Over the body, so it leans with it; and the wheels' places are the same numbers. Their colours as well, though nobody sees them: without any a shader of its own would be compiled for them at every start.)
    this.shade = new THREE.InstancedMesh(playerCar(this.car, SHADE).body, material, 1);
    this.shade.setMatrixAt(0, new THREE.Matrix4());
    this.shade.instanceColor = this.body.instanceColor;
    this.shade.boundingSphere = this.body.boundingSphere;
    this.body.add(this.shade);
    this.wheelShade = new THREE.InstancedMesh(playerWheel(this.car, SHADE), material, 4);
    this.wheelShade.instanceMatrix = this.wheels.instanceMatrix;
    this.wheelShade.instanceColor = this.wheels.instanceColor;
    this.wheelShade.boundingSphere = this.wheels.boundingSphere;
    this.wheels.add(this.wheelShade);
    this.body.layers.enable(CARS_LAYER);
    this.wheels.layers.enable(CARS_LAYER);
    this.shade.layers.set(SHADOW_LAYER);
    this.wheelShade.layers.set(SHADOW_LAYER);
    this.shadows = shadows;
    this.dye();
    this.castFrom();
  }

  /** The model that is drawn throws the shadow, or the simpler one in its place. */
  private castFrom(): void {
    const own = this.drawn >= SHADE;
    this.body.castShadow = this.wheels.castShadow = this.shadows && own;
    this.shade.castShadow = this.wheelShade.castShadow = this.shadows && !own;
    this.body.receiveShadow = this.wheels.receiveShadow = this.shadows;
    this.shade.visible = this.wheelShade.visible = this.shadows && !own;
  }

  /** Copy the interpolated pose and the wheel states from the simulation snapshot; `vel` and `dt` move the body on its springs. */
  update(pos: THREE.Vector3, rot: THREE.Quaternion, wheels: readonly WheelState[], vel: THREE.Vector3, dt: number): void {
    this.root.position.copy(pos);
    this.root.quaternion.copy(rot);
    const m = this.motion;
    m.step(rot, vel, dt);
    m.pose(pos, rot, this.bodyPos, this.bodyRot);
    this.body.quaternion.copy(m.turn);
    this.body.position.set(0, -BODY_ORIGIN_HEIGHT, 0).applyQuaternion(m.turn).add(m.offset);
    const shape = SHAPES[this.car], back = this.rear;
    for (let i = 0; i < 4; i++) {
      const s = wheels[i], at = i < 2 ? shape.front : shape.rear;
      let by = (s.spin - this.physicsSpin[i]) % (2 * Math.PI);
      if (by > Math.PI) by -= 2 * Math.PI; else if (by < -Math.PI) by += 2 * Math.PI;
      this.physicsSpin[i] = s.spin;
      const spin = (this.turnedBy[i] = (this.turnedBy[i] + (by * CAR_DIMENSIONS.wheelRadius) / at.radius) % (2 * Math.PI));
      this.wheelPos.set(i % 2 === 0 ? at.x : -at.x, s.y + at.radius - CAR_DIMENSIONS.wheelRadius, at.z);
      this.spinQ.setFromAxisAngle(this.axisX, spin);
      this.steerQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.steer);
      this.wheelRot.copy(this.steerQ).multiply(this.spinQ);
      if (i % 2 === 1) this.wheelRot.multiply(this.turned); // the right ones: outside out
      this.wheels.setMatrixAt(i, this.wheelAt.compose(this.wheelPos, this.wheelRot, i < 2 ? ONE : this.wheelSize.set(back[0], back[1], back[1])));
      this.wheels.instanceColor!.setY(i, i % 2 === 1 ? spin + Math.PI : -spin);
    }
    this.wheels.instanceMatrix.needsUpdate = true;
    this.wheels.instanceColor!.needsUpdate = true;
    // (Wheels that are braked to a stop slide without turning; the handbrake stops the rear ones only.)
    const front = wheels[0].spin, rear = wheels[2].spin;
    this.stood = Math.abs(front - this.lastFront) > 0.02 && Math.abs(rear - this.lastRear) > 0.02 ? 0 : this.stood + Math.max(0, dt);
    const fast = vel.lengthSq() > (this.fast ? BLUR_UNTIL * BLUR_UNTIL : BLUR_FROM * BLUR_FROM) && this.stood < 0.1;
    this.lastFront = front;
    this.lastRear = rear;
    if (fast !== this.fast) { this.fast = fast; this.wheels.geometry = playerWheel(this.car, this.drawn, fast); }
  }

  /** Another player's car: pose from its tracker, wheels made up from steering and speed. */
  updateRemote(pos: THREE.Vector3, rot: THREE.Quaternion, steer: number, forwardSpeed: number, vel: THREE.Vector3, dt: number, sideSpeed = 0, handbrake = false): void {
    fillRemoteWheels(this.remoteWheels, steer, forwardSpeed, dt, sideSpeed, handbrake, this.car);
    this.update(pos, rot, this.remoteWheels, vel, dt);
  }

  /** The wheels last drawn for another player's car. */
  get wheelStates(): readonly WheelState[] {
    return this.remoteWheels;
  }

  /** Which car it is (`carId`: the one that is drawn, while its own model is on its way). */
  setCar(id: CarId): void {
    const car = shownAs(id);
    if (car === this.car) return;
    this.car = car;
    this.motion.reset();
    this.motion.setCar(car);
    this.rear = rearWheel(car);
    this.setDistance(this.far);
    this.dress();
    this.coat(); // (each car wears its own police lettering, and some their own paint)
  }

  /** Detail for the quality tier: 0 in full (High), 1 (Medium), 2 (Low). Call it again when that level of this car has come. */
  setDetail(level: number): void {
    this.detail = level;
    this.setDistance(0);
  }

  /** How far the camera is, metres: a car across the field needs fewer triangles. */
  setDistance(far: number): void {
    this.far = far;
    const middle = this.detail === 0 && readyLevel(this.car, 1) === 1, ready = readyLevel(this.car, this.detail);
    const near = (middle ? Math.min(ready, 1) : ready) as Level; // (while the finest is on its way: never simpler close by than further off)
    const level: Level = this.within(middle ? CLOSE : NEAR[this.detail], near) ? near : middle && this.within(MIDDLE, 1) ? 1 : this.within(FAR, 2) ? 2 : 3;
    if (level === this.drawn) return;
    this.drawn = level;
    this.dress();
  }

  /** Nearer than `edge`, up to which it is drawn with `level`. */
  private within(edge: number, level: number): boolean {
    return this.far < edge + (this.drawn <= level ? KEEP : 0);
  }

  /** The meshes are shared: nothing to dispose of. */
  private dress(): void {
    this.body.geometry = playerCar(this.car, this.drawn).body;
    this.wheels.geometry = playerWheel(this.car, this.drawn, this.fast);
    playerWheel(this.car, this.drawn, !this.fast); // made now, not in the middle of a drive
    this.shade.geometry = playerCar(this.car, SHADE).body;
    this.wheelShade.geometry = playerWheel(this.car, SHADE);
    this.dye();
    this.castFrom();
  }

  /** The paint of this car: some have one of their own, or pictures on it. */
  private dye(): void {
    this.body.material = this.wheels.material = coatOf(this.faded && this.fadedMaterial ? this.fadedMaterial : this.material, this.car, this.police >= 0);
    this.shade.material = this.wheelShade.material = coatOf(this.material, this.car, this.police >= 0);
  }

  get carId(): CarId {
    return this.car;
  }

  /** Repaint the body (a new run on another spawn slot). */
  setBodyColor(color: number): void {
    if (color === this.color) return;
    this.color = color;
    this.coat();
  }

  /** How far the front is pushed in, 0..1 (worldShading.ts, dented). */
  setDent(front: number): void {
    if (front === this.dent) return;
    this.dent = front;
    this.coat();
  }

  /** Its hazard lights are on: its headlamps are dimmed meanwhile (worldShading.ts, dimmed). */
  setBlinks(on: boolean): void {
    if (on === this.blinks) return;
    this.blinks = on;
    this.coat();
  }

  /** A police car from now on, of player `slot`; or -1: an ordinary one. Its paint changes, nothing is made (policeGlsl.ts). */
  setPolice(slot: number): void {
    if (slot === this.police) return;
    this.police = slot;
    this.dye();
    this.coat();
  }

  /** What sits on the bodywork has to know it: the level of detail drawn now, how far off it is seen from, and whether there is a push bar in front (plates.ts). */
  get level(): Level { return this.drawn; }
  get distance(): number { return this.far; }
  get isPolice(): boolean { return this.police >= 0; }

  /**
   * How much is left of the glow over its headlamps, 0..1: from 30 m on that is a ball of light, and an orange one stands beside or in it. The lamps of the cars with pictures glow by
   * day, too, in the shape of the lamp: over a nose that is pushed in all the way they would hang in the air.
   */
  get white(): number { return this.dent >= 1 && isPictured(this.car) ? 0 : this.blinks ? DIMMED_GLOW : 1; }
  /** How far its front is pushed in, 0..1, and its colour as it is drawn. */
  get dentIn(): number { return this.dent; }
  get bodyColor(): number { return worn(this.car, this.color, this.police >= 0); }

  private coat(): void {
    this.paint.set(this.bodyColor);
    const red = dented(this.paint.r, this.dent);
    this.body.setColorAt(0, this.paint.setRGB(this.police < 0 ? red : policed(red, CAR_IDS.indexOf(this.car), this.police), this.paint.g, dimmed(this.paint.b, this.blinks)));
    this.body.instanceColor!.needsUpdate = true;
  }

  setFaded(faded: boolean): void {
    if (faded === this.faded || !this.fadedMaterial) return;
    this.faded = faded;
    this.dye();
  }

  setShadows(cast: boolean): void {
    this.shadows = cast;
    this.castFrom();
  }

  /** `shadowOnly`: the camera sits in it, so it is not drawn; the sun still sees it. */
  setVisible(v: boolean, shadowOnly = false): void {
    this.seen = v;
    this.root.visible = v || shadowOnly;
    if (shadowOnly === this.shadowOnly) return;
    this.shadowOnly = shadowOnly;
    if (shadowOnly) this.seenLayers = this.body.layers.mask;
    this.body.layers.mask = this.wheels.layers.mask = shadowOnly ? 1 << SHADOW_LAYER : this.seenLayers;
  }

  get isFaded(): boolean {
    return this.faded;
  }
}
