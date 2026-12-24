// What tyres do to the road and the air (P7): marks and smoke when they slide, spray when it is wet. Decides where and
// how much; skids.ts and puffs.ts draw it. Also sparks (sparks.ts) where a car rubs along a rail or the concrete. Own car and friends alike; traffic only sprays. Allocates nothing per frame.
import * as THREE from 'three';
import type { WheelState } from '../game/snapshot';
import { MAX_PLAYERS } from '../net/protocol';
import { coverAt } from '../world/works';
import type { Road } from '../world/road';
import type { DrawnCar } from './carModel';
import { Puffs } from './puffs';
import { SkidMarks } from './skids';
import { Sparks } from './sparks';
import { BARRIER_WALLS } from '../world/chunkGeometry';
import { DEFAULT_CAR, type CarId } from '../vehicle/cars';
import { SHAPES } from '../vehicle/shapes';

/** Cars this near throw spray that is worth drawing, metres. */
const SPRAY_RANGE = 120;
/** Puffs a second of one car at speed in a downpour, right in front of the camera. */
const SPRAY_RATE = 55;
const SMOKE_RATE = 40;
/** Sparks a second of one corner of a car pressed against a wall at speed. */
const SPARK_RATE = 170;
/** The faces of the concrete and of the rails, metres from the middle of the road; a corner this near to one touches it. */
const CONCRETE = BARRIER_WALLS[0].halfWidth, RAIL = BARRIER_WALLS[2].offset - BARRIER_WALLS[2].halfWidth, TOUCH = 0.07;

export class RoadEffects {
  readonly marks: SkidMarks;
  readonly puffs: Puffs;
  readonly sparks: Sparks;
  private readonly p = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private dt = 0;
  private wet = 0;
  private originZ = 0;

  constructor(scene: THREE.Scene, private readonly road: Road) {
    this.marks = new SkidMarks(scene, MAX_PLAYERS * 4);
    this.puffs = new Puffs(scene);
    this.sparks = new Sparks(scene);
  }

  /** `wet`: of the open road; in a tunnel it is dry (at each car's own place). */
  begin(dt: number, wet: number, originZ: number): void {
    this.dt = Math.min(dt, 0.1);
    this.wet = wet;
    this.originZ = originZ;
  }

  private wetAt(z: number): number { return this.wet > 0 ? this.wet * (1 - coverAt(this.road.seed, z)) : 0; }

  /** The wheels of player car `slot`: body pose in render coordinates, its velocity, and how much each wheel slides. */
  wheels(slot: number, pos: THREE.Vector3, rot: THREE.Quaternion, vel: THREE.Vector3, wheels: readonly WheelState[], car: CarId = DEFAULT_CAR): void {
    for (let i = 0; i < 4; i++) {
      const w = wheels[i], at = i < 2 ? SHAPES[car].front : SHAPES[car].rear, slide = w.slide, track = slot * 4 + i;
      if (slide <= 0.02) { this.marks.mark(track, 0, 0, 0, 0); continue; }
      const p = this.p.set(i % 2 ? -at.x : at.x, w.y, at.z).applyQuaternion(rot).add(pos), z = p.z + this.originZ, y = this.road.elevation(z), wet = this.wetAt(z);
      this.marks.mark(track, p.x, y + 0.02, z, Math.min(0.5, slide * 0.6) * (1 - 0.75 * wet));
      const smoke = slide * slide * (1 - 0.9 * wet);
      if (smoke > 0.05 && Math.random() < SMOKE_RATE * smoke * this.dt) {
        this.puffs.add(p.x, y + 0.24, p.z, vel.x * 0.25 + (Math.random() - 0.5) * 1.5, 1.25, vel.z * 0.25 + (Math.random() - 0.5) * 1.5, 0.9 + Math.random() * 0.9, 0.24, 1 + Math.random() * 0.9, (0.14 + 0.16 * Math.random()) * smoke, 0.8);
      }
    }
  }

  /** Sparks from the corners of a player's car that rub along a wall: body pose in render coordinates and its velocity. Returns how hard it rubs, 0..1. */
  scrape(pos: THREE.Vector3, rot: THREE.Quaternion, vel: THREE.Vector3, car: CarId = DEFAULT_CAR): number {
    const speed = Math.hypot(vel.x, vel.z), wide = SHAPES[car].width / 2, long = (SHAPES[car].length / 2) * 0.94;
    let rubs = 0;
    if (speed < 6 || this.dt <= 0) return 0;
    for (let i = 0; i < 4; i++) {
      const p = this.p.set(i % 2 ? -wide : wide, -0.08 + 0.12 * Math.random(), i < 2 ? long : -long).applyQuaternion(rot).add(pos), z = p.z + this.originZ;
      const off = this.road.offsetAt(p.x, z), out = Math.abs(off), side = Math.sign(off) || 1, rail = out > RAIL - TOUCH && out < RAIL + 0.6;
      if (!rail && out > CONCRETE + TOUCH) continue;
      rubs = Math.min(1, speed / 28);
      const count = SPARK_RATE * this.dt * Math.min(1, speed / 28) * (1 - 0.5 * this.wetAt(z)), n = Math.floor(count + Math.random()), away = rail ? -side : side, floor = this.road.elevation(z);
      for (let k = 0; k < n; k++) this.sparks.add(p.x + away * 0.03, p.y, p.z, vel.x * 0.55 + away * (0.6 + Math.random() * 3.2), 0.6 + Math.random() * 3.4, vel.z * (0.35 + 0.45 * Math.random()), 0.2 + Math.random() * 0.45, floor);
    }
    return rubs;
  }

  /**
   * Two players' cars slide along each other: `pos` is the middle of ours, (x, y, z) of the other (render coordinates),
   * `vel` our velocity, `slide` how fast they pass each other, m/s. By that, not by how fast they drive: two that lean on
   * each other and go the same way hardly rub. Sparks between the two. Returns how hard it rubs, 0..1.
   */
  rub(pos: THREE.Vector3, x: number, y: number, z: number, vel: THREE.Vector3, slide: number): number {
    if (slide < 0.7 || this.dt <= 0) return 0;
    const rubs = Math.min(1, slide / 8), mx = (pos.x + x) / 2, my = (pos.y + y) / 2 - 0.05, mz = (pos.z + z) / 2, floor = this.road.elevation(mz + this.originZ);
    const n = Math.floor(0.6 * SPARK_RATE * this.dt * rubs * (1 - 0.5 * this.wet) + Math.random());
    for (let k = 0; k < n; k++) this.sparks.add(mx, my, mz, vel.x * 0.55 + (Math.random() - 0.5) * 4, 0.6 + Math.random() * 3, vel.z * (0.35 + 0.45 * Math.random()), 0.2 + Math.random() * 0.4, floor);
    return rubs;
  }

  /** Spray behind a car. `pos`: road level under its middle, `velocity`: signed speed along its +Z, m/s. */
  spray(s: DrawnCar, pos: THREE.Vector3, rot: THREE.Quaternion, velocity: number, far: number): void {
    const speed = Math.abs(velocity);
    if (this.wet < 0.3 || speed < 9 || far > SPRAY_RANGE) return;
    const wet = this.wetAt(pos.z + this.originZ);
    if (wet < 0.3) return;
    const strength = wet * Math.min(1, (speed - 9) / 20) * (1 - far / SPRAY_RANGE) * (s.length > 6 ? 1.6 : 1);
    if (Math.random() >= SPRAY_RATE * strength * this.dt) return;
    const side = Math.random() < 0.5 ? -1 : 1, back = -Math.sign(velocity) * (s.length / 2 - 0.3);
    const p = this.p.set(side * s.width * 0.36, 0.22, back).applyQuaternion(rot).add(pos);
    const v = this.v.set(side * 0.7 + (Math.random() - 0.5), 1.3 + Math.random(), velocity * 0.62).applyQuaternion(rot);
    this.puffs.add(p.x, p.y, p.z, v.x, v.y, v.z, 0.55 + Math.random() * 0.45, 0.22, 1.7, 0.07 + 0.08 * strength, 0.9);
  }

  newRun(worldZ: number): void {
    this.marks.clear(worldZ);
    this.puffs.clear();
    this.sparks.clear();
  }
}
