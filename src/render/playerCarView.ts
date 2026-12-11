// Visual for the player's car: body plus four wheels following the vehicle controller
// (suspension travel, spin and steering). Hidden in cockpit view, where the cockpit model is drawn instead.
import * as THREE from 'three';
import type { PlayerCar } from '../vehicle/playerCar';
import { buildCarBody, buildWheel, SHAPES } from './carModel';

/** The physics body origin sits this far above the road when the car is at rest. */
export const BODY_ORIGIN_HEIGHT = 0.57;

export class PlayerCarView {
  readonly root = new THREE.Group();
  private readonly wheels: THREE.Mesh[] = [];
  private readonly spinQ = new THREE.Quaternion();
  private readonly steerQ = new THREE.Quaternion();
  private readonly axisX = new THREE.Vector3(1, 0, 0);

  constructor(material: THREE.Material, shadows: boolean) {
    const shape = SHAPES.player;
    const body = new THREE.Mesh(buildCarBody(shape, 0, new THREE.Color(0xc8302c)), material);
    body.position.y = -BODY_ORIGIN_HEIGHT;
    body.castShadow = shadows;
    this.root.add(body);
    const wheelGeo = buildWheel(shape.wheelRadius, 0.24);
    for (let i = 0; i < 4; i++) {
      const w = new THREE.Mesh(wheelGeo, material);
      w.castShadow = shadows;
      this.wheels.push(w);
      this.root.add(w);
    }
  }

  /** Copy the interpolated pose and the wheel states. */
  update(pos: THREE.Vector3, rot: THREE.Quaternion, car: PlayerCar): void {
    this.root.position.copy(pos);
    this.root.quaternion.copy(rot);
    const vc = car.vehicle;
    for (let i = 0; i < 4; i++) {
      const cp = vc.wheelChassisConnectionPointCs(i);
      const len = vc.wheelSuspensionLength(i) ?? 0.3;
      const w = this.wheels[i];
      if (cp) w.position.set(cp.x, cp.y - len, cp.z);
      this.spinQ.setFromAxisAngle(this.axisX, vc.wheelRotation(i) ?? 0);
      this.steerQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, vc.wheelSteering(i) ?? 0);
      w.quaternion.copy(this.steerQ).multiply(this.spinQ);
    }
  }

  setShadows(cast: boolean): void {
    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = cast;
    });
  }

  setVisible(v: boolean): void {
    this.root.visible = v;
  }
}
