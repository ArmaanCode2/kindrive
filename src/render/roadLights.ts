// Which lights burn where (P7): street lamps along the median, head and tail lights of traffic and players. Fills the
// glows of the frame (glows.ts); allocates nothing.
import * as THREE from 'three';
import type { Road } from '../world/road';
import { shareOf, TOWN } from '../world/regions';
import { inTunnel } from '../world/works';
import { AMBER, WHITE } from './atmosphere';
import type { DrawnCar } from './carModel';
import type { Glows } from './glows';
import { INDICATOR_OUT } from './heroCars';
import type { LampCones } from './lampCones';
import { LAMP } from './worldShading';

/** Pools of light are drawn for cars this near, metres; streaks on the road for those up to here (a flat sheet does not follow the hills further); from there on a car's two lights are one. */
const POOL_RANGE = 170;
const STREAK_RANGE = 100;
const ONE_LIGHT_FROM = 130;

export class RoadLights {
  /** 0..1: how much the cars' lights matter now, and how wet the road is (red light on it behind a car). */
  level = 0;
  wet = 0;
  /** How dark it is, 0..1, and where the camera is, at the height of the road there: asphalt mirrors the tail lights toward it, at night a dry one too. */
  dark = 0;
  readonly eye = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  private readonly pt = { x: 0, y: 0, z: 0 };

  constructor(private readonly glows: Glows, private readonly cones: LampCones | null = null) {}

  /** Street lamps between two distances along the road; none in a tunnel. `air`: how much of a cone the air shows under them. */
  lamps(road: Road, from: number, to: number, originZ: number, power: number, air = 0): void {
    this.cones?.begin();
    if (power > 0.01) this.posts(road, from, to, originZ, power, air);
    this.cones?.end();
  }

  private posts(road: Road, from: number, to: number, originZ: number, power: number, air: number): void {
    for (let z = Math.ceil((from - LAMP.spacing / 2) / LAMP.spacing) * LAMP.spacing + LAMP.spacing / 2; z <= to; z += LAMP.spacing) {
      if (inTunnel(road.seed, z)) continue;
      const town = shareOf(road.seed, z, TOWN), k = 5.6 * power, r = k * (AMBER[0] + (WHITE[0] - AMBER[0]) * town), g = k * (AMBER[1] + (WHITE[1] - AMBER[1]) * town), b = k * (AMBER[2] + (WHITE[2] - AMBER[2]) * town);
      for (let side = -1; side <= 1; side += 2) {
        road.pointAt(z, side * LAMP.arm, this.pt);
        this.glows.add(this.pt.x, this.pt.y + LAMP.height - 0.1, this.pt.z - originZ, 0.82, r, g, b, 0, 1, 1);
        this.cones?.add(this.pt.x, this.pt.y + LAMP.height - 0.1, this.pt.z - originZ, Math.hypot(this.pt.x - this.eye.x, this.pt.z - originZ - this.eye.z), air);
      }
    }
  }

  /** The indicator lights of one side (1: the driver's left), front and back. Seen by day too. */
  indicator(s: DrawnCar, pos: THREE.Vector3, rot: THREE.Quaternion, far: number, side: number): void {
    const { p, right, up, ahead, glows } = this, l = s.lamps;
    right.set(1, 0, 0).applyQuaternion(rot);
    up.set(0, 1, 0).applyQuaternion(rot);
    ahead.set(0, 0, 1).applyQuaternion(rot);
    const size = 0.34 + Math.min(0.5, far * 0.0035);
    p.copy(pos).addScaledVector(right, side * (l.headX + INDICATOR_OUT.head)).addScaledVector(up, l.headY).addScaledVector(ahead, (l.headSideZ ?? l.headZ) + 0.02);
    glows.add(p.x, p.y, p.z, size, 4.2, 1.75, 0.12, ahead.x + 0.5 * side * right.x, ahead.z + 0.5 * side * right.z);
    p.copy(pos).addScaledVector(right, side * (l.tailX + INDICATOR_OUT.tail)).addScaledVector(up, l.tailY).addScaledVector(ahead, (l.tailSideZ ?? l.tailZ) - 0.02);
    glows.add(p.x, p.y, p.z, size, 4.2, 1.75, 0.12, -ahead.x + 0.5 * side * right.x, -ahead.z + 0.5 * side * right.z);
  }

  /**
   * The lights of one car. `pos`: road level under its middle; `far`: metres from the camera; `brake` 0..1.
   * `beam`: also its light on the road (not for the car whose beam the road shader draws).
   */
  car(s: DrawnCar, pos: THREE.Vector3, rot: THREE.Quaternion, far: number, brake: number, beam = true): void {
    const on = this.level;
    if (on <= 0.01 && brake <= 0) return;
    const { p, right, up, ahead, glows } = this;
    right.set(1, 0, 0).applyQuaternion(rot);
    up.set(0, 1, 0).applyQuaternion(rot);
    ahead.set(0, 0, 1).applyQuaternion(rot);
    const l = s.lamps, half = s.length / 2;
    // Close to the camera (the car on show, one passed closely, our own from behind) a lamp is the lamp on the model, not a ball
    // of light: only a glow round it is left, more of it while braking.
    const near = Math.min(1, 0.08 + (far * far) / 900), red_ = Math.min(1, 0.05 + (far * far) / 1500), tail = 0.42 * on * red_ + 2.4 * brake * Math.min(1, 0.4 + red_);
    // (Who brakes must be told from who does not a good 150 m away: far off the light grows, as it does in the eye.)
    const wide = brake * (0.12 + 0.36 * Math.min(1, far / 140)), both = far < ONE_LIGHT_FROM, n = both ? 2 : 1, strength = both ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const side = both ? (i === 0 ? 1 : -1) : 0;
      if (on > 0.01) {
        p.copy(pos).addScaledVector(right, side * l.headX).addScaledVector(up, l.headY).addScaledVector(ahead, l.headZ + 0.03);
        const bright = on * strength * near;
        glows.add(p.x, p.y, p.z, 0.26 + 0.36 * near, 5.2 * bright, 4.9 * bright, 4.2 * bright, ahead.x, ahead.z);
      }
      p.copy(pos).addScaledVector(right, side * l.tailX).addScaledVector(up, l.tailY).addScaledVector(ahead, l.tailZ - 0.03);
      glows.add(p.x, p.y, p.z, 0.28 + 0.14 * red_ + wide, 2.2 * tail * strength, 0.05 * tail * strength, 0.06 * tail * strength, -ahead.x, -ahead.z);
    }
    if (s.thirdLight && brake > 0) {
      p.copy(pos).addScaledVector(up, s.thirdLight.y).addScaledVector(ahead, s.thirdLight.z - 0.03);
      if (far < 60) for (let i = -1; i <= 1; i++) glows.add(p.x + right.x * i * 0.09, p.y + right.y * i * 0.09, p.z + right.z * i * 0.09, 0.09, 3.4 * brake, 0.08 * brake, 0.09 * brake, -ahead.x, -ahead.z);
      else glows.add(p.x, p.y, p.z, 0.1 + 0.0022 * far, 4 * brake, 0.09 * brake, 0.11 * brake, -ahead.x, -ahead.z);
    }
    if (far > POOL_RANGE) return;
    const fade = 1 - far / POOL_RANGE;
    if (beam && on > 0.01) {
      p.copy(pos).addScaledVector(ahead, half - 0.3);
      glows.addPool(p, rot, 6.5, 26, 0.16 * on * fade, 0.15 * on * fade, 0.125 * on * fade);
    }
    const shine = (0.16 * this.dark + 0.5 * this.wet * (0.3 + 0.7 * this.dark)) * (0.5 * on + 1.4 * brake) * (1 - far / STREAK_RANGE);
    if (shine > 0.01 && far > 7) {
      p.copy(pos).addScaledVector(ahead, 0.2 - half);
      const { x, y, z } = this.eye, x1 = (x - p.x) * 0.75, y1 = (y - p.y) * 0.75, z1 = (z - p.z) * 0.75;
      if (x1 * ahead.x + z1 * ahead.z < -3) glows.addStreak(p, x1, y1, z1, l.tailX, shine, shine * 0.03, shine * 0.04); // (only of cars seen from behind)
    }
    const red = (0.05 + 0.2 * this.wet) * (0.4 * on + brake) * fade;
    if (red > 0.01) {
      p.copy(pos).addScaledVector(ahead, 0.2 - half);
      glows.addPool(p, rot, 3.4, -5 - 5 * this.wet, red, red * 0.05, red * 0.03);
    }
  }
}
