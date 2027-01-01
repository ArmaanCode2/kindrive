// Streams road chunks around the camera for rendering: two chunks behind and enough ahead to cover the
// draw distance (the other way round while the camera looks back), recycling the ones that fall out of
// range (geometry and props). The next one ahead is built a piece a picture before it is needed, so that no picture has to wait
// for a whole one (a small jerk every 100 m). Collision is streamed
// separately by the simulation (ColliderStreamer), so rendering and physics stay independent.
import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/physics';
import { CONE, CROWN, LUMP, MAPPED, PALM_TOP, PlantShadows, shadowEnd } from '../render/plantShadows';
import { DECOR_LAYER, SHADOW_AHEAD } from '../render/scene';
import { REFLECTOR, SUN_BOX } from '../render/worldShading';
import { sendPart } from '../render/uploads';
import { CHUNK, CLOSED, createChunkBuffers, terrainHeight, writeChunk, type ChunkBuffers } from './chunkGeometry';
import { BOULDER, newPlant, plantAt, tuftAt } from './planting';
import { boulder, bushes, cactus, leafyTrees, palms, pines, tuft } from './plants';
import { ROAD, type Road } from './road';
import { HOUSE_BOXES, houseAt, houseGeometry, HOUSES, type House } from './town';
import { BRIDGE, OPEN, TUNNEL, workNear } from './works';
import { createWorksBuffers, endWall, writeWorks, type WorksBuffers } from './worksGeometry';

/** Places tried for a tree or bush in every chunk: the most a quality level can ask for. */
const MAX_WOODS = 150;
/** Tufts of tall grass behind the rails for each of those places. They make the speed visible. */
const TUFTS_PER_PLACE = 1.6;
/** Slots of a chunk: woods first, then tufts. */
export const MAX_PLANTS = MAX_WOODS * (1 + TUFTS_PER_PLACE);
/** Things that stand in every chunk, at fixed distances along the road. */
const LAMPS_PER_CHUNK = 2, MARKERS_PER_CHUNK = 4, RAIL_POSTS_PER_CHUNK = 100;
const MAX_CHUNKS = 11;
/** The farthest the road is built ahead, in chunks: two lie behind, and one is the next on its way. */
const MOST_AHEAD = 7;
/** The next chunk is begun this many metres before it is needed. Its plants are planted in pieces, from each of these places to the next: a tree takes longer to place than a tuft of grass. */
const BEGIN = 28, PLANT_FROM: readonly number[] = [0, 45, 95, MAX_WOODS, MAX_WOODS + 0.5 * MAX_WOODS * TUFTS_PER_PLACE, MAX_PLANTS];
/** Its road and land, then what stands there, then the plants. */
const PIECES = 2 + PLANT_FROM.length - 1;
/** Shadows of so many trees at once, per kind; and with the far maps, for which a tree far off throws its shadow up to our car. */
const SHADE = 90, SHADE_LONG = 200;
/** The sun has turned so far that other trees throw their shadows there. */
const SUN_TURNED = 0.01;
/** Chunks built per update while the view turns round (a whole new range in one frame would drop frames). */
const TURN_CHUNKS_PER_UPDATE = 2;

const NONE = 255;
/** Levels of detail of each kind of plant (planting.ts), nearest first. */
const LEVELS: readonly number[] = [3, 3, 2, 1, 1, 2, 1];
/** The shape of each kind's shadow on the land (plantShadows.ts); tufts of grass throw none. */
const SHADOWS: readonly number[] = [CONE, CROWN, LUMP, NONE, LUMP, PALM_TOP, CROWN];
/** Kinds that stand in the sun's shadow map only while there are far ones, too: until then their sheets do. */
const LOW: readonly number[] = [2, 4, 6];
/** Trees this near to the rail, and to the camera ahead of it and behind, are drawn in full; the second level reaches this far. */
const NEAR = { out: 48, ahead: 115, behind: 45 }, MIDDLE = 260;
/** The levels are chosen again after this many metres. */
const CHOOSE_EVERY = 18;
/** In the dark the smaller half of the plants ends one by one over this share of the way there (setSmallSeen): driving on they come in one here, one there. A change is followed in steps of so many metres. */
const SMALL_EDGE = 0.5, SMALL_STEP = 10;
/** No land is ever drawn as far off as this, metres. */
const NO_LAND = (MOST_AHEAD + 2) * CHUNK.length;
const NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0);

export interface Chunk {
  z0: number;
  active: boolean;
  buffers: ChunkBuffers;
  roadMesh: THREE.Mesh;
  decorMesh: THREE.Mesh;
  /** What is built there in a tunnel or on a high bridge; hidden in the open. */
  worksMesh: THREE.Mesh;
  works: WorksBuffers;
  slot: number;
  /** How many of its PIECES are done. */
  done: number;
}

const worksMeshOf = (b: Omit<WorksBuffers, 'count'>, material: THREE.Material): THREE.Mesh => {
  const g = new THREE.BufferGeometry();
  for (const [name, a, size] of [['position', b.positions, 3], ['normal', b.normals, 3], ['built', b.built, 3], ['roadX', b.roadX, 1]] as const) g.setAttribute(name, new THREE.BufferAttribute(a, size));
  g.setIndex(new THREE.BufferAttribute(b.indices, 1));
  const mesh = new THREE.Mesh(g, material);
  mesh.visible = false;
  return mesh;
};

export class ChunkManager {
  private readonly chunks: Chunk[] = [];
  /** One mesh per kind of plant and level of detail. Every place has a slot (matrix, colour, kind, distance from the rail); the meshes get only what stands, packed. */
  private readonly plants: THREE.InstancedMesh[];
  /** Where the levels of a kind begin in `plants`. */
  private readonly firstLevel: number[] = [];
  /** Draws nothing but the shadows of the trees near by, from their second level. */
  private readonly shade: THREE.InstancedMesh[];
  /** And the shadows of all of them on the land, as flat sheets (Mid, High). */
  readonly plantShadows: PlantShadows;
  /** Half the width and the height of each kind at size 1; the slope of the land under each plant, along x and z. */
  private readonly plantSize: { wide: number; high: number }[];
  private readonly plantSlope = new Float32Array(MAX_CHUNKS * MAX_PLANTS * 2);
  private readonly plantOut = new Float32Array(MAX_CHUNKS * MAX_PLANTS);
  private readonly plantSmall = new Uint8Array(MAX_CHUNKS * MAX_PLANTS);
  /** The way from each plant to the road along x and z, and how far that way its shadow may lie. */
  private readonly plantEnd = new Float32Array(MAX_CHUNKS * MAX_PLANTS * 3);
  private readonly plant = newPlant();
  private near = true;
  /** From here on, metres along the road from the camera, the smaller half of the plants is left out: more and more of them, then all. */
  private smallSeen = Number.POSITIVE_INFINITY;
  private shadows = false;
  private eyeZ = 0;
  private chosenAt = Number.NaN;
  /** The way to the sun while the far maps are there; y 0: they are not. */
  private readonly sun = new THREE.Vector3();
  /** And the two axes of a picture seen from there. */
  private readonly sunAxes = { ax: 0, az: 0, ux: 0, uy: 0, uz: 0 };
  private shadedAt = Number.NaN;
  private readonly counts: number[];
  private readonly plantAt = new Float32Array(MAX_CHUNKS * MAX_PLANTS * 16);
  private readonly plantColor = new Float32Array(MAX_CHUNKS * MAX_PLANTS * 3);
  /** Index in `plants`; NONE: nothing stands there. */
  private readonly plantKind = new Uint8Array(MAX_CHUNKS * MAX_PLANTS).fill(NONE);
  private plantsChanged = false;
  private readonly lamps: THREE.InstancedMesh;
  /** Posts with reflectors every 50 m, and the posts that carry the guardrails. */
  private readonly markers: THREE.InstancedMesh;
  private readonly railPosts: THREE.InstancedMesh;
  /** The houses of a town, with what stands on their roofs. */
  private readonly houses: THREE.InstancedMesh;
  private readonly house: House = { z: 0, offset: 0, long: 1, high: 1, deep: 1, r: 1, g: 1, b: 1 };
  private readonly all: { mesh: THREE.InstancedMesh; per: number }[];
  private readonly tint = new THREE.Color();
  /** Plants tried per chunk at this quality level. */
  private planting = MAX_WOODS;
  /** Triangles of the chunks in a tunnel or on a bridge (chunkGeometry.ts, CLOSED), shared. */
  private readonly closed = { [TUNNEL]: new THREE.BufferAttribute(CLOSED.tunnel, 1), [BRIDGE]: new THREE.BufferAttribute(CLOSED.bridge, 1) } as Record<number, THREE.BufferAttribute>;
  private readonly open: THREE.BufferAttribute[] = [];
  /** Dark walls where the road built so far ends inside a tunnel: before the first chunk and behind the last. */
  private readonly ends: THREE.Mesh[];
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
  /** The next chunk. It is not `active`, and its plants stand nowhere, until the road gets there. */
  private coming: Chunk | null = null;

  constructor(
    private readonly road: Road,
    private readonly physics: PhysicsWorld,
    scene: THREE.Scene,
    roadMaterial: THREE.Material,
    decorMaterial: THREE.Material,
    propMaterial: THREE.Material,
    plantMaterial: THREE.Material,
    leafMaterial: THREE.Material,
    townMaterial: THREE.Material,
    shadows: boolean,
    worksMaterial: THREE.Material = decorMaterial,
  ) {
    const make = (geometry: THREE.BufferGeometry, material: THREE.Material, per: number) => new THREE.InstancedMesh(geometry, material, MAX_CHUNKS * per);
    const shapes = [pines(), leafyTrees(), bushes(), [tuft()], [boulder()], palms(), [cactus()]];
    this.plants = [];
    shapes.forEach((levels, kind) => { this.firstLevel.push(this.plants.length); levels.forEach((g, level) => this.plants.push(make(g, levels.length > 1 && level === 0 ? leafMaterial : plantMaterial, MAX_PLANTS))); if (levels.length !== LEVELS[kind]) throw new Error('levels of detail'); });
    this.plantSize = shapes.map((levels) => { const g = levels[levels.length - 1]; g.computeBoundingBox(); const b = g.boundingBox!; return { wide: (b.max.x - b.min.x + b.max.z - b.min.z) / 4, high: b.max.y }; });
    this.plantShadows = new PlantShadows(scene, MAX_CHUNKS * MAX_WOODS);
    this.plantShadows.mesh.layers.set(DECOR_LAYER);
    for (const im of this.plants) im.setColorAt(0, this.tint.set(0xffffff));
    this.counts = this.plants.map(() => 0);
    const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this.shade = [0, 1, 5, 2, 4, 6].map((kind) => { const im = new THREE.InstancedMesh(shapes[kind][Math.min(1, shapes[kind].length - 1)], unseen, SHADE_LONG); im.castShadow = true; im.layers.set(DECOR_LAYER); im.frustumCulled = false; im.count = 0; im.visible = false; im.userData.kind = kind; scene.add(im); return im; });
    this.houses = make(houseGeometry(), townMaterial, HOUSE_BOXES);
    this.houses.setColorAt(0, this.tint.set(0xffffff));
    this.shadows = shadows;
    this.lamps = make(makeLampGeometry(), propMaterial, LAMPS_PER_CHUNK);
    this.markers = make(makeMarkerGeometry(), propMaterial, MARKERS_PER_CHUNK);
    this.railPosts = make(makeRailPostGeometry(), propMaterial, RAIL_POSTS_PER_CHUNK);
    this.all = [
      { mesh: this.lamps, per: LAMPS_PER_CHUNK },
      { mesh: this.markers, per: MARKERS_PER_CHUNK }, { mesh: this.railPosts, per: RAIL_POSTS_PER_CHUNK }, { mesh: this.houses, per: HOUSE_BOXES },
    ];
    for (const im of this.props) {
      im.layers.set(DECOR_LAYER); // skipped by the rear-view mirror camera
      if (im === this.houses) im.layers.enable(0); // (but a town belongs in it)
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
      decorGeo.setAttribute('ground', new THREE.BufferAttribute(buffers.decor.ground, 1));
      decorGeo.setIndex((this.open[i] = new THREE.BufferAttribute(buffers.decor.indices, 1)));
      const roadMesh = new THREE.Mesh(roadGeo, roadMaterial);
      const decorMesh = new THREE.Mesh(decorGeo, decorMaterial);
      roadMesh.receiveShadow = shadows;
      decorMesh.receiveShadow = shadows;
      roadMesh.visible = decorMesh.visible = false;
      const works = createWorksBuffers(), worksMesh = worksMeshOf(works, worksMaterial);
      worksMesh.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 90);
      scene.add(roadMesh, decorMesh, worksMesh);
      this.chunks.push({ z0: 0, active: false, buffers, roadMesh, decorMesh, worksMesh, works, slot: i, done: PIECES });
    }
    this.ends = [endWall(), endWall()].map((b) => worksMeshOf(b, worksMaterial));
    for (const mesh of this.ends) { mesh.userData.warm = true; scene.add(mesh); }
  }

  /** The meshes by what they show: one list per kind of plant (planting.ts), nearest level first; and what stands at fixed places. */
  get shown(): { plants: readonly (readonly THREE.InstancedMesh[])[]; lamps: THREE.InstancedMesh; markers: THREE.InstancedMesh; railPosts: THREE.InstancedMesh; houses: THREE.InstancedMesh } {
    return { plants: LEVELS.map((n, k) => this.plants.slice(this.firstLevel[k], this.firstLevel[k] + n)), lamps: this.lamps, markers: this.markers, railPosts: this.railPosts, houses: this.houses };
  }

  /** The pieces of the road and their land, those in use (`active`) and the others. */
  get land(): readonly Readonly<Chunk>[] { return this.chunks; }

  /** Plants, lamp posts, markers, rail posts and houses. */
  get props(): readonly THREE.InstancedMesh[] {
    return [...this.plants, ...this.all.map((a) => a.mesh)];
  }

  /** Plants per chunk of the quality level; the ones that stand already are planted again. */
  setPlants(perChunk: number): void {
    const n = Math.min(MAX_WOODS, Math.max(0, perChunk)), was = this.planting;
    if (n === was) return;
    this.planting = n;
    this.dropComing();
    // (Only the places that come or go: the level is lowered in the middle of a drive, on just the computer that is too slow already.)
    const from = Math.min(n, was), to = Math.max(n, was), tufts = (places: number): number => MAX_WOODS + Math.ceil(places * TUFTS_PER_PLACE);
    for (const c of this.chunks) if (c.active) { this.writePlants(c, from, to); this.writePlants(c, tufts(from), tufts(to)); }
    this.plantsChanged = true;
    this.packPlants();
  }

  /** Trees near the road in full, or not (Low). */
  setNearDetail(on: boolean): void {
    if (on === this.near) return;
    this.near = this.plantShadows.shown = on;
    this.plantsChanged = true;
    this.packPlants();
  }

  /** How far the smaller half of the plants is drawn in this light, metres (smallPlantsSeen in scene.ts); asked in every picture, before it is drawn. */
  setSmallSeen(metres: number): void {
    if ((metres > NO_LAND && this.smallSeen > NO_LAND) || Math.abs(metres - this.smallSeen) < SMALL_STEP) return;
    this.smallSeen = metres;
    this.plantsChanged = true;
    this.packPlants();
  }

  setShadows(receive: boolean): void {
    this.shadows = receive;
    this.plantsChanged = true;
    this.packPlants();
    for (const c of this.chunks) c.roadMesh.receiveShadow = c.decorMesh.receiveShadow = receive;
  }

  /**
   * Where the light comes from, while the far maps are there (farShadows.ts): the near map then takes every plant whose shadow falls into its square, however long, and the low ones, too.
   * null: they are not there, and it takes the trees round the car.
   */
  setSun(toSun: Readonly<THREE.Vector3> | null): void {
    const s = this.sun;
    if (toSun === null ? s.y === 0 : toSun.distanceToSquared(s) < SUN_TURNED * SUN_TURNED) return;
    if (toSun === null) s.set(0, 0, 0); else s.copy(toSun);
    const flat = Math.hypot(s.x, s.z) || 1, a = this.sunAxes;
    a.ax = s.z / flat; a.az = -s.x / flat; a.ux = s.y * a.az; a.uy = s.z * a.ax - s.x * a.az; a.uz = -s.y * a.ax;
    this.plantsChanged = true;
    this.packPlants();
  }

  /** Whether the shadow of a plant so far from the car falls into the sun's near map: both seen along the light, with room for the way until this is asked again. */
  private throwsHere(x: number, y: number, z: number, high: number, wide: number): boolean {
    const s = this.sun, { ax, az, ux, uy, uz } = this.sunAxes;
    const half = 1.45 * SUN_BOX.half + wide, a = x * ax + z * az, foot = x * ux + y * uy + z * uz, top = foot + high * uy, b = half + CHOOSE_EVERY * Math.abs(uz);
    return Math.abs(a) < half + CHOOSE_EVERY * Math.abs(az) && Math.max(foot, top) > -b && Math.min(foot, top) < b && x * s.x + y * s.y + z * s.z > -60;
  }

  setAhead(metres: number): void {
    this.ahead = Math.min(metres, MOST_AHEAD * CHUNK.length);
  }

  /**
   * Ensure chunks cover [playerZ - 2 chunks, playerZ + ahead] in world z (two behind so the rear-view
   * mirror does not show the road ending); with `back` (the camera looks toward -z), [playerZ - ahead,
   * playerZ + 2 chunks]. A change of direction fills its new range over a few calls, nearest first; anything
   * else (driving on, a jump, a new view distance) is built at once. Returns the number rebuilt.
   * `eyeZ`: where the camera is, if that is not at the car: the plants near it are drawn in full.
   */
  update(playerWorldZ: number, back = false, eyeZ = playerWorldZ): number {
    if (Math.abs(playerWorldZ - this.lastZ) > CHUNK.length || Number.isNaN(this.lastZ)) this.turning = false;
    else if (back !== this.back) this.turning = true;
    this.back = back;
    this.lastZ = playerWorldZ;
    this.eyeZ = eyeZ;
    if (!(Math.abs(eyeZ - this.chosenAt) < CHOOSE_EVERY && Math.abs(playerWorldZ - this.shadedAt) < CHOOSE_EVERY)) this.plantsChanged = true;
    const here = Math.floor(playerWorldZ / CHUNK.length);
    const first = back ? Math.floor((playerWorldZ - this.ahead) / CHUNK.length) : here - 2;
    const last = back ? here + 2 : Math.floor((playerWorldZ + this.ahead) / CHUNK.length);
    const budget = this.turning ? TURN_CHUNKS_PER_UPDATE : Infinity;
    for (const c of this.chunks) {
      const idx = Math.round(c.z0 / CHUNK.length);
      if (c.active && (idx < first || idx > last)) {
        c.active = false;
        c.roadMesh.visible = c.decorMesh.visible = c.worksMesh.visible = false;
        // Its trees and lamps live in the shared instanced meshes: hide them too, or they float past
        // the road's end when the view distance shrinks (a rebuilt chunk writes its slots again).
        this.hideProps(c);
      }
    }
    let rebuilt = 0;
    const count = last - first + 1;
    for (let i = 0; i < count; i++) {
      const z0 = (back ? last - i : first + i) * CHUNK.length;
      if (this.standsAt(z0)) continue;
      if (this.coming?.z0 === z0) { this.finish(this.coming); continue; }
      if (rebuilt >= budget) break;
      const free = this.free();
      if (!free) break;
      this.begin(free, z0);
      this.finish(free);
      rebuilt++;
    }
    if (rebuilt < budget) this.turning = false;
    // The next one: where the road will end in a moment.
    const soon = (Math.floor((playerWorldZ + BEGIN + (back ? 0 : this.ahead)) / CHUNK.length) + (back ? 2 : 0)) * CHUNK.length;
    const wanted = soon > last * CHUNK.length && !this.turning;
    if (this.coming && !(wanted && this.coming.z0 === soon)) this.dropComing();
    if (this.coming) this.next(this.coming);
    else if (wanted && rebuilt === 0) {
      const free = this.free();
      if (free) { this.begin(free, soon); this.coming = free; this.next(free); }
    }
    this.countPosts();
    this.packPlants();
    this.closeEnd(this.ends[0], first * CHUNK.length);
    this.closeEnd(this.ends[1], (last + 1) * CHUNK.length);
    return rebuilt;
  }

  /** The dark wall where the built road ends at `z`, if that is inside a tunnel. */
  private closeEnd(mesh: THREE.Mesh, z: number): void {
    const w = workNear(this.road.seed, z, 0);
    mesh.visible = w !== null && w.kind === TUNNEL && z > w.from && z < w.to;
    if (!mesh.visible) return;
    this.road.pointAt(z, 0, this.pt);
    mesh.position.set(this.pt.x, this.pt.y, this.physics.localZ(z));
    mesh.rotation.y = Math.atan(this.road.lateralSlope(z));
  }

  private standsAt(z0: number): boolean {
    for (const c of this.chunks) if (c.active && c.z0 === z0) return true;
    return false;
  }

  /** (The first in the list: what stands at fixed places lies packed at the beginning of its meshes that way, see countPosts.) */
  private free(): Chunk | null {
    for (const c of this.chunks) if (!c.active && c !== this.coming) return c;
    return null;
  }

  /** The road did not get to the chunk that was on its way (the view turned round, another place or another road). */
  private dropComing(): void {
    const c = this.coming;
    if (!c) return;
    this.coming = null;
    this.hideProps(c);
  }

  /** Lamps, markers, rail posts and houses: the meshes draw no more places than are in use. */
  private countPosts(): void {
    let n = 0;
    for (const c of this.chunks) if (c.active || c === this.coming) n = c.slot + 1;
    for (const { mesh, per } of this.all) mesh.count = n * per;
  }

  /** Another road: everything along the old one goes, and the next update builds the new one at once. */
  clear(): void {
    this.dropComing();
    for (const c of this.chunks) {
      if (!c.active) continue;
      c.active = false;
      c.roadMesh.visible = c.decorMesh.visible = c.worksMesh.visible = false;
      this.hideProps(c);
    }
    for (const mesh of this.ends) mesh.visible = false;
    this.lastZ = Number.NaN;
  }

  /** Re-place everything after the physics origin moved. */
  rebase(): void {
    let shift = 0;
    for (const c of this.chunks) {
      if (!c.active && c !== this.coming) continue;
      const z = this.physics.localZ(c.z0);
      shift = z - c.roadMesh.position.z;
      c.roadMesh.position.z = c.decorMesh.position.z = c.worksMesh.position.z = z;
    }
    if (shift === 0) return;
    for (const mesh of this.ends) mesh.position.z += shift;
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

  private begin(c: Chunk, z0: number): void {
    c.z0 = z0;
    c.roadMesh.position.z = c.decorMesh.position.z = c.worksMesh.position.z = this.physics.localZ(z0);
    c.done = 0;
  }

  /** Whatever is left to do of a chunk, and it is there. */
  private finish(c: Chunk): void {
    while (c.done < PIECES) this.next(c);
    c.active = c.roadMesh.visible = c.decorMesh.visible = true;
    c.worksMesh.visible = c.buffers.kind !== OPEN;
    if (c === this.coming) this.coming = null;
    this.plantsChanged = true;
  }

  /** One more piece of a chunk that was begun. */
  private next(c: Chunk): void {
    const piece = c.done;
    if (piece >= PIECES) return;
    c.done++;
    if (piece === 0) this.writeGround(c);
    else if (piece === 1) this.writeProps(c);
    else this.writePlants(c, PLANT_FROM[piece - 2], PLANT_FROM[piece - 1]);
  }

  private writeGround(c: Chunk): void {
    const z0 = c.z0;
    writeChunk(this.road, z0, c.buffers, true);
    const { kind } = c.buffers;
    c.decorMesh.geometry.setIndex(kind === OPEN ? this.open[c.slot] : this.closed[kind]);
    if (kind !== OPEN) {
      writeWorks(this.road, z0, c.works);
      const g = c.worksMesh.geometry;
      for (const name of Object.keys(g.attributes)) g.attributes[name].needsUpdate = true;
      g.index!.needsUpdate = true;
      g.setDrawRange(0, c.works.count);
      const middle = z0 + CHUNK.length / 2;
      g.boundingSphere!.center.set(this.road.lateral(middle), this.road.elevation(middle), CHUNK.length / 2);
    }
    for (const mesh of [c.roadMesh, c.decorMesh]) {
      const geo = mesh.geometry;
      for (const name of Object.keys(geo.attributes)) geo.attributes[name].needsUpdate = true;
      geo.computeBoundingSphere();
    }
  }

  /** Send the slots of one chunk to the graphics card. */
  private upload(mesh: THREE.InstancedMesh, c: Chunk, per: number): void {
    sendPart(mesh.instanceMatrix, c.slot * per * 16, per * 16);
  }

  /** Copy the plants that stand into the meshes of their kinds and levels, after a change or when the camera has come further. */
  private packPlants(): void {
    if (!this.plantsChanged) return;
    this.plantsChanged = false;
    this.chosenAt = this.eyeZ;
    this.shadedAt = this.lastZ;
    const car = this.physics.localZ(this.lastZ); // the sun's shadow map lies round the car, wherever the camera is
    const n = this.counts, eye = this.physics.localZ(this.eyeZ), first = this.firstLevel, from = this.plantAt, tint = this.plantColor, ahead = this.back ? NEAR.behind : NEAR.ahead, behind = this.back ? NEAR.ahead : NEAR.behind;
    n.fill(0);
    for (const im of this.shade) im.count = 0;
    // Whose shadow falls into the sun's map, which reaches SHADOW_AHEAD further the way the camera looks.
    const mapFrom = -48 - (this.back ? SHADOW_AHEAD : 0), mapTo = 66 + (this.back ? 0 : SHADOW_AHEAD);
    const sheets = this.plantShadows, slope = this.plantSlope, end = this.plantEnd, long = this.sun.y !== 0, most = long ? SHADE_LONG : SHADE;
    const midX = long ? this.road.lateral(this.lastZ) : 0, midY = long ? this.road.elevation(this.lastZ) : 0, midZ = car + (this.back ? -SHADOW_AHEAD : SHADOW_AHEAD);
    sheets.begin();
    const smallSeen = this.smallSeen, small = this.plantSmall, later = this.coming ? this.coming.slot * MAX_PLANTS : this.plantKind.length; // (its plants wait until it is all there)
    for (let i = 0; i < this.plantKind.length; i++) {
      if (i === later) i += MAX_PLANTS;
      const kind = this.plantKind[i];
      if (kind === NONE || kind === undefined) continue;
      const dz = from[i * 16 + 14] - eye, out = this.plantOut[i], levels = LEVELS[kind];
      if (small[i] === 1 && Math.abs(dz) - CHOOSE_EVERY > smallSeen * (1 + SMALL_EDGE * ((i * 0.618034) % 1))) continue; // (by its own number: the same ones stand and are missing every time)
      const close = out < NEAR.out && dz > -behind && dz < ahead, level = levels === 1 ? 0 : close && this.near ? 0 : levels === 2 || Math.abs(dz) < MIDDLE ? 1 : 2;
      const m = first[kind] + level, mesh = this.plants[m], at = mesh.instanceMatrix.array, color = mesh.instanceColor!.array, k = n[m]++;
      for (let j = 0; j < 16; j++) at[k * 16 + j] = from[i * 16 + j];
      for (let j = 0; j < 3; j++) color[k * 3 + j] = tint[i * 3 + j];
      let mapped = 0;
      const by = from[i * 16 + 14] - car;
      const o = i * 16, tall = this.plantSize[kind].high * from[o + 5];
      if (this.shadows && (long ? this.throwsHere(from[o + 12] - midX, from[o + 13] - midY, from[o + 14] - midZ, tall, this.plantSize[kind].wide * from[o + 5]) : out < 26 && by > mapFrom && by < mapTo && !LOW.includes(kind))) for (const im of this.shade) if (im.userData.kind === kind && im.count < most) { const a = im.instanceMatrix.array, c = im.count++; for (let j = 0; j < 16; j++) a[c * 16 + j] = from[i * 16 + j]; mapped = MAPPED; }
      if (this.near && SHADOWS[kind] !== NONE) { const size = this.plantSize[kind], w = Math.hypot(from[o], from[o + 2]); sheets.add(from[o + 12], from[o + 13], from[o + 14], size.wide * w, tall, slope[i * 2], slope[i * 2 + 1], SHADOWS[kind] + mapped, end[i * 3], end[i * 3 + 1], end[i * 3 + 2]); }
    }
    for (let m = 0; m < this.plants.length; m++) {
      const mesh = this.plants[m];
      mesh.count = n[m];
      mesh.visible = n[m] > 0;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, n[m] * 16);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.clearUpdateRanges();
      mesh.instanceColor!.addUpdateRange(0, n[m] * 3);
      mesh.instanceColor!.needsUpdate = true;
    }
    sheets.end();
    for (const im of this.shade) {
      im.visible = im.count > 0;
      im.instanceMatrix.clearUpdateRanges();
      im.instanceMatrix.addUpdateRange(0, im.count * 16);
      im.instanceMatrix.needsUpdate = true;
    }
  }

  /** Stand on the road's surface at distance z, `offset` from its middle, turned with the road. */
  private stand(mesh: THREE.InstancedMesh, index: number, z: number, offset: number, turn = 0): void {
    this.road.pointAt(z, offset, this.pt);
    this.p.set(this.pt.x, this.pt.y, this.physics.localZ(this.pt.z));
    this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan(this.road.lateralSlope(z)) + turn);
    mesh.setMatrixAt(index, this.m.compose(this.p, this.q, this.s.setScalar(1)));
  }

  private writeProps(c: Chunk): void {
    const edge = ROAD.outerEdge;
    // Nothing of what lines the road stands in a tunnel: its lamps hang from the vault, its walls are the rail.
    if (c.buffers.kind === TUNNEL) { this.hideProps(c); return; }
    for (let i = 0; i < LAMPS_PER_CHUNK; i++) this.stand(this.lamps, c.slot * LAMPS_PER_CHUNK + i, c.z0 + (i + 0.5) * (CHUNK.length / LAMPS_PER_CHUNK), 0);
    for (let i = 0; i < MARKERS_PER_CHUNK; i++) this.stand(this.markers, c.slot * MARKERS_PER_CHUNK + i, c.z0 + Math.floor(i / 2) * 50 + 10, (i % 2 ? 1 : -1) * (edge + 0.75));
    for (let i = 0; i < RAIL_POSTS_PER_CHUNK; i++) this.stand(this.railPosts, c.slot * RAIL_POSTS_PER_CHUNK + i, c.z0 + Math.floor(i / 2) * 2 + 1, (i % 2 ? 1 : -1) * (edge + 0.2), i % 2 ? 0 : Math.PI);
    this.writeHouses(c);
    for (const { mesh, per } of this.all) this.upload(mesh, c, per);
  }

  private writeHouses(c: Chunk): void {
    const chunkIdx = Math.round(c.z0 / CHUNK.length), h = this.house, color = this.houses.instanceColor!;
    for (let i = 0; i < HOUSES; i++) {
      const at = c.slot * HOUSE_BOXES + i * 2;
      if (!houseAt(this.road.seed, c.z0, chunkIdx, i, h)) { this.houses.setMatrixAt(at, NOWHERE); this.houses.setMatrixAt(at + 1, NOWHERE); continue; }
      const side = h.offset < 0 ? -1 : 1, ground = terrainHeight(this.road, h.z, h.offset);
      this.road.landAt(h.z, h.offset, this.pt);
      // Its long side along the road; local +X looks at the road.
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan(this.road.lateralSlope(h.z)) + (side > 0 ? Math.PI : 0));
      this.p.set(this.pt.x, ground - 1, this.physics.localZ(this.pt.z));
      this.houses.setMatrixAt(at, this.m.compose(this.p, this.q, this.s.set(h.deep, h.high + 1, h.long)));
      this.p.y = ground + h.high - 0.2;
      this.houses.setMatrixAt(at + 1, this.m.compose(this.p, this.q, this.s.set(h.deep * 0.45, 2.6, h.long * 0.4)));
      color.setXYZ(at, h.r, h.g, h.b);
      color.setXYZ(at + 1, h.r * 0.7, h.g * 0.7, h.b * 0.7);
    }
    sendPart(color, c.slot * HOUSE_BOXES * 3, HOUSE_BOXES * 3);
  }

  /** Everything that grows or lies there (planting.ts) in the places from..to, set on the ground. */
  private writePlants(c: Chunk, from: number, to: number): void {
    const seed = this.road.seed, chunkIdx = Math.round(c.z0 / CHUNK.length), p = this.plant;
    for (let i = from; i < to; i++) {
      const at = c.slot * MAX_PLANTS + i, grass = i >= MAX_WOODS;
      const stands = grass ? i - MAX_WOODS < this.planting * TUFTS_PER_PLACE && tuftAt(seed, c.z0, chunkIdx, i, p) : i < this.planting && plantAt(seed, c.z0, chunkIdx, i, p);
      this.plantKind[at] = stands ? p.kind : NONE;
      if (!stands) continue;
      if (grass) this.road.pointAt(p.z, p.offset, this.pt); else this.road.landAt(p.z, p.offset, this.pt);
      this.p.set(this.pt.x, terrainHeight(this.road, p.z, p.offset) - (grass ? 0.03 : p.kind === BOULDER ? 0.1 * p.size : 0.15), this.physics.localZ(this.pt.z));
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.turn);
      this.m.compose(this.p, this.q, this.s.set(p.size, p.size * (0.92 + 0.2 * (p.turn / 6.2832)), p.size)).toArray(this.plantAt, at * 16);
      this.plantColor[at * 3] = p.r; this.plantColor[at * 3 + 1] = p.g; this.plantColor[at * 3 + 2] = p.b;
      this.plantOut[at] = p.out;
      this.plantSmall[at] = p.small ? 1 : 0;
      if (!grass) {
        const across = (this.plantSlope[at * 2] = (terrainHeight(this.road, p.z, p.offset + 1.5) - terrainHeight(this.road, p.z, p.offset - 1.5)) / 3);
        const bend = this.road.lateralSlope(p.z), way = p.offset > 0 ? -1 : 1;
        this.plantSlope[at * 2 + 1] = (terrainHeight(this.road, p.z + 1.5, p.offset) - terrainHeight(this.road, p.z - 1.5, p.offset)) / 3 - across * bend;
        this.plantEnd[at * 3] = way; this.plantEnd[at * 3 + 1] = -way * bend;
        this.plantEnd[at * 3 + 2] = shadowEnd(this.p.y - this.road.elevation(p.z), across * way, p.out);
      }
    }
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
  const light = (z: number) => colorGeometry(new THREE.BoxGeometry(REFLECTOR.wide, REFLECTOR.high, 0.01).translate(0, REFLECTOR.y, z), new THREE.Color(0xf2efe6).multiplyScalar(REFLECTS));
  return mergeSimple([post(1.3, -0.05, 0xe9e8e2), post(0.22, 0.71, 0x1b1c1e).scale(1.03, 1, 1.03), light(0.038), light(-0.038)]);
}

/** What carries the beam: an I of steel driven into the ground, a block between it and the beam. +X is away from the road. */
function makeRailPostGeometry(): THREE.BufferGeometry {
  const steel = (w: number, h: number, d: number, x: number, y: number, z: number, c = 0x8b9096) => colorGeometry(new THREE.BoxGeometry(w, h, d).translate(x, y, z), new THREE.Color(c));
  return mergeSimple([steel(0.012, 0.86, 0.1, 0.19, 0.31, 0), steel(0.012, 0.86, 0.1, 0.31, 0.31, 0), steel(0.12, 0.86, 0.014, 0.25, 0.31, 0, 0x767b81), steel(0.1, 0.2, 0.11, 0.13, 0.585, 0, 0x6d6257)]);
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
