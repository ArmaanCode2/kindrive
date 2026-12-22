// What tyres do to the road and the air (P7): marks and smoke when they slide, spray when it is wet. Decides where and
// how much; skids.ts and puffs.ts draw it. Own car and friends alike; traffic only sprays. Allocates nothing per frame.
import * as THREE from 'three';
import type { WheelState } from '../game/snapshot';
import { MAX_PLAYERS } from '../net/protocol';
import type { Road } from '../world/road';
import type { CarShape } from './carModel';
import { Puffs } from './puffs';
import { SkidMarks } from './skids';

/** Cars this near throw spray that is worth drawing, metres. */
const SPRAY_RANGE = 120;
/** Puffs a second of one car at speed in a downpour, right in front of the camera. */
const SPRAY_RATE = 55;
const SMOKE_RATE = 26;

export class RoadEffects {
  readonly marks: SkidMarks;
  readonly puffs: Puffs;
  private readonly p = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private dt = 0;
  private wet = 0;
  private originZ = 0;

  constructor(scene: THREE.Scene, private readonly road: Road) {
    this.marks = new SkidMarks(scene, MAX_PLAYERS * 4);
    this.puffs = new Puffs(scene);
  }

  begin(dt: number, wet: number, originZ: number): void {
    this.dt = Math.min(dt, 0.1);
    this.wet = wet;
    this.originZ = originZ;
  }

  /** The wheels of player car `slot`: body pose in render coordinates, its velocity, and how much each wheel slides. */
  wheels(slot: number, pos: THREE.Vector3, rot: THREE.Quaternion, vel: THREE.Vector3, wheels: readonly WheelState[]): void {
    for (let i = 0; i < 4; i++) {
      const w = wheels[i], slide = w.slide, track = slot * 4 + i;
      if (slide <= 0.02) { this.marks.mark(track, 0, 0, 0, 0); continue; }
      const p = this.p.set(w.x, w.y, w.z).applyQuaternion(rot).add(pos), z = p.z + this.originZ, y = this.road.elevation(z);
      this.marks.mark(track, p.x, y + 0.02, z, Math.min(0.62, slide * 0.75) * (1 - 0.75 * this.wet));
      const smoke = slide * slide * (1 - 0.9 * this.wet);
      if (smoke > 0.05 && Math.random() < SMOKE_RATE * smoke * this.dt) {
        this.puffs.add(p.x, y + 0.15, p.z, vel.x * 0.25 + (Math.random() - 0.5) * 1.5, 0.9, vel.z * 0.25 + (Math.random() - 0.5) * 1.5, 1.1 + Math.random() * 0.7, 0.3, 1.5, 0.34 * smoke, 0.95);
      }
    }
  }

  /** Spray behind a car. `pos`: road level under its middle, `velocity`: signed speed along its +Z, m/s. */
  spray(s: CarShape, pos: THREE.Vector3, rot: THREE.Quaternion, velocity: number, far: number): void {
    const speed = Math.abs(velocity);
    if (this.wet < 0.3 || speed < 9 || far > SPRAY_RANGE) return;
    const strength = this.wet * Math.min(1, (speed - 9) / 20) * (1 - far / SPRAY_RANGE) * (s.length > 6 ? 1.6 : 1);
    if (Math.random() >= SPRAY_RATE * strength * this.dt) return;
    const side = Math.random() < 0.5 ? -1 : 1, back = -Math.sign(velocity) * (s.length / 2 - 0.3);
    const p = this.p.set(side * s.width * 0.36, 0.22, back).applyQuaternion(rot).add(pos);
    const v = this.v.set(side * 0.7 + (Math.random() - 0.5), 1.3 + Math.random(), velocity * 0.62).applyQuaternion(rot);
    this.puffs.add(p.x, p.y, p.z, v.x, v.y, v.z, 0.55 + Math.random() * 0.45, 0.22, 1.7, 0.07 + 0.08 * strength, 0.9);
  }

  newRun(worldZ: number): void {
    this.marks.clear(worldZ);
    this.puffs.clear();
  }
}
