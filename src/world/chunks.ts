// Streams road chunks around the camera for rendering: two chunks behind and enough ahead to cover the
// draw distance (the other way round while the camera looks back), recycling the ones that fall out of
// range (geometry and props). Collision is streamed
// separately by the simulation (ColliderStreamer), so rendering and physics stay independent.
import * as THREE from 'three';
import { hashInts, unit } from '../core/prng';
import type { PhysicsWorld } from '../physics/physics';
import { DECOR_LAYER } from '../render/scene';
import { CHUNK, createChunkBuffers, terrainHeight, writeChunk, type ChunkBuffers } from './chunkGeometry';
import { ROAD, type Road } from './road';

const TREES_PER_CHUNK = 28;
const LAMPS_PER_CHUNK = 2;
const MAX_CHUNKS = 10;
/** Chunks built per update while the view turns round (a whole new range in one frame would drop frames). */
const TURN_CHUNKS_PER_UPDATE = 2;

interface Chunk {
  z0: number;
  active: boolean;
  buffers: ChunkBuffers;
  roadMesh: THREE.Mesh;
  decorMesh: THREE.Mesh;
  slot: number;
}

export class ChunkManager {
  private readonly chunks: Chunk[] = [];
  private readonly trees: THREE.InstancedMesh;
  private readonly lamps: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly pt = { x: 0, y: 0, z: 0 };
  private ahead = 300;
  private back = false;
  /** The view turned round and its new range is still being filled in. */
  private turning = false;
  private lastZ = Number.NaN;

  constructor(
    private readonly road: Road,
    private readonly physics: PhysicsWorld,
    scene: THREE.Scene,
    roadMaterial: THREE.Material,
    decorMaterial: THREE.Material,
    propMaterial: THREE.Material,
    shadows: boolean,
  ) {
    this.trees = new THREE.InstancedMesh(makeTreeGeometry(), propMaterial, MAX_CHUNKS * TREES_PER_CHUNK);
    this.lamps = new THREE.InstancedMesh(makeLampGeometry(), propMaterial, MAX_CHUNKS * LAMPS_PER_CHUNK);
    for (const im of [this.trees, this.lamps]) {
      im.layers.set(DECOR_LAYER); // skipped by the rear-view mirror camera
      im.frustumCulled = false; // instances span the whole streamed range
      im.count = im.instanceMatrix.count;
      this.hideAll(im);
      scene.add(im);
    }
    for (let i = 0; i < MAX_CHUNKS; i++) {
      const buffers = createChunkBuffers();
      const roadGeo = new THREE.BufferGeometry();
      roadGeo.setAttribute('position', new THREE.BufferAttribute(buffers.road.positions, 3));
      roadGeo.setAttribute('normal', new THREE.BufferAttribute(buffers.road.normals, 3));
      roadGeo.setAttribute('uv', new THREE.BufferAttribute(buffers.road.uvs, 2));
      roadGeo.setAttribute('roadX', new THREE.BufferAttribute(buffers.road.roadX, 1));
      roadGeo.setIndex(new THREE.BufferAttribute(buffers.road.indices, 1));
      const decorGeo = new THREE.BufferGeometry();
      decorGeo.setAttribute('position', new THREE.BufferAttribute(buffers.decor.positions, 3));
      decorGeo.setAttribute('normal', new THREE.BufferAttribute(buffers.decor.normals, 3));
      decorGeo.setAttribute('color', new THREE.BufferAttribute(buffers.decor.colors, 3));
      decorGeo.setAttribute('roadX', new THREE.BufferAttribute(buffers.decor.roadX, 1));
      decorGeo.setIndex(new THREE.BufferAttribute(buffers.decor.indices, 1));
      const roadMesh = new THREE.Mesh(roadGeo, roadMaterial);
      const decorMesh = new THREE.Mesh(decorGeo, decorMaterial);
      roadMesh.receiveShadow = shadows;
      decorMesh.receiveShadow = shadows;
      roadMesh.visible = decorMesh.visible = false;
      scene.add(roadMesh, decorMesh);
      this.chunks.push({ z0: 0, active: false, buffers, roadMesh, decorMesh, slot: i });
    }
  }

  /** Trees and lamp posts. */
  get props(): readonly THREE.Object3D[] {
    return [this.trees, this.lamps];
  }

  setShadows(receive: boolean): void {
    for (const c of this.chunks) c.roadMesh.receiveShadow = c.decorMesh.receiveShadow = receive;
  }

  setAhead(metres: number): void {
    this.ahead = Math.min(metres, (MAX_CHUNKS - 3) * CHUNK.length);
  }

  /**
   * Ensure chunks cover [playerZ - 2 chunks, playerZ + ahead] in world z (two behind so the rear-view
   * mirror does not show the road ending); with `back` (the camera looks toward -z), [playerZ - ahead,
   * playerZ + 2 chunks]. A change of direction fills its new range over a few calls, nearest first; anything
   * else (driving on, a jump, a new view distance) is built at once. Returns the number rebuilt.
   */
  update(playerWorldZ: number, back = false): number {
    if (Math.abs(playerWorldZ - this.lastZ) > CHUNK.length || Number.isNaN(this.lastZ)) this.turning = false;
    else if (back !== this.back) this.turning = true;
    this.back = back;
    this.lastZ = playerWorldZ;
    const here = Math.floor(playerWorldZ / CHUNK.length);
    const first = back ? Math.floor((playerWorldZ - this.ahead) / CHUNK.length) : here - 2;
    const last = back ? here + 2 : Math.floor((playerWorldZ + this.ahead) / CHUNK.length);
    const budget = this.turning ? TURN_CHUNKS_PER_UPDATE : Infinity;
    for (const c of this.chunks) {
      const idx = Math.round(c.z0 / CHUNK.length);
      if (c.active && (idx < first || idx > last)) {
        c.active = false;
        c.roadMesh.visible = c.decorMesh.visible = false;
        // Its trees and lamps live in the shared instanced meshes: hide them too, or they float past
        // the road's end when the view distance shrinks (a rebuilt chunk writes its slots again).
        this.hideProps(c);
      }
    }
    let rebuilt = 0;
    const count = last - first + 1;
    for (let i = 0; i < count; i++) {
      const z0 = (back ? last - i : first + i) * CHUNK.length;
      if (this.chunks.some((c) => c.active && c.z0 === z0)) continue;
      if (rebuilt >= budget) return rebuilt;
      const free = this.chunks.find((c) => !c.active);
      if (!free) break;
      this.build(free, z0);
      rebuilt++;
    }
    this.turning = false;
    return rebuilt;
  }

  /** Re-place everything after the physics origin moved. */
  rebase(): void {
    for (const c of this.chunks) {
      if (!c.active) continue;
      c.roadMesh.position.z = c.decorMesh.position.z = this.physics.localZ(c.z0);
      this.writeProps(c);
    }
  }

  private build(c: Chunk, z0: number): void {
    c.z0 = z0;
    c.active = true;
    writeChunk(this.road, z0, c.buffers);
    for (const mesh of [c.roadMesh, c.decorMesh]) {
      const geo = mesh.geometry;
      for (const name of Object.keys(geo.attributes)) geo.attributes[name].needsUpdate = true;
      geo.computeBoundingSphere();
      mesh.position.z = this.physics.localZ(z0);
      mesh.visible = true;
    }
    this.writeProps(c);
  }

  private writeProps(c: Chunk): void {
    const seed = this.road.seed;
    const chunkIdx = Math.round(c.z0 / CHUNK.length);
    for (let i = 0; i < TREES_PER_CHUNK; i++) {
      const h = (k: number) => unit(hashInts(seed, 501, chunkIdx, i, k));
      const side = h(0) < 0.5 ? -1 : 1;
      const offset = side * (ROAD.outerEdge + 8 + h(1) * 110);
      const zw = c.z0 + h(2) * CHUNK.length;
      this.road.pointAt(zw, offset, this.pt);
      const scale = 0.7 + h(3) * 0.8;
      // Plant on the terrain (which dips and rises away from the road), sunk slightly into it.
      this.p.set(this.pt.x, terrainHeight(this.road, zw, offset) - 0.3, this.physics.localZ(this.pt.z));
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, h(4) * Math.PI);
      this.s.setScalar(scale);
      this.trees.setMatrixAt(c.slot * TREES_PER_CHUNK + i, this.m.compose(this.p, this.q, this.s));
    }
    for (let i = 0; i < LAMPS_PER_CHUNK; i++) {
      const zw = c.z0 + (i + 0.5) * (CHUNK.length / LAMPS_PER_CHUNK);
      this.road.pointAt(zw, 0, this.pt);
      this.p.set(this.pt.x, this.pt.y, this.physics.localZ(this.pt.z));
      this.q.identity();
      this.s.setScalar(1);
      this.lamps.setMatrixAt(c.slot * LAMPS_PER_CHUNK + i, this.m.compose(this.p, this.q, this.s));
    }
    this.trees.instanceMatrix.needsUpdate = true;
    this.lamps.instanceMatrix.needsUpdate = true;
  }

  /** Zero-scale matrices in a chunk's tree and lamp slots. */
  private hideProps(c: Chunk): void {
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < TREES_PER_CHUNK; i++) this.trees.setMatrixAt(c.slot * TREES_PER_CHUNK + i, this.m);
    for (let i = 0; i < LAMPS_PER_CHUNK; i++) this.lamps.setMatrixAt(c.slot * LAMPS_PER_CHUNK + i, this.m);
    this.trees.instanceMatrix.needsUpdate = true;
    this.lamps.instanceMatrix.needsUpdate = true;
  }

  private hideAll(im: THREE.InstancedMesh): void {
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < im.count; i++) im.setMatrixAt(i, this.m);
    im.instanceMatrix.needsUpdate = true;
  }
}

function colorGeometry(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(arr, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  geo.deleteAttribute('uv');
  return geo;
}

function mergeSimple(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Minimal merge for non-indexed parts that share position/normal/color attributes.
  const geos = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const names = ['position', 'normal', 'color'];
  const out = new THREE.BufferGeometry();
  for (const name of names) {
    const total = geos.reduce((s, g) => s + g.getAttribute(name).array.length, 0);
    const arr = new Float32Array(total);
    let off = 0;
    for (const g of geos) {
      arr.set(g.getAttribute(name).array as Float32Array, off);
      off += g.getAttribute(name).array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  return out;
}

/** A low-poly tree: trunk plus two stacked cones (about 60 triangles). */
function makeTreeGeometry(): THREE.BufferGeometry {
  const trunk = colorGeometry(new THREE.CylinderGeometry(0.18, 0.25, 2.4, 5).translate(0, 1.2, 0), new THREE.Color(0x5b4632));
  const low = colorGeometry(new THREE.ConeGeometry(2.0, 3.6, 7).translate(0, 3.6, 0), new THREE.Color(0x2f5a2c));
  const high = colorGeometry(new THREE.ConeGeometry(1.4, 2.8, 7).translate(0, 5.4, 0), new THREE.Color(0x3a6a33));
  return mergeSimple([trunk, low, high]);
}

/** A median lamp post with two arms. */
function makeLampGeometry(): THREE.BufferGeometry {
  const metal = new THREE.Color(0x8a8f96);
  const pole = colorGeometry(new THREE.CylinderGeometry(0.08, 0.12, 10, 6).translate(0, 5, 0), metal);
  const armL = colorGeometry(new THREE.BoxGeometry(2.2, 0.1, 0.12).translate(1.1, 9.9, 0), metal);
  const armR = colorGeometry(new THREE.BoxGeometry(2.2, 0.1, 0.12).translate(-1.1, 9.9, 0), metal);
  const lampL = colorGeometry(new THREE.BoxGeometry(0.6, 0.12, 0.3).translate(2.1, 9.82, 0), new THREE.Color(0xf4f0d8));
  const lampR = colorGeometry(new THREE.BoxGeometry(0.6, 0.12, 0.3).translate(-2.1, 9.82, 0), new THREE.Color(0xf4f0d8));
  return mergeSimple([pole, armL, armR, lampL, lampR]);
}
