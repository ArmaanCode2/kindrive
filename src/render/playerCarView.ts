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
import { buildCarBody, buildWheel, SHAPES } from './carModel';

export { BODY_ORIGIN_HEIGHT };

export const PLAYER_RED = 0xc8302c;
/** Wheel centre below the body origin at rest: ride height minus the wheel radius. */
const REST_WHEEL_Y = -(BODY_ORIGIN_HEIGHT - CAR_DIMENSIONS.wheelRadius);

/**
 * Wheels for a car we only know the pose of: rest positions, front wheels steered like the real car
 * (`steer` as in the car state), spin integrated from forward speed, sliding as far as the car moves sideways
 * (`sideSpeed`, positive left). Writes into `wheels`.
 */
export function fillRemoteWheels(wheels: WheelState[], steer: number, forwardSpeed: number, dt: number, sideSpeed = 0): void {
  const angle = steerFromWire(steer);
  const dSpin = (forwardSpeed * dt) / CAR_DIMENSIONS.wheelRadius;
  for (let i = 0; i < 4; i++) {
    const w = wheels[i];
    w.x = i % 2 === 0 ? CAR_DIMENSIONS.trackHalf : -CAR_DIMENSIONS.trackHalf;
    w.z = i < 2 ? CAR_DIMENSIONS.wheelBaseHalf : -CAR_DIMENSIONS.wheelBaseHalf;
    w.y = REST_WHEEL_Y;
    w.steer = i < 2 ? angle : 0;
    // Sideways over the road as the wheel stands: a countersteered front wheel rolls while the tail slides.
    const across = Math.abs(sideSpeed * Math.cos(w.steer) - forwardSpeed * Math.sin(w.steer));
    w.slide = Math.min(1, Math.max(0, (across - 1.6) / 4));
    w.spin = (w.spin + dSpin) % (Math.PI * 2);
  }
}

export class PlayerCarView {
  readonly root = new THREE.Group();
  private readonly body: THREE.Mesh;
  private readonly wheels: THREE.Mesh[] = [];
  private readonly spinQ = new THREE.Quaternion();
  private readonly steerQ = new THREE.Quaternion();
  private readonly axisX = new THREE.Vector3(1, 0, 0);
  private readonly remoteWheels: WheelState[] = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, spin: 0, steer: 0, slide: 0 }));
  private color: number;
  private faded = false;

  /**
   * `fadedMaterial` (optional) is swapped in by setFaded(true); without it the car is never faded.
   */
  constructor(
    private readonly material: THREE.Material, shadows: boolean, color = PLAYER_RED,
    private readonly fadedMaterial: THREE.Material | null = null,
  ) {
    const shape = SHAPES.player;
    this.color = color;
    // The glass is drawn by CabinRenderer (see-through, shared by every player car).
    this.body = new THREE.Mesh(buildCarBody(shape, 0, new THREE.Color(color), { cabinGlass: false }), material);
    this.body.position.y = -BODY_ORIGIN_HEIGHT;
    this.body.castShadow = shadows;
    this.root.add(this.body);
    const wheelGeo = buildWheel(shape.wheelRadius, 0.24);
    for (let i = 0; i < 4; i++) {
      const w = new THREE.Mesh(wheelGeo, material);
      w.castShadow = shadows;
      this.wheels.push(w);
      this.root.add(w);
    }
  }

  /** Copy the interpolated pose and the wheel states from the simulation snapshot. */
  update(pos: THREE.Vector3, rot: THREE.Quaternion, wheels: readonly WheelState[]): void {
    this.root.position.copy(pos);
    this.root.quaternion.copy(rot);
    for (let i = 0; i < 4; i++) {
      const s = wheels[i];
      const w = this.wheels[i];
      w.position.set(s.x, s.y, s.z);
      this.spinQ.setFromAxisAngle(this.axisX, s.spin);
      this.steerQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.steer);
      w.quaternion.copy(this.steerQ).multiply(this.spinQ);
    }
  }

  /** Another player's car: pose from its tracker, wheels made up from steering and speed. */
  updateRemote(pos: THREE.Vector3, rot: THREE.Quaternion, steer: number, forwardSpeed: number, dt: number, sideSpeed = 0): void {
    fillRemoteWheels(this.remoteWheels, steer, forwardSpeed, dt, sideSpeed);
    this.update(pos, rot, this.remoteWheels);
  }

  /** The wheels last drawn for another player's car. */
  get wheelStates(): readonly WheelState[] {
    return this.remoteWheels;
  }

  /** Repaint the body (a new run on another spawn slot). Rebuilds one geometry; not for every frame. */
  setBodyColor(color: number): void {
    if (color === this.color) return;
    this.color = color;
    const old = this.body.geometry;
    this.body.geometry = buildCarBody(SHAPES.player, 0, new THREE.Color(color), { cabinGlass: false });
    old.dispose();
  }

  setFaded(faded: boolean): void {
    if (faded === this.faded || !this.fadedMaterial) return;
    this.faded = faded;
    const m = faded ? this.fadedMaterial : this.material;
    this.body.material = m;
    for (const w of this.wheels) w.material = m;
  }

  setShadows(cast: boolean): void {
    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = cast;
    });
  }

  setVisible(v: boolean): void {
    this.root.visible = v;
  }

  get isFaded(): boolean {
    return this.faded;
  }
}
