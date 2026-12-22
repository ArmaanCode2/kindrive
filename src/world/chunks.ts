// Streams road chunks around the camera for rendering: two chunks behind and enough ahead to cover the
// draw distance (the other way round while the camera looks back), recycling the ones that fall out of
// range (geometry and props). Collision is streamed
// separately by the simulation (ColliderStreamer), so rendering and physics stay independent.
import * as THREE from 'three';
import { hashInts, unit } from '../core/prng';
import type { PhysicsWorld } from '../physics/physics';
import { DECOR_LAYER } from '../render/scene';
import { CHUNK, createChunkBuffers, terrainHeight, woodland, writeChunk, type ChunkBuffers } from './chunkGeometry';
import { underBridge } from './landmarks';
import { bush, leafyTree, pine, tuft } from './plants';
import { ROAD, type Road } from './road';

/** Places tried for a tree or bush in every chunk: the most a quality level can ask for. */
const MAX_WOODS = 150;
/** Tufts of tall grass behind the rails for each of those places. They make the speed visible. */
const TUFTS_PER_PLACE = 1.6;
/** Slots of a chunk: woods first, then tufts. */
export const MAX_PLANTS = MAX_WOODS * (1 + TUFTS_PER_PLACE);
/** Things that stand in every chunk, at fixed distances along the road. */
const LAMPS_PER_CHUNK = 2, MARKERS_PER_CHUNK = 4, RAIL_POSTS_PER_CHUNK = 50;
const MAX_CHUNKS = 10;
/** Chunks built per update while the view turns round (a whole new range in one frame would drop frames). */
const TURN_CHUNKS_PER_UPDATE = 2;

const NONE = 255, TUFT = 3;
const NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0);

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
  /** Pines, leafy trees, bushes, tufts of grass. Every place has a slot (matrix, colour, kind); the meshes get only what stands, packed. */
  private readonly plants: THREE.InstancedMesh[];
  private readonly plantAt = new Float32Array(MAX_CHUNKS * MAX_PLANTS * 16);
  private readonly plantColor = new Float32Array(MAX_CHUNKS * MAX_PLANTS * 3);
  /** Index in `plants`; NONE: nothing stands there. */
  private readonly plantKind = new Uint8Array(MAX_CHUNKS * MAX_PLANTS).fill(NONE);
  private plantsChanged = false;
  private readonly lamps: THREE.InstancedMesh;
  /** Posts with reflectors every 50 m, and the posts that carry the guardrails. */
  private readonly markers: THREE.InstancedMesh;
  private readonly railPosts: THREE.InstancedMesh;
  private readonly all: { mesh: THREE.InstancedMesh; per: number }[];
  private readonly tint = new THREE.Color();
  /** Plants tried per chunk at this quality level. */
  private planting = MAX_WOODS;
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
    plantMaterial: THREE.Material,
    shadows: boolean,
  ) {
    const make = (geometry: THREE.BufferGeometry, material: THREE.Material, per: number) => new THREE.InstancedMesh(geometry, material, MAX_CHUNKS * per);
    this.plants = [pine(), leafyTree(), bush(), tuft()].map((g) => make(g, plantMaterial, MAX_PLANTS));
    for (const im of this.plants) im.setColorAt(0, this.tint.set(0xffffff));
    this.lamps = make(makeLampGeometry(), propMaterial, LAMPS_PER_CHUNK);
    this.markers = make(makeMarkerGeometry(), propMaterial, MARKERS_PER_CHUNK);
    this.railPosts = make(colorGeometry(new THREE.BoxGeometry(0.07, 0.78, 0.13).translate(0, 0.36, 0).toNonIndexed(), new THREE.Color(0x8d9298)), propMaterial, RAIL_POSTS_PER_CHUNK);
    this.all = [
      { mesh: this.lamps, per: LAMPS_PER_CHUNK },
      { mesh: this.markers, per: MARKERS_PER_CHUNK }, { mesh: this.railPosts, per: RAIL_POSTS_PER_CHUNK },
    ];
    for (const im of this.props) {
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

  /** Plants, lamp posts, markers and rail posts. */
  get props(): readonly THREE.InstancedMesh[] {
    return [...this.plants, ...this.all.map((a) => a.mesh)];
  }

  /** Plants per chunk of the quality level; the ones that stand already are planted again. */
  setPlants(perChunk: number): void {
    const n = Math.min(MAX_WOODS, Math.max(0, perChunk));
    if (n === this.planting) return;
    this.planting = n;
    for (const c of this.chunks) if (c.active) this.writePlants(c);
    this.packPlants();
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
      if (rebuilt >= budget) break;
      const free = this.chunks.find((c) => !c.active);
      if (!free) break;
      this.build(free, z0);
      rebuilt++;
    }
    if (rebuilt < budget) this.turning = false;
    this.packPlants();
    return rebuilt;
  }

  /** Re-place everything after the physics origin moved. */
  rebase(): void {
    let shift = 0;
    for (const c of this.chunks) {
      if (!c.active) continue;
      const z = this.physics.localZ(c.z0);
      shift = z - c.roadMesh.position.z;
      c.roadMesh.position.z = c.decorMesh.position.z = z;
    }
    if (shift === 0) return;
    // Everything that stands moves by the same distance: no need to work out hundreds of places again.
    for (let i = 14; i < this.plantAt.length; i += 16) this.plantAt[i] += shift;
    this.plantsChanged = true;
    this.packPlants();
    for (const { mesh } of this.all) {
      const a = mesh.instanceMatrix.array;
      for (let i = 14; i < a.length; i += 16) a[i] += shift;
      // Named as a range: with none it would mean "everything" only until a chunk built in this same frame adds its own.
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, a.length);
      mesh.instanceMatrix.needsUpdate = true;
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

  /** Send the slots of one chunk to the graphics card. */
  private upload(mesh: THREE.InstancedMesh, c: Chunk, per: number): void {
    mesh.instanceMatrix.addUpdateRange(c.slot * per * 16, per * 16);
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** Copy the plants that stand into their meshes, after a change. */
  private packPlants(): void {
    if (!this.plantsChanged) return;
    this.plantsChanged = false;
    for (let k = 0; k < this.plants.length; k++) {
      const mesh = this.plants[k], at = mesh.instanceMatrix.array, color = mesh.instanceColor!.array;
      let n = 0;
      for (let i = 0; i < this.plantKind.length; i++) {
        if (this.plantKind[i] !== k) continue;
        for (let j = 0; j < 16; j++) at[n * 16 + j] = this.plantAt[i * 16 + j];
        for (let j = 0; j < 3; j++) color[n * 3 + j] = this.plantColor[i * 3 + j];
        n++;
      }
      mesh.count = n;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, n * 16);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.clearUpdateRanges();
      mesh.instanceColor!.addUpdateRange(0, n * 3);
      mesh.instanceColor!.needsUpdate = true;
    }
  }

  /** Stand on the road's surface at distance z, `offset` from its middle, turned with the road. */
  private stand(mesh: THREE.InstancedMesh, index: number, z: number, offset: number): void {
    this.road.pointAt(z, offset, this.pt);
    this.p.set(this.pt.x, this.pt.y, this.physics.localZ(this.pt.z));
    this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan(this.road.lateralSlope(z)));
    mesh.setMatrixAt(index, this.m.compose(this.p, this.q, this.s.setScalar(1)));
  }

  private writeProps(c: Chunk): void {
    const edge = ROAD.outerEdge;
    for (let i = 0; i < LAMPS_PER_CHUNK; i++) this.stand(this.lamps, c.slot * LAMPS_PER_CHUNK + i, c.z0 + (i + 0.5) * (CHUNK.length / LAMPS_PER_CHUNK), 0);
    for (let i = 0; i < MARKERS_PER_CHUNK; i++) this.stand(this.markers, c.slot * MARKERS_PER_CHUNK + i, c.z0 + Math.floor(i / 2) * 50 + 10, (i % 2 ? 1 : -1) * (edge + 0.75));
    for (let i = 0; i < RAIL_POSTS_PER_CHUNK; i++) this.stand(this.railPosts, c.slot * RAIL_POSTS_PER_CHUNK + i, c.z0 + Math.floor(i / 2) * 4 + 2, (i % 2 ? 1 : -1) * (edge + 0.27));
    for (const { mesh, per } of this.all) this.upload(mesh, c, per);
    this.writePlants(c);
  }

  /**
   * Woods and open land (chunkGeometry.ts woodland): trees stand close where it is dense, with a few bushes between;
   * open land has a bush or a lone tree here and there. Pines keep to their own regions.
   */
  private writePlants(c: Chunk): void {
    const seed = this.road.seed, chunkIdx = Math.round(c.z0 / CHUNK.length);
    for (let i = 0; i < MAX_PLANTS; i++) {
      const at = c.slot * MAX_PLANTS + i, h = (k: number) => unit(hashInts(seed, 501, chunkIdx, i, k));
      let kind = -1, size = 1;
      if (i >= MAX_WOODS) {
        // Tall grass: thick right behind the rail, thinner further out, in drifts.
        if (i - MAX_WOODS < this.planting * TUFTS_PER_PLACE) {
          const side = h(0) < 0.5 ? -1 : 1, u = h(1), offset = side * (ROAD.outerEdge + 0.75 + 11 * u * u), z = c.z0 + h(2) * CHUNK.length;
          if (h(3) < 0.35 + woodland(seed + 2, z * 3, offset * 3)) {
            kind = TUFT;
            size = 0.7 + 0.8 * h(7);
            this.road.pointAt(z, offset, this.pt);
            this.p.set(this.pt.x, terrainHeight(this.road, z, offset) - 0.03, this.physics.localZ(this.pt.z));
            this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, h(4) * Math.PI * 2);
            this.tint.setScalar(0.75 + 0.4 * h(8));
          }
        }
      } else if (i < this.planting) {
        const side = h(0) < 0.5 ? -1 : 1, u = h(1), d = 9 + 260 * u * Math.sqrt(u), offset = side * (ROAD.outerEdge + d), z = c.z0 + h(2) * CHUNK.length;
        const wood = woodland(seed, z, offset), lot = h(3);
        if (lot < 0.1 + 0.9 * wood && !underBridge(seed, z, offset)) {
          kind = d < 14 || h(5) < 0.62 - 0.5 * wood ? 2 : woodland(seed + 1, z * 0.5, offset * 0.5) > 0.4 + 0.3 * (h(6) - 0.5) ? 0 : 1;
          size = (kind === 2 ? 0.7 : 0.85) + h(7) * (kind === 2 ? 1 : 0.75);
          this.road.pointAt(z, offset, this.pt);
          this.p.set(this.pt.x, terrainHeight(this.road, z, offset) - 0.15, this.physics.localZ(this.pt.z));
          this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, h(4) * Math.PI * 2);
          const l = 0.82 + 0.36 * h(8), warm = h(9); // no two quite the same green
          this.tint.setRGB(l * (0.92 + 0.22 * warm), l, l * (1.05 - 0.2 * warm));
        }
      }
      this.plantKind[at] = kind < 0 ? NONE : kind;
      if (kind < 0) continue;
      this.m.compose(this.p, this.q, this.s.set(size, size * (0.9 + 0.25 * h(10)), size)).toArray(this.plantAt, at * 16);
      this.tint.toArray(this.plantColor, at * 3);
    }
    this.plantsChanged = true;
  }

  /** Zero-scale matrices in all slots of a chunk. */
  private hideProps(c: Chunk): void {
    this.plantKind.fill(NONE, c.slot * MAX_PLANTS, (c.slot + 1) * MAX_PLANTS);
    this.plantsChanged = true;
    for (const { mesh, per } of this.all) {
      for (let i = 0; i < per; i++) mesh.setMatrixAt(c.slot * per + i, NOWHERE);
      this.upload(mesh, c, per);
    }
  }

  private hideAll(im: THREE.InstancedMesh): void {
    for (let i = 0; i < im.count; i++) im.setMatrixAt(i, NOWHERE);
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

/** What a reflector's colour is multiplied by: the shader knows it by that (worldShading.ts). */
const REFLECTS = 4;

/** A white post with a black band and a reflector on both sides. */
function makeMarkerGeometry(): THREE.BufferGeometry {
  const post = (h: number, y: number, c: number) => colorGeometry(new THREE.BoxGeometry(0.11, h, 0.07).translate(0, y, 0), new THREE.Color(c));
  const light = (z: number) => colorGeometry(new THREE.BoxGeometry(0.07, 0.17, 0.01).translate(0, 0.72, z), new THREE.Color(0xf2efe6).multiplyScalar(REFLECTS));
  return mergeSimple([post(1.3, -0.05, 0xe9e8e2), post(0.22, 0.71, 0x1b1c1e).scale(1.03, 1, 1.03), light(0.038), light(-0.038)]);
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
