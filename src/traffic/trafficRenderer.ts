// Draws all traffic with one InstancedMesh per (look, level of detail): about a dozen draw calls
// for 100+ cars. Per-instance colour tints the paint. The shadows under all cars are one more draw call (groundShadows.ts).
import * as THREE from 'three';
import { LOOKS, lookOf, trafficCar } from '../render/carModel';
import { GroundShadows, type Stand } from '../render/groundShadows';
import { moving, showInstances } from '../render/uploads';
import { dented } from '../render/worldShading';
import { MAX_PLAYERS } from '../net/protocol';
import type { Road } from '../world/road';

export const PALETTE = [0xd9d9d9, 0x23262b, 0x8f969e, 0x2f4f86, 0x9b2420, 0xe8e3d3, 0x2c5e3a, 0xb8862d, 0x5c6f82, 0x6b2a4a];

/** So many of one look are drawn in full at once. */
const CLOSE_CARS = 8;

export class TrafficRenderer {
  private readonly meshes: THREE.InstancedMesh[][] = [];
  private readonly counts: number[][] = [];
  /** Under the traffic and everyone else's car. */
  readonly shadows: GroundShadows;
  private readonly stands: Stand[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly color = new THREE.Color();
  private readonly palette = PALETTE.map((c) => new THREE.Color(c));
  /** Cars nearer than this are drawn in full, metres. */
  private detail = 80;
  /** And nearer than this with every edge the player's car has. */
  private close = 0;

  constructor(scene: THREE.Scene, material: THREE.Material, readonly capacity: number, shadows: boolean) {
    for (const look of LOOKS) {
      const car = trafficCar(look);
      const lods = [car.near, car.far, ...(car.close ? [car.close] : [])].map((geometry, lod) => {
        const im = new THREE.InstancedMesh(geometry, material, lod === 2 ? CLOSE_CARS : capacity);
        im.count = 0;
        im.visible = false;
        im.frustumCulled = false;
        if (lod !== 1) im.renderOrder = -1; // before the road: what near ones hide of it is then not worked out
        im.setColorAt(0, this.color.set(0xffffff));
        scene.add(moving(im));
        return im;
      });
      this.meshes.push(lods);
      this.counts.push([0, 0, 0]);
      this.stands.push(car.stand);
    }
    this.shadows = new GroundShadows(scene, capacity + 2 * MAX_PLAYERS);
    this.setShadows(shadows);
  }

  /** The meshes of each look: in some detail, far off, and close by. */
  get looks(): readonly (readonly THREE.InstancedMesh[])[] { return this.meshes; }

  /** The car meshes, near and far versions. */
  get bodies(): readonly THREE.Object3D[] {
    return this.meshes.flat();
  }

  /** Shadow maps on: traffic casts real shadows too. */
  setShadows(shadows: boolean): void {
    for (const lods of this.meshes) for (const [lod, im] of lods.entries()) { im.receiveShadow = shadows; if (lod !== 1) im.castShadow = shadows; } // (the far ones are outside the shadow map; they catch what falls on its rim)
  }

  setDetail(metres: number, close = 0): void {
    this.detail = metres;
    this.close = close;
  }

  begin(road: Road, originZ: number): void {
    for (const c of this.counts) c[0] = c[1] = c[2] = 0;
    this.shadows.begin(road, originZ);
  }

  /** Add one car (`id` decides its look). Position is the road-level origin of the model; yaw-only rotation for scheduled cars. `hit`: somebody ran into it, its rear is pushed in. `onRoad`: it stands on the road for certain. */
  add(model: number, id: number, colorIndex: number, pos: THREE.Vector3, rot: THREE.Quaternion, distance: number, hit = false, onRoad = false): void {
    const look = lookOf(model, id), lod = distance < this.close && this.meshes[look].length > 2 && this.counts[look][2] < CLOSE_CARS ? 2 : distance < this.detail ? 0 : 1;
    const i = this.counts[look][lod];
    if (i >= this.capacity) return;
    this.counts[look][lod] = i + 1;
    const im = this.meshes[look][lod];
    im.setMatrixAt(i, this.m.compose(pos, rot, this.s));
    const c = this.palette[colorIndex % this.palette.length];
    im.setColorAt(i, hit ? this.color.setRGB(dented(c.r, 0, 0.8), c.g, c.b) : c);
    this.shadows.add(this.stands[look], pos, rot, onRoad);
  }

  end(): void {
    for (let mi = 0; mi < this.meshes.length; mi++) {
      for (let lod = 0; lod < this.meshes[mi].length; lod++) {
        showInstances(this.meshes[mi][lod], this.counts[mi][lod]);
      }
    }
    this.shadows.end();
  }

  drawn(): number {
    return this.counts.reduce((s, c) => s + c[0] + c[1], 0);
  }
}
