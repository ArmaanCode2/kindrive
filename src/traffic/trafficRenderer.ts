// Draws all traffic with one InstancedMesh per (model, level of detail): about a dozen draw calls
// for 100+ cars. Per-instance colour tints the white body. On the Low tier, soft "blob" shadow quads
// replace shadow maps (one more draw call for every car).
import * as THREE from 'three';
import { buildCarBody, buildWheel, merge, SHAPES, wheelPositions } from '../render/carModel';
import { MODELS } from './conveyor';

export const PALETTE = [0xd9d9d9, 0x23262b, 0x8f969e, 0x2f4f86, 0x9b2420, 0xe8e3d3, 0x2c5e3a, 0xb8862d, 0x5c6f82, 0x6b2a4a];
const LOD_DISTANCE = 80;

export class TrafficRenderer {
  private readonly meshes: THREE.InstancedMesh[][] = [];
  private readonly counts: number[][] = [];
  private readonly blobs: THREE.InstancedMesh;
  private blobCount = 0;
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly color = new THREE.Color();
  private readonly palette = PALETTE.map((c) => new THREE.Color(c));

  constructor(scene: THREE.Scene, material: THREE.Material, readonly capacity: number, shadows: boolean) {
    for (let mi = 0; mi < MODELS.length; mi++) {
      const shape = SHAPES[MODELS[mi].name];
      const lods: THREE.InstancedMesh[] = [];
      for (const lod of [0, 1] as const) {
        const parts = [buildCarBody(shape, lod)];
        if (lod === 0) {
          const wheel = buildWheel(shape.wheelRadius, 0.26, 10);
          for (let i = 0; i < 4; i++) {
            const [x, y, z] = wheelPositions(shape)[i];
            parts.push(wheel.clone().translate(x, y, z));
          }
        }
        const im = new THREE.InstancedMesh(merge(parts), material, capacity);
        im.count = 0;
        im.frustumCulled = false;
        im.castShadow = shadows;
        im.receiveShadow = false;
        im.setColorAt(0, this.color.set(0xffffff));
        scene.add(im);
        lods.push(im);
      }
      this.meshes.push(lods);
      this.counts.push([0, 0]);
    }
    const blobMat = new THREE.MeshBasicMaterial({
      map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: true,
    });
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.blobs = new THREE.InstancedMesh(quad, blobMat, capacity + 4);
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

  /** Shadow maps on: traffic casts real shadows and blobs hide. Off: blobs only. */
  setShadows(shadows: boolean): void {
    for (const lods of this.meshes) for (const im of lods) im.castShadow = shadows;
    this.blobs.visible = !shadows;
  }

  begin(): void {
    for (const c of this.counts) c[0] = c[1] = 0;
    this.blobCount = 0;
  }

  /** Add one car. Position is the road-level origin of the model; yaw-only rotation for scheduled cars. */
  add(model: number, colorIndex: number, pos: THREE.Vector3, rot: THREE.Quaternion, distance: number): void {
    const lod = distance < LOD_DISTANCE ? 0 : 1;
    const i = this.counts[model][lod];
    if (i >= this.capacity) return;
    this.counts[model][lod] = i + 1;
    const im = this.meshes[model][lod];
    im.setMatrixAt(i, this.m.compose(pos, rot, this.s));
    im.setColorAt(i, this.palette[colorIndex % this.palette.length]);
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
      for (const lod of [0, 1]) {
        const im = this.meshes[mi][lod];
        im.count = this.counts[mi][lod];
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
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
