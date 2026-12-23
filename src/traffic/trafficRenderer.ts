// Draws all traffic with one InstancedMesh per (look, level of detail): about a dozen draw calls
// for 100+ cars. Per-instance colour tints the paint. A soft "blob" lies under every car (one more draw call for all):
// on Low instead of shadow maps, on Mid and High the dark that keeps a car on the ground without sun.
import * as THREE from 'three';
import { LOOKS, lookOf, trafficCar } from '../render/carModel';
import { dented } from '../render/worldShading';
import { MAX_PLAYERS } from '../net/protocol';
import { MODELS } from './conveyor';

export const PALETTE = [0xd9d9d9, 0x23262b, 0x8f969e, 0x2f4f86, 0x9b2420, 0xe8e3d3, 0x2c5e3a, 0xb8862d, 0x5c6f82, 0x6b2a4a];

/** So many of one look are drawn in full at once. */
const CLOSE_CARS = 8;

export class TrafficRenderer {
  private readonly meshes: THREE.InstancedMesh[][] = [];
  private readonly counts: number[][] = [];
  private readonly blobs: THREE.InstancedMesh;
  private blobCount = 0;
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
        im.receiveShadow = false;
        im.setColorAt(0, this.color.set(0xffffff));
        scene.add(im);
        return im;
      });
      this.meshes.push(lods);
      this.counts.push([0, 0, 0]);
    }
    const blobMat = new THREE.MeshBasicMaterial({
      map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: true,
    });
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.blobs = new THREE.InstancedMesh(quad, blobMat, capacity + 2 * MAX_PLAYERS);
    this.blobs.count = 0;
    this.blobs.frustumCulled = false;
    this.blobs.renderOrder = 1;
    scene.add(this.blobs);
    this.setShadows(shadows);
  }

  /** The car meshes, near and far versions. */
  get bodies(): readonly THREE.Object3D[] {
    return this.meshes.flat();
  }

  /** How dark the soft shadow under every car is, 0..1. */
  setGrounding(k: number): void {
    (this.blobs.material as THREE.MeshBasicMaterial).opacity = k;
  }

  /** Shadow maps on: traffic casts real shadows too. */
  setShadows(shadows: boolean): void {
    for (const lods of this.meshes) { lods[0].castShadow = shadows; if (lods[2]) lods[2].castShadow = shadows; } // the far ones are outside the shadow map
  }

  setDetail(metres: number, close = 0): void {
    this.detail = metres;
    this.close = close;
  }

  begin(): void {
    for (const c of this.counts) c[0] = c[1] = c[2] = 0;
    this.blobCount = 0;
  }

  /** Add one car (`id` decides its look). Position is the road-level origin of the model; yaw-only rotation for scheduled cars. `hit`: somebody ran into it, its rear is pushed in. */
  add(model: number, id: number, colorIndex: number, pos: THREE.Vector3, rot: THREE.Quaternion, distance: number, hit = false): void {
    const look = lookOf(model, id), lod = distance < this.close && this.meshes[look].length > 2 && this.counts[look][2] < CLOSE_CARS ? 2 : distance < this.detail ? 0 : 1;
    const i = this.counts[look][lod];
    if (i >= this.capacity) return;
    this.counts[look][lod] = i + 1;
    const im = this.meshes[look][lod];
    im.setMatrixAt(i, this.m.compose(pos, rot, this.s));
    const c = this.palette[colorIndex % this.palette.length];
    im.setColorAt(i, hit ? this.color.setRGB(dented(c.r, 0, 0.8), c.g, c.b) : c);
    const spec = MODELS[model];
    this.addBlob(pos, rot, spec.length, spec.width);
  }

  addBlob(pos: THREE.Vector3, rot: THREE.Quaternion, length: number, width: number): void {
    if (!this.blobs.visible || this.blobCount >= this.blobs.instanceMatrix.count) return;
    const scale = this.s.set(width * 1.35, 1, length * 1.2);
    this.m.compose(pos, rot, scale);
    this.m.elements[13] += 0.03;
    this.blobs.setMatrixAt(this.blobCount++, this.m);
    this.s.set(1, 1, 1);
  }

  end(): void {
    for (let mi = 0; mi < this.meshes.length; mi++) {
      for (let lod = 0; lod < this.meshes[mi].length; lod++) {
        const im = this.meshes[mi][lod];
        im.count = this.counts[mi][lod];
        im.visible = im.count > 0;
        if (im.count > 0) {
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
        }
      }
    }
    this.blobs.count = this.blobCount;
    if (this.blobCount > 0) this.blobs.instanceMatrix.needsUpdate = true;
  }

  drawn(): number {
    return this.counts.reduce((s, c) => s + c[0] + c[1], 0);
  }
}

function blobTexture(): THREE.CanvasTexture {
  // In the shape of a car, darkest right under it, soft all round. (The sheet is wider than the car, see addBlob.)
  const n = 64, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!, picture = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = Math.abs((x + 0.5) / n * 2 - 1) - 0.52, v = Math.abs((y + 0.5) / n * 2 - 1) - 0.62;
    const out = Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(0, Math.max(u, v)), k = Math.min(1, Math.max(0, (0.38 - out) / 0.44));
    picture.data[(y * n + x) * 4 + 3] = 255 * 0.78 * k * k * (3 - 2 * k);
  }
  g.putImageData(picture, 0, 0);
  return new THREE.CanvasTexture(c);
}
