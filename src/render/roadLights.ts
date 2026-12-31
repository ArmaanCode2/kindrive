// Which lights burn where (P7): street lamps along the median, head and tail lights of traffic and players. Fills the
// glows of the frame (glows.ts); allocates nothing.
import * as THREE from 'three';
import type { Road } from '../world/road';
import { shareOf, TOWN } from '../world/regions';
import { lampOff } from '../world/lamps';
import { inTunnel } from '../world/works';
import { AMBER, WHITE } from './atmosphere';
import type { AirVolume } from './airVolume';
import type { DrawnCar, LampRow } from './carModel';
import type { Glows } from './glows';
import { INDICATOR_OUT } from './heroCars';
import { LAMP, WORLD } from './worldShading';

/** Pools of light are drawn for cars this near, metres; streaks on the road for those up to here (a flat sheet does not follow the hills further); from there on a car's two lights are one. */
const POOL_RANGE = 170;
const STREAK_RANGE = 100;
const ONE_LIGHT_FROM = 130;
/** The glow of brake lights, how much they grow with the distance (0: not at all), and the red streaks on the road behind tail lights (0: none). */
const BRAKE_GLOW = 2.4;
const BRAKE_GROWS = 0.36;
const RED_STREAKS = 1;
/** How bright the light of a car without white lamps is far off, beside that of a row of them close by: more, and its red turns pink. */
const OWN_FAR = 0.5;
/** The headlights of a car up to so far behind ours are seen on its back, metres. */
const BACK_LIT = 26;
/** Light of brake lamps and of other cars' headlights in the fog; 0: none. */
const RED_AIR = 0.32;
const WHITE_AIR = 2.5;

export class RoadLights {
  /** 0..1: how much the cars' lights matter now, and how wet the road is (red light on it behind a car). */
  level = 0;
  wet = 0;
  /** How much fog and rain there is for the lamps to light, 0..1. */
  hazy = 0;
  /** How dark it is, 0..1, and where the camera is, at the height of the road there: asphalt mirrors the tail lights toward it, at night a dry one too. */
  dark = 0;
  /** Light is added up before the tone curve (Medium, High) or on the finished picture (Low), where the same light shows more. */
  hdr = true;
  readonly eye = new THREE.Vector3();
  private readonly town = new Float32Array(64);
  private readonly townPost = new Float64Array(64).fill(Number.NaN);
  private readonly townSeed = new Float64Array(64).fill(Number.NaN);
  private readonly p = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  private readonly pt = { x: 0, y: 0, z: 0 };

  /** `air`: the fog that their lamps light (airVolume.ts). */
  constructor(private readonly glows: Glows, private readonly air: Pick<AirVolume, 'add'> | null = null) {}

  /** How much of a town it is at a post. Kept, as working it out for each post in every picture leaves garbage where one round of regions ends (regions.ts). */
  private townAt(seed: number, post: number): number {
    const i = post & 63;
    if (this.townPost[i] !== post || this.townSeed[i] !== seed) {
      this.townPost[i] = post;
      this.townSeed[i] = seed;
      this.town[i] = shareOf(seed, (post + 0.5) * LAMP.spacing, TOWN);
    }
    return this.town[i];
  }

  /** Who is behind this car shines on its back: ours, or the one we watch. Asked for anew in every picture, before the cars are drawn. */
  follow(pos: THREE.Vector3, rot: THREE.Quaternion): void {
    this.ours.copy(pos);
    this.oursAhead.set(0, 0, 1).applyQuaternion(rot);
    WORLD.kdBehind.value.w = 0;
  }
  private readonly ours = new THREE.Vector3();
  private readonly oursAhead = new THREE.Vector3(0, 0, 1);

  /** Street lamps between two distances along the road; none in a tunnel. */
  lamps(road: Road, from: number, to: number, originZ: number, power: number): void {
    if (power <= 0.01) return;
    for (let z = Math.ceil((from - LAMP.spacing / 2) / LAMP.spacing) * LAMP.spacing + LAMP.spacing / 2; z <= to; z += LAMP.spacing) {
      if (lampOff(road.seed, Math.floor(z / LAMP.spacing)) || inTunnel(road.seed, z)) continue;
      const town = this.townAt(road.seed, Math.floor(z / LAMP.spacing)), k = 5.6 * power, r = k * (AMBER[0] + (WHITE[0] - AMBER[0]) * town), g = k * (AMBER[1] + (WHITE[1] - AMBER[1]) * town), b = k * (AMBER[2] + (WHITE[2] - AMBER[2]) * town);
      for (let side = -1; side <= 1; side += 2) {
        road.pointAt(z, side * LAMP.arm, this.pt);
        this.glows.add(this.pt.x, this.pt.y + LAMP.height - 0.1, this.pt.z - originZ, 0.82, r, g, b, 0, 1, 1);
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
    p.copy(pos).addScaledVector(right, side * (l.headSideX ?? l.headX + INDICATOR_OUT.head)).addScaledVector(up, l.headSideY ?? l.headY).addScaledVector(ahead, (l.headSideZ ?? l.headZ) + 0.02);
    glows.add(p.x, p.y, p.z, size, 4.2, 1.75, 0.12, ahead.x + 0.5 * side * right.x, ahead.z + 0.5 * side * right.z);
    p.copy(pos).addScaledVector(right, side * (l.tailSideX ?? l.tailX + INDICATOR_OUT.tail)).addScaledVector(up, l.tailSideY ?? l.tailY).addScaledVector(ahead, (l.tailSideZ ?? l.tailZ) - 0.02);
    glows.add(p.x, p.y, p.z, size, 4.2, 1.75, 0.12, -ahead.x + 0.5 * side * right.x, -ahead.z + 0.5 * side * right.z);
  }

  /** A small soft glow at each place of a lamp of one side (1: left), shining ahead (`way` 1) or back (-1): what one sees of the lamp itself is on the model. `left`, 0..1: so much of its least glow is left, too: none far off, none over a crushed nose. */
  private along(row: LampRow, side: number, pos: THREE.Vector3, way: 1 | -1, grown: number, power: number, left: number, r: number, g: number, b: number): void {
    const { p, right, up, ahead, glows } = this, { at } = row, k = Math.max(power, (row.least ?? 0) * left) * row.bright * (this.hdr ? 1 : 0.5), c = row.color; // (on Low nothing is brighter than white: more would outshine the indicators in it)
    for (let i = 0; i < at.length; i += 3) {
      p.copy(pos).addScaledVector(right, side * at[i]).addScaledVector(up, at[i + 1]).addScaledVector(ahead, at[i + 2] + way * 0.02);
      glows.add(p.x, p.y, p.z, row.size * grown, (c ? c[0] : r) * k, (c ? c[1] : g) * k, (c ? c[2] : b) * k, way * ahead.x, way * ahead.z, 0, true);
    }
  }

  /**
   * The lights of one car. `pos`: road level under its middle; `far`: metres from the camera; `brake` 0..1.
   * `beam`: also its light on the road (not for the car whose beam the road shader draws). `white`: so much of its headlamps burns (they are dimmed while it indicates).
   */
  car(s: DrawnCar, pos: THREE.Vector3, rot: THREE.Quaternion, far: number, brake: number, beam = true, white = 1): void {
    const on = this.level;
    if (on <= 0.01 && brake <= 0 && !s.rows?.day) return; // (by day none glows but the few that are to)
    const { p, right, up, ahead, glows } = this;
    right.set(1, 0, 0).applyQuaternion(rot);
    up.set(0, 1, 0).applyQuaternion(rot);
    ahead.set(0, 0, 1).applyQuaternion(rot);
    const l = s.lamps, half = s.length / 2;
    // Close to the camera (the car on show, one passed closely, our own from behind) a lamp is the lamp on the model, not a ball
    // of light: only a glow round it is left, more of it while braking.
    const near = Math.min(1, 0.08 + (far * far) / 900), red_ = Math.min(1, 0.05 + (far * far) / 1500), tail = 0.42 * on * red_ + BRAKE_GLOW * brake * Math.min(1, 0.4 + red_);
    // (Who brakes must be told from who does not a good 150 m away: far off the light grows, as it does in the eye.)
    const wide = brake * (0.12 + BRAKE_GROWS * Math.min(1, far / 140)), both = far < ONE_LIGHT_FROM, n = both ? 2 : 1, strength = both ? 1 : 2;
    // A row of lamps or a line of light glows softly all along it as long as one sees that it is one; farther off it is one light, like the others. (Without white lamps of its own it has the colour of the day lights there, too.)
    const rows = s.rows, own = rows && !rows.head ? rows.day?.color : undefined, r = own ? own[0] * OWN_FAR : 5.2, g = own ? own[1] * OWN_FAR : 4.9, b = own ? own[2] * OWN_FAR : 4.2, apart = rows ? Math.min(1, Math.max(0, (42 - far) / 30)) : 0, one = 1 - apart;
    for (let i = 0; i < n; i++) {
      const side = both ? (i === 0 ? 1 : -1) : 0;
      if (on > 0.01) {
        p.copy(pos).addScaledVector(right, side * l.headX).addScaledVector(up, l.headY).addScaledVector(ahead, l.headZ + 0.03);
        const bright = on * strength * near * white;
        if (one > 0) glows.add(p.x, p.y, p.z, 0.26 + 0.36 * near, r * bright * one, g * bright * one, b * bright * one, ahead.x, ahead.z);
        if (rows?.head && apart > 0) this.along(rows.head, side, pos, 1, 1 + near, bright * apart, apart * white, 5.2, 4.9, 4.2);
      }
      // (Day lights in a colour of their own beside the headlamps.)
      if (rows?.day && apart > 0) this.along(rows.day, side, pos, 1, 1, Math.max(on, 0.5) * apart * white, apart * white, 5.2, 4.9, 4.2);
      p.copy(pos).addScaledVector(right, side * l.tailX).addScaledVector(up, l.tailY).addScaledVector(ahead, l.tailZ - 0.03);
      const red = tail * strength * one;
      if (one > 0) glows.add(p.x, p.y, p.z, 0.28 + 0.14 * red_ + wide, 2.2 * red, 0.05 * red, 0.06 * red, -ahead.x, -ahead.z);
      if (rows && apart > 0) this.along(rows.tail, side, pos, -1, 1, tail * apart, apart, 2.2, 0.05, 0.06);
    }
    if (s.thirdLight && brake > 0) {
      p.copy(pos).addScaledVector(up, s.thirdLight.y).addScaledVector(ahead, s.thirdLight.z - 0.03);
      const half = s.thirdLight.half ?? 0.09, dots = s.thirdLight.dots ?? 3, each = brake * (3 / dots);
      if (far < 60) for (let k = 0; k < dots; k++) { const i = (2 * k) / (dots - 1) - 1; glows.add(p.x + right.x * i * half, p.y + right.y * i * half, p.z + right.z * i * half, 0.09, 3.4 * each, 0.08 * each, 0.09 * each, -ahead.x, -ahead.z); }
      else glows.add(p.x, p.y, p.z, 0.1 + 0.0022 * far, 4 * brake, 0.09 * brake, 0.11 * brake, -ahead.x, -ahead.z);
    }
    // Right behind our car, its headlights light our back: more the nearer it is and the straighter behind us.
    if (on > 0.01) {
      const x = this.ours.x - pos.x, z = this.ours.z - pos.z, a = this.oursAhead, along = x * a.x + z * a.z, beside = Math.abs(x * a.z - z * a.x), back = WORLD.kdBehind.value;
      if (along > 4 && along < BACK_LIT && beside < 5) {
        const k = on * this.dark * (1 - along / BACK_LIT) * (1 - beside / 5) * Math.min(1, along - 4);
        if (k > back.w && ahead.x * a.x + ahead.z * a.z > 0.7) { p.copy(pos).addScaledVector(up, l.headY).addScaledVector(ahead, l.headZ); back.set(p.x, p.y, p.z, k); }
      }
    }
    // Its lamps light the fog: a beam before one that comes toward us, red behind one that brakes. (By day next to nothing; and little of the car right before the camera, or the whole picture would be red.)
    if (this.air) {
      const behind = (this.eye.x - pos.x) * ahead.x + (this.eye.z - pos.z) * ahead.z < 0, close = Math.min(1, (far * far) / 400), k = this.hazy * (behind ? RED_AIR * brake * (0.15 + 0.85 * close) * (0.05 + 0.95 * this.dark) : WHITE_AIR * on * close * (0.2 + 0.8 * this.dark));
      if (k > 0.004) {
        p.copy(pos).addScaledVector(up, behind ? l.tailY : l.headY).addScaledVector(ahead, behind ? l.tailZ - 0.7 : l.headZ + 0.2);
        if (behind) this.air.add(p.x, p.y, p.z, far, k, 0.02 * k, 0.025 * k); else this.air.add(p.x, p.y, p.z, far, k, own ? (k * g) / r : 0.94 * k, own ? (k * b) / r : 0.82 * k, ahead.x, ahead.z);
      }
    }
    if (far > POOL_RANGE) return;
    const fade = 1 - far / POOL_RANGE;
    if (beam && on > 0.01) {
      p.copy(pos).addScaledVector(ahead, half - 0.3);
      glows.addPool(p, rot, 6.5, 26, 0.16 * on * fade, 0.15 * on * fade, 0.125 * on * fade);
    }
    const shine = RED_STREAKS * (0.16 * this.dark + 0.5 * this.wet * (0.3 + 0.7 * this.dark)) * (0.45 * on + 0.55 * brake) * (1 - far / STREAK_RANGE) * (this.hdr ? 1.8 : 1);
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
