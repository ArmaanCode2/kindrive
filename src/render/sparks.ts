// Sparks (P7C): where steel or concrete rubs a car, and when two cars hit. Each is a thin bright line along its way, white
// at first, then orange, then gone; one instanced mesh for all of them, a ring of them over a preallocated array.
import * as THREE from 'three';

/** x y z, vx vy vz, age, life, height of the road. */
const STRIDE = 9;
export const SPARKS = 220;
const GRAVITY = 9.8;

export class Sparks {
  private readonly s = new Float32Array(SPARKS * STRIDE);
  private readonly mesh: THREE.InstancedMesh;
  private next = 0;
  private alive = 0;
  private limit = SPARKS;
  private readonly p = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly size = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly c = new THREE.Color();
  private readonly ahead = new THREE.Vector3(0, 0, 1);

  constructor(parent: THREE.Object3D) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }), SPARKS);
    this.mesh.setColorAt(0, this.c.set(0xffffff));
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    parent.add(this.mesh);
    for (let i = 0; i < SPARKS; i++) this.s[i * STRIDE + 6] = 1; // over
  }

  get active(): number {
    return this.alive;
  }

  /** How many at once (quality level). */
  setLimit(n: number): void {
    this.limit = Math.min(SPARKS, Math.max(0, n));
    if (this.next >= this.limit) this.next = 0;
  }

  /** One spark. `floor`: height of the road there. */
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, floor: number): void {
    if (this.limit === 0) return;
    const o = this.next * STRIDE, s = this.s;
    this.next = (this.next + 1) % this.limit;
    s[o] = x; s[o + 1] = y; s[o + 2] = z; s[o + 3] = vx; s[o + 4] = vy; s[o + 5] = vz; s[o + 6] = 0; s[o + 7] = life; s[o + 8] = floor;
  }

  /** Some at once, thrown about `v`. */
  burst(at: THREE.Vector3, v: THREE.Vector3, count: number, wild: number, floor: number): void {
    for (let i = 0; i < count; i++) this.add(at.x, at.y, at.z, v.x + (Math.random() - 0.5) * wild, v.y + Math.random() * wild * 0.6, v.z + (Math.random() - 0.5) * wild, 0.25 + Math.random() * 0.5, floor);
  }

  shiftZ(dz: number): void {
    for (let i = 0; i < SPARKS; i++) this.s[i * STRIDE + 2] += dz;
  }

  clear(): void {
    for (let i = 0; i < SPARKS; i++) { this.s[i * STRIDE + 6] = 1; this.s[i * STRIDE + 7] = 0; }
    this.update(0);
  }

  update(dt: number): void {
    const s = this.s;
    let n = 0;
    for (let i = 0; i < SPARKS; i++) {
      const o = i * STRIDE;
      if (s[o + 6] >= s[o + 7]) continue;
      s[o + 6] += dt;
      if (s[o + 6] >= s[o + 7]) continue;
      s[o + 4] -= GRAVITY * dt;
      s[o] += s[o + 3] * dt; s[o + 1] += s[o + 4] * dt; s[o + 2] += s[o + 5] * dt;
      if (s[o + 1] < s[o + 8] + 0.01 && s[o + 4] < 0) { s[o + 1] = s[o + 8] + 0.01; s[o + 4] *= -0.45; s[o + 3] *= 0.7; s[o + 5] *= 0.7; }
      const left = 1 - s[o + 6] / s[o + 7], speed = Math.hypot(s[o + 3], s[o + 4], s[o + 5]);
      this.v.set(s[o + 3], s[o + 4], s[o + 5]).divideScalar(Math.max(0.01, speed));
      this.q.setFromUnitVectors(this.ahead, this.v);
      this.size.set(0.011, 0.011, Math.min(0.5, 0.03 + speed * 0.014));
      this.mesh.setMatrixAt(n, this.m.compose(this.p.set(s[o], s[o + 1], s[o + 2]), this.q, this.size));
      this.mesh.setColorAt(n++, this.c.setRGB(6 * left, 6 * left * left * 0.75, 6 * left * left * left * 0.4));
    }
    this.alive = n;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
  }
}
