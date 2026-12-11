// Visual for the player's car: body plus four wheels following the vehicle controller
// (suspension travel, spin and steering). Hidden in cockpit view, where the cockpit model is drawn instead.
import * as THREE from 'three';
import { BODY_ORIGIN_HEIGHT } from '../game/simulation';
import type { WheelState } from '../game/snapshot';
import { buildCarBody, buildWheel, SHAPES } from './carModel';

export { BODY_ORIGIN_HEIGHT };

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

  setShadows(cast: boolean): void {
    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = cast;
    });
  }

  setVisible(v: boolean): void {
    this.root.visible = v;
  }
}
