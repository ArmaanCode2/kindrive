// What really stands round the car the camera is with, small, for its paint, chrome and glass to mirror (High): trees, houses,
// rock, bridges, signs, the wall and the rail, other cars. Six square pictures round the place of the car, the faces of a cube.
//
// - Only what stands there is drawn, over nothing at all, and how much of a pixel it covers goes with it. The sky, its clouds and
//   the road stay what the shader makes of them (kdAround in worldShading.ts): they are sharp, and tuned by eye.
// - Everything has a layer of its own, and the plants and cars simple stand-ins of their own: the ones that are seen would be
//   too many triangles for a picture as small as this.
// - Every face knows the place it was drawn from. The shader looks from there to where the ray meets the rail, the wall or the
//   woods beside the road, so a face that is some pictures old still shows everything where it is now.
// The file is loaded when High wants it.
import * as THREE from 'three';
import type { TrafficRenderer } from '../traffic/trafficRenderer';
import { CHUNK } from '../world/chunkGeometry';
import type { ChunkManager } from '../world/chunks';
import { TUFT } from '../world/planting';
import { ROAD } from '../world/road';
import { trafficCar, LOOKS } from './carModel';
import type { PlayerCarView } from './playerCarView';
import { playerCar, playerWheel } from './playerModels';
import { LIVE_LAYER } from './scene';
import { moving, showInstances } from './uploads';
import { LIVE, ROAD_LINE_GLSL, WORLD } from './worldShading';

/** The faces in the order of the graphics card, as it wants to have them: where each looks, and what is up in it. The one that looks down is never drawn: there is nothing but road. */
const FACES: readonly (readonly [readonly [number, number, number], readonly [number, number, number]])[] = [
  [[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]],
];
/** Whose turn it is, one after the other: beside the road everything passes quickly, ahead and behind it hardly moves, and overhead there is seldom anything. */
const TURNS: readonly number[] = [0, 1, 4, 0, 1, 5, 0, 1, 2];
const DRAWN = 5, DOWN = 3;
/** Within so many pictures the plants of a new piece of the road are there. */
const PLANTS_COME = 20;
/** The place it is drawn from is so far over the middle of the car's body, metres. */
const UP = 0.35;
/** Plants are drawn up to here; over the last part of the way they grow out of the ground. The list is made anew after so many metres. */
const PLANTS_SEEN = 170, PLANTS_GROW = 60, CHOOSE_EVERY = 6, MOST_PLANTS = 420;
/** To the side land is drawn that begins within so many metres along the road, and above us what stands this near: what is further off is hardly seen there, and every piece of it is a draw of its own. */
const LAND_BESIDE = 300, LAND_ABOVE = 30;
/** Other cars are drawn up to here, so many of one kind at most, and none that is as near as this: that is the car itself. */
const CARS_SEEN = 70, MOST_CARS = 10, ITSELF = 1.2;
/** A car on either side hides the wall or the rail from ours if it is no further before or behind it than this. */
const BESIDE = 12;
/** Further than this in one picture nobody drives: it is another place. */
const CUT = 12;
/** Milliseconds in which it comes and goes. */
const FADE = 600;

/** What there is to be seen in it. */
export interface AroundCar {
  scene: THREE.Scene;
  chunks: ChunkManager;
  traffic: TrafficRenderer;
  /** Friends' cars by their slot. */
  friends: readonly (PlayerCarView | null)[];
  /** Bridges, signs and gates. */
  built: readonly THREE.Object3D[];
  sea: THREE.Object3D;
}

/** The road is not in the picture, and through the hole it leaves one would see the sea far below: a lid of nothing lies on it there, so long to either end, metres. */
const LID = 80;
function lid(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2 * ROAD.outerEdge, 2 * LID, 1, 20).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { kdRoadAt: WORLD.kdRoadAt, kdRoadFrom: WORLD.kdRoadFrom, at: { value: new THREE.Vector3() } }, side: THREE.DoubleSide, blending: THREE.NoBlending,
    vertexShader: `${ROAD_LINE_GLSL}uniform vec3 at;\nvoid main() { float z = at.z + position.z; gl_Position = projectionMatrix * viewMatrix * vec4( kdRoadX( z ) + position.x, at.y + at.x * position.z, z, 1.0 ); }`,
    fragmentShader: 'void main() { gl_FragColor = vec4( 0.0 ); }',
  }));
  m.frustumCulled = m.matrixAutoUpdate = m.visible = false;
  m.userData.warm = true;
  m.layers.set(LIVE_LAYER);
  return m;
}

/** One friend's car, simple: it lies where the real one does. */
interface StandIn { body: THREE.InstancedMesh; wheels: THREE.InstancedMesh }

export class LiveMirror {
  /** How many faces are drawn in a picture (0.5: one in every second); the more, the fresher they are. */
  perPicture = 1;
  private owed = 0;
  /** What there is of the scene that is in it, and its lights: nothing else is looked at when a face is drawn. */
  private readonly list: THREE.Object3D[] = [];
  private target: THREE.WebGLCubeRenderTarget | null = null;
  private readonly camera = new THREE.PerspectiveCamera(90, 1, 0.4, 600);
  private readonly turns = FACES.map(([to, up]) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), new THREE.Vector3(...to), new THREE.Vector3(...up))));
  private readonly plants: { from: readonly THREE.InstancedMesh[]; mesh: THREE.InstancedMesh }[] = [];
  private readonly cars: { from: readonly THREE.InstancedMesh[]; mesh: THREE.InstancedMesh; reach: number; wide: number }[] = [];
  private readonly friends: (StandIn | null)[] = [];
  /** Where each of the cars shown stands from here, x y z, by kind. */
  private readonly near: Float32Array;
  /** How far before or behind us the nearest car on either side ends. */
  private readonly beside = [0, 0];
  private readonly houses: THREE.InstancedMesh;
  /** Land, by pieces; and all of whatever else is built. */
  private readonly land: THREE.Object3D[] = [];
  private readonly built: THREE.Object3D[];
  private readonly lid = lid();
  private readonly mid = new THREE.Vector3(0, -1e6, 0);
  private readonly p = new THREE.Vector3();
  private originZ = 0;
  private on = false;
  private last = 0;
  private chosenAt = Number.NaN;
  /** How often pieces of the road had been built when it was looked at last, and in how many pictures the list of plants is made once more for that. */
  private pieces = -1;
  private again = 0;
  private turn = 0;
  /** Faces to be drawn yet before it may be shown. */
  private missing = DRAWN;
  private strength = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly around: AroundCar) {
    const { scene, chunks, traffic } = around, shown = chunks.shown;
    this.camera.layers.set(LIVE_LAYER);
    // (Land, and what is built in tunnels and on high bridges, by what they are made of.)
    for (const o of scene.children) {
      const kind = ((o as THREE.Mesh).material as THREE.Material | undefined)?.userData?.kind as string | undefined;
      if (kind === 'decor' || kind === 'works') this.land.push(o);
    }
    this.built = [...around.built, around.sea];
    scene.add(this.lid);
    for (const o of this.built) o.layers.enable(LIVE_LAYER);
    shown.lamps.layers.enable(LIVE_LAYER);
    this.houses = shown.houses;
    // Plants by their simplest shape. (Tufts of grass are too small to be seen.)
    shown.plants.forEach((levels, kind) => {
      if (kind === TUFT) return;
      const last = levels[levels.length - 1];
      this.plants.push({ from: levels, mesh: this.standIn(last.geometry, last.material as THREE.Material, MOST_PLANTS) });
    });
    const bodies = traffic.bodies as readonly THREE.InstancedMesh[];
    for (const look of LOOKS) {
      const car = trafficCar(look), shapes = [car.near, car.far, car.close];
      this.cars.push({ from: bodies.filter((b) => shapes.includes(b.geometry)), mesh: this.standIn(car.far, bodies[0].material as THREE.Material, MOST_CARS), reach: car.length / 2 + 0.5, wide: car.width / 2 });
    }
    this.near = new Float32Array(this.cars.length * MOST_CARS * 3);
    for (const o of scene.children) if ((o as THREE.Light).isLight) this.list.push(o);
    for (const o of [this.lid, ...this.land, ...this.built, shown.lamps, this.houses]) {
      let top: THREE.Object3D = o;
      while (top.parent && top.parent !== scene) top = top.parent;
      if (!this.list.includes(top)) this.list.push(top);
    }
  }

  private standIn(shape: THREE.BufferGeometry, material: THREE.Material, most: number): THREE.InstancedMesh {
    const im = new THREE.InstancedMesh(shape, material, most);
    im.setColorAt(0, WHITE);
    im.count = 0;
    im.visible = im.matrixAutoUpdate = im.frustumCulled = false;
    im.receiveShadow = true;
    im.layers.set(LIVE_LAYER);
    this.around.scene.add(moving(im));
    this.list.push(im);
    return im;
  }

  /** Wanted or not (the quality level and the setting for reflections). It goes by degrees, and then its memory goes back. */
  setOn(on: boolean): void { this.on = on; }

  private release(): void {
    this.target?.dispose();
    this.target = null;
    WORLD.kdLive.value = null;
  }

  /**
   * Draw what is due round the car at `pos` (the middle of its body). `share` 0..1: how much of it is wanted; `now` in ms; `far`: how far one sees; `roadY`: the height of the road there, `slope`: how it rises along +z.
   * Before the picture of the world, when everything has its place in it.
   */
  update(pos: THREE.Vector3, originZ: number, roadY: number, slope: number, share: number, now: number, far: number): void {
    const u = WORLD, step = Math.min(1, Math.max(0, now - this.last) / FADE), to = this.on ? share : 0;
    this.last = now;
    if (to <= 0 && this.strength <= 0) { if (this.target && !this.on) this.release(); u.kdLiveMid.value.w = 0; this.mid.y = -1e6; return; }
    // (The origin moves by whole kilometres: then every place does.)
    if (originZ !== this.originZ) {
      const moved = originZ - this.originZ;
      this.originZ = originZ;
      this.mid.z -= moved;
      for (const from of u.kdLiveFrom.value) from.z -= moved;
      this.chosenAt = Number.NaN;
    }
    this.p.copy(pos);
    this.p.y += UP;
    const cut = this.p.distanceToSquared(this.mid) > CUT * CUT;
    this.mid.copy(this.p);
    if (this.on) { // (while it goes the last one will do)
      this.target ??= new THREE.WebGLCubeRenderTarget(LIVE.size, {
        type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.LinearSRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, stencilBuffer: false,
      });
      this.choosePlants();
      this.chooseCars();
      u.kdLiveRoad.value = roadY;
      this.lid.material.uniforms.at.value.set(slope, roadY, this.p.z);
      this.lid.visible = this.around.sea.visible;
      // (While nobody sees it there is no hurry; at another place all of it is wanted at once.)
      if (cut) this.missing = DRAWN;
      this.owed = Math.min(2, this.owed + this.perPicture);
      const many = this.missing > 0 && this.strength > 0 ? DRAWN : Math.floor(this.owed);
      if (many > 0) { this.owed = 0; this.draw(this.target, many, far); }
      u.kdLive.value = this.target.texture;
    }
    u.kdLiveFrom.value[DOWN].copy(this.p); // (nothing is in that one, from wherever it is seen)
    if (this.missing > 0) return;
    this.strength += Math.min(step, Math.max(-step, to - this.strength));
    u.kdLiveMid.value.set(this.p.x, this.p.y, this.p.z, this.strength);
  }

  private draw(t: THREE.WebGLCubeRenderTarget, many: number, far: number): void {
    const r = this.renderer, { scene } = this.around, c = this.camera, u = WORLD;
    const before = r.getRenderTarget(), shadows = r.shadowMap.autoUpdate, background = scene.background, clear = r.getClearAlpha(), lit = u.kdAirLit.value, beads = u.kdBeads.value, water = beads.x, wet = u.kdMirrorOn.value;
    r.shadowMap.autoUpdate = false;
    scene.background = null;
    r.setClearAlpha(0);
    scene.matrixWorldAutoUpdate = false;
    for (const o of this.land) o.updateMatrixWorld();
    for (const o of this.built) o.updateMatrixWorld();
    u.kdLive.value = null; // (what is being drawn cannot be read; the cars in it mirror what cars always did)
    u.kdLiveMid.value.w = u.kdAirLit.value = u.kdMirrorOn.value = beads.x = 0;
    if (c.far !== far) { c.far = far; c.updateProjectionMatrix(); }
    c.position.copy(this.p);
    const all = scene.children;
    scene.children = this.list;
    try {
      for (let i = 0; i < many; i++) {
        const face = this.missing > 0 ? EVERY[DRAWN - this.missing--] : TURNS[this.turn = (this.turn + 1) % TURNS.length];
        t.texture.generateMipmaps = i === many - 1; // (once for all)
        this.inFace(face);
        c.quaternion.copy(this.turns[face]);
        r.setRenderTarget(t, face);
        r.render(scene, c);
        u.kdLiveFrom.value[face].copy(this.p);
      }
    } finally { scene.children = all; }
    t.texture.generateMipmaps = true;
    this.lid.visible = false;
    for (const { mesh } of this.cars) mesh.visible = false;
    for (const s of this.friends) if (s) s.body.visible = s.wheels.visible = false;
    scene.matrixWorldAutoUpdate = true;
    scene.background = background;
    r.setClearAlpha(clear);
    r.setRenderTarget(before);
    r.shadowMap.autoUpdate = shadows;
    u.kdAirLit.value = lit;
    u.kdMirrorOn.value = wet;
    beads.x = water;
  }

  /** The plants near by, into the lists of their kinds. */
  private choosePlants(): void {
    const { x, z } = this.p, built = this.houses.instanceMatrix.version;
    // (Another piece of the road, or another road with the next run: its plants come after its houses.)
    if (built !== this.pieces) { this.pieces = built; this.again = PLANTS_COME; this.chosenAt = Number.NaN; } else if (this.again > 0 && --this.again === 0) this.chosenAt = Number.NaN;
    if (Math.abs(z - this.chosenAt) < CHOOSE_EVERY) return;
    this.chosenAt = z;
    for (const { from, mesh } of this.plants) {
      const to = mesh.instanceMatrix.array, tint = mesh.instanceColor!.array;
      let n = 0;
      for (const im of from) {
        const at = im.instanceMatrix.array, color = im.instanceColor!.array;
        for (let i = 0; i < im.count && n < MOST_PLANTS; i++) {
          const o = i * 16, dx = at[o + 12] - x, dz = at[o + 14] - z, d = dx * dx + dz * dz;
          if (d > PLANTS_SEEN * PLANTS_SEEN) continue;
          const k = Math.min(1, (PLANTS_SEEN - Math.sqrt(d)) / PLANTS_GROW), q = n * 16;
          for (let j = 0; j < 12; j++) to[q + j] = at[o + j] * k;
          for (let j = 12; j < 16; j++) to[q + j] = at[o + j];
          for (let j = 0; j < 3; j++) tint[n * 3 + j] = color[i * 3 + j];
          n++;
        }
      }
      showInstances(mesh, n);
    }
    // (Where there is no town, there is nothing to draw of it.)
    const at = this.houses.instanceMatrix.array;
    let town = false;
    for (let i = 0; i < this.houses.count && !town; i++) town = at[i * 16 + 5] !== 0 && Math.abs(at[i * 16 + 14] - z) < 300;
    if (town) this.houses.layers.enable(LIVE_LAYER); else this.houses.layers.disable(LIVE_LAYER);
  }

  /** The other cars near by: where they are now. */
  private chooseCars(): void {
    const { x, y, z } = this.p, { friends } = this.around;
    for (const n of WORLD.kdLiveNext.value) n.z = -1;
    this.beside[0] = this.beside[1] = BESIDE;
    for (let k = 0; k < this.cars.length; k++) {
      const { from, mesh, reach, wide } = this.cars[k], to = mesh.instanceMatrix.array, tint = mesh.instanceColor!.array;
      let n = 0;
      for (const im of from) {
        if (!im.visible) continue;
        const at = im.instanceMatrix.array, color = im.instanceColor!.array;
        for (let i = 0; i < im.count && n < MOST_CARS; i++) {
          const o = i * 16, dx = at[o + 12] - x, dz = at[o + 14] - z, d = dx * dx + dz * dz;
          if (d > CARS_SEEN * CARS_SEEN) continue;
          for (let j = 0; j < 16; j++) to[n * 16 + j] = at[o + j];
          for (let j = 0; j < 3; j++) tint[n * 3 + j] = color[i * 3 + j];
          const q = (k * MOST_CARS + n) * 3;
          this.near[q] = dx; this.near[q + 1] = at[o + 13] + 0.8 - y; this.near[q + 2] = dz;
          this.stands(dx, dz, wide, reach - 0.5);
          n++;
        }
      }
      showInstances(mesh, n);
    }
    for (let slot = 0; slot < friends.length; slot++) {
      const view = friends[slot], there = view !== null && view.seen && view.root.visible, d = there ? view.bodyPos.distanceToSquared(this.mid) : 0;
      if (!there || d < ITSELF * ITSELF || d > CARS_SEEN * CARS_SEEN) { const s = this.friends[slot]; if (s) s.body.count = s.wheels.count = 0; continue; }
      this.stands(view.bodyPos.x - x, view.bodyPos.z - z, 0.92, 2.2);
      this.friend(slot, view);
    }
  }

  /** A car there, this far to the side and ahead: if none stands nearer on that side, it is the one that hides the wall or the rail from us. */
  private stands(dx: number, dz: number, wide: number, long: number): void {
    const side = dx > 0 ? 0 : 1, past = Math.abs(dz) - long;
    if (Math.abs(dx) < 2 || past > this.beside[side]) return;
    this.beside[side] = past;
    WORLD.kdLiveNext.value[side].set(this.p.x + dx - (side === 0 ? wide : - wide), this.p.z + dz, long);
  }

  private friend(slot: number, view: PlayerCarView): void {
    const [body, wheels] = view.root.children as THREE.InstancedMesh[];
    let s = this.friends[slot];
    if (!s) {
      s = this.friends[slot] = { body: this.standIn(body.geometry, body.material as THREE.Material, 1), wheels: this.standIn(wheels.geometry, wheels.material as THREE.Material, 1) };
      for (const [mine, its] of [[s.body, body], [s.wheels, wheels]]) { mine.instanceMatrix = its.instanceMatrix; mine.instanceColor = its.instanceColor; }
    }
    view.root.updateMatrixWorld();
    s.body.geometry = playerCar(view.carId, 3).body;
    s.wheels.geometry = playerWheel(view.carId, 3);
    s.body.material = body.material;
    s.wheels.material = wheels.material;
    s.body.matrixWorld.copy(body.matrixWorld);
    s.wheels.matrixWorld.copy(wheels.matrixWorld);
    s.body.count = 1;
    s.wheels.count = 4;
  }

  /** Only the land and the cars that this face sees are drawn in it: every piece of the one and every kind of the other is a draw of its own. */
  private inFace(face: number): void {
    const [a] = FACES[face], { near } = this;
    for (const o of this.land) {
      const from = o.matrixWorld.elements[14] - this.p.z, to = from + CHUNK.length;
      if (a[2] > 0 ? to > 0 : a[2] < 0 ? from < 0 : Math.max(from, - to) < (a[0] !== 0 ? LAND_BESIDE : LAND_ABOVE)) o.layers.enable(LIVE_LAYER); else o.layers.disable(LIVE_LAYER);
    }
    for (let k = 0; k < this.cars.length; k++) {
      const { mesh, reach } = this.cars[k];
      let seen = false;
      for (let i = 0; i < mesh.count && !seen; i++) { const q = (k * MOST_CARS + i) * 3; seen = sees(a, near[q], near[q + 1], near[q + 2], reach); }
      mesh.visible = seen;
    }
    for (let slot = 0; slot < this.friends.length; slot++) {
      const s = this.friends[slot];
      if (!s) continue;
      const e = s.body.matrixWorld.elements;
      s.body.visible = s.wheels.visible = s.body.count > 0 && sees(a, e[12] - this.p.x, e[13] + 0.6 - this.p.y, e[14] - this.p.z, 2.8);
    }
  }
}

const WHITE = new THREE.Color(1, 1, 1);
const EVERY: readonly number[] = [0, 1, 4, 5, 2];

/** Whether a thing at (x, y, z) from here, that reaches so far round its middle, comes into the face that looks along `a`. */
export function sees(a: readonly number[], x: number, y: number, z: number, reach: number): boolean {
  const ahead = a[0] * x + a[1] * y + a[2] * z + 1.42 * reach;
  return ahead > 0 && (a[0] !== 0 || Math.abs(x) < ahead) && (a[1] !== 0 || Math.abs(y) < ahead) && (a[2] !== 0 || Math.abs(z) < ahead);
}
