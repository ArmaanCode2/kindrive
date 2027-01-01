// The sun's (and the moon's) shadows far beyond the near map, which is 44 m wide (scene.ts, followWithSun): two more maps, drawn after it with three.js's own
// pass. The nearer one takes in some 160 m ahead, with all cars, and is drawn in every picture: a shadow that comes after its car is worse than none. The wide one
// goes on to the end of the land, for what stands still, and is drawn now and then. worldShading.ts (kdFarSun) goes from one to the next.
//
// Neither is the shadow of a light in the scene: each light more is another shader for everything. What throws shadows into them are stand-ins which only
// the sun sees, with the shapes and places of the real things, trees in their simple shape. The near map gets houses, posts and land from here as well: else their shadows would
// end where it begins.
import * as THREE from 'three';
import type { TrafficRenderer } from '../traffic/trafficRenderer';
import type { ChunkManager } from '../world/chunks';
import { CHUNK } from '../world/chunkGeometry';
import type { Road } from '../world/road';
import type { Light } from './atmosphere';
import type { TierName } from './quality';
import { CARS_LAYER, FAR_LAYER, type RenderContext, SHADOW_LAYER, thrownFrom, WIDE_LAYER } from './scene';
import { WORLD } from './worldShading';

/** Half the side of the square each map covers, how far its middle lies ahead of the camera, how far toward the sun things still throw shadows into it, and how far it goes on beyond its middle, metres. */
const NEARER = { half: 90, ahead: 70, before: 460, behind: 260 } as const, WIDE = { half: 320, ahead: 265, before: 700, behind: 700 } as const;
/** Pixels along a side, for each quality level; 0: that map is not drawn. (None on Medium: on a chip without memory of its own one of 1024 pixels took a fifth of all pictures.) */
const SIZES: Record<TierName, readonly [number, number]> = { high: [2048, 2048], mid: [0, 0], low: [0, 0] };
/** The wide map is drawn again when its middle has moved by so many metres (half a second at 110 km/h; or a turn of the head), when the light has turned by so many radians (a second of a run's clock), and after so many pictures. */
const WIDE_MOVED = 16, WIDE_TURNED = 0.0013, WIDE_EVERY = 180;
/** And so many pictures after a new piece of the road has been built: its plants come after its houses. */
const WIDE_BUILT = 20;
/** While the frame rate suffers: the nearer one every so many pictures, without cars, and the wide one when it has moved so much further. */
const SPARED_EVERY = 3, SPARED_WIDE = 2;
/** The sun moves all the time in a run whose clock goes on, and the pixels of a map turn with it, round a place on the land near by that is changed after so many metres. */
const HELD = 60;
/** The highest land, over the road, that throws a shadow on it (what lies far out stands higher, and is not asked), metres. */
const HIGH_LAND = 70;
/** They come in within so many pictures when they are ready. */
const COMES_IN = 40;
/**
 * Houses throw their shadows as if the light came from no lower than this (the sine of it), by being lower in the maps than they are: in the morning and in the evening a whole town would
 * lie in its own shade otherwise, and it is the sun on the road between the houses which makes those hours.
 */
const TOWN_FROM = 0.55;
/** Of land higher over the road than this only so much counts, metres and a share: else a road in the mountains has no sun before noon. */
const RIDGE = { from: 12, of: 0.35 } as const;
/** The road's height every so many metres, from so far behind the camera on: what the land is measured from. (From the road at the camera the hills would grow while it drives down.) */
const HEIGHTS = { step: 50, points: 32, behind: 700 } as const;
/** How steep the light comes down, metres for each metre along the land. */
const steep = (sine: number): number => sine / Math.sqrt(Math.max(1e-4, 1 - sine * sine));

interface Throw { of: THREE.InstancedMesh; as: THREE.InstancedMesh }

/** One map: the light that throws it, and where the shaders have it from. */
class Far {
  readonly sun = new THREE.DirectionalLight();
  drawn = false;
  size = 0;
  /** Middle of the square when it was drawn last (z from the beginning of the road). */
  readonly at = new Float64Array(3);
  /** A place on the land, and where it lies between the map's pixels, metres across and up it. */
  readonly held = new Float64Array(5).fill(Number.NaN);
  constructor(readonly box: { half: number; ahead: number; before: number; behind: number }, layers: readonly number[], private readonly map: { value: THREE.Texture | null }, readonly matrix: { value: THREE.Matrix4 }) {
    const { sun } = this, cam = sun.shadow.camera;
    cam.left = cam.bottom = -box.half; cam.right = cam.top = box.half; cam.near = 1; cam.far = box.before + box.behind;
    cam.updateProjectionMatrix();
    cam.layers.disableAll();
    for (const l of layers) cam.layers.enable(l);
    sun.castShadow = true;
  }

  resize(size: number): void {
    if (size === this.size) return;
    this.size = size;
    const { shadow } = this.sun;
    shadow.map?.depthTexture?.dispose();
    shadow.map?.dispose();
    shadow.map = null;
    this.drawn = false;
    this.held.fill(Number.NaN);
    this.map.value = null;
    if (size === 0) return;
    // (As three.js makes it, but for the numbers of a pixel: depth to the centimetre, and one byte for the colour nobody asks for.)
    const depth = new THREE.DepthTexture(size, size, THREE.UnsignedShortType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    shadow.map = new THREE.WebGLRenderTarget(size, size, { format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: depth });
    shadow.mapSize.set(size, size);
  }

  /** It has just been drawn: from this picture on the shaders have it. */
  show(): void {
    this.drawn = true;
    this.map.value = this.sun.shadow.map!.depthTexture;
    this.matrix.value.copy(this.sun.shadow.matrix);
  }
}

export class FarShadows {
  private readonly nearer = new Far(NEARER, [FAR_LAYER, CARS_LAYER, SHADOW_LAYER], WORLD.kdFarMap, WORLD.kdFarAt);
  private readonly wide = new Far(WIDE, [WIDE_LAYER], WORLD.kdWideMap, WORLD.kdWideAt);
  private readonly maps = [this.nearer, this.wide] as const;
  private readonly one: THREE.Light[] = [];
  private readonly stands: Throw[] = [];
  /** The land and what is built in tunnels and on bridges, one pair for each of the road's chunks. */
  private readonly land: { mesh: THREE.Mesh; works: THREE.Mesh }[];
  private readonly group = new THREE.Group();
  private readonly toSun = new THREE.Vector3(0, 1, 0);
  /** The way the light came when the wide map was drawn. */
  private readonly wideSun = new THREE.Vector3();
  private readonly across = new THREE.Vector3();
  private readonly upward = new THREE.Vector3();
  private readonly shift = new THREE.Matrix4();
  private originZ = Number.NaN;
  private carZ = 0;
  private frames = 0;
  private sinceWide = 0;
  private due = 0;
  private spared = false;
  /** Every shader of the maps has been made: with the first picture there is. At the start of the page that is one that nobody sees (warmCrashEffects); who goes to High by hand later waits for every shader anyway. */
  private warm = false;
  private here = 0;
  /** How high a house is in the maps, as a share of what it is. */
  private readonly lower = { value: 1 };
  private readonly heights = { value: new Float32Array(HEIGHTS.points) };
  private readonly heightsFrom = { value: 0 };
  /** Where those begin, metres from the beginning of the road, and which road it is (there is one Road, and a new run gives it another seed). */
  private measured = Number.NaN;
  private seed = Number.NaN;
  /** How often pieces of the road had been built when it was looked at last. */
  private built = -1;
  private readonly houses: THREE.InstancedMesh;

  /** `standing`: whatever else throws a shadow of its own there (bridges, gantries). */
  constructor(private readonly ctx: RenderContext, private readonly chunks: ChunkManager, traffic: TrafficRenderer, standing: readonly THREE.Mesh[]) {
    const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    // (Materials of their own: with three's one for all it would look up the shader again at each change from many of a thing to a single one.)
    const many = new THREE.MeshDepthMaterial({ colorWrite: false }), single = new THREE.MeshDepthMaterial({ colorWrite: false }), cars = new THREE.MeshDepthMaterial({ colorWrite: false });
    const town = new THREE.MeshDepthMaterial({ colorWrite: false });
    town.onBeforeCompile = (shader) => {
      shader.uniforms.kdLower = this.lower;
      // (Every second box stands on the roof of the one before: it goes before it would stand in the air.)
      shader.vertexShader = `uniform float kdLower;\n${shader.vertexShader}`.replace('#include <project_vertex>', '\tif ( gl_InstanceID % 2 == 0 ) transformed.y *= kdLower; else transformed *= smoothstep( 0.85, 1.0, kdLower );\n#include <project_vertex>');
    };
    const hills = new THREE.MeshDepthMaterial({ colorWrite: false });
    hills.onBeforeCompile = (shader) => {
      shader.uniforms.kdHeights = this.heights; shader.uniforms.kdHeightsFrom = this.heightsFrom;
      shader.vertexShader = `uniform float kdHeights[ ${HEIGHTS.points} ], kdHeightsFrom;\n${shader.vertexShader}`.replace('#include <project_vertex>', /* glsl */`
	float kdAlong = clamp( ( modelMatrix[ 3 ].z + transformed.z - kdHeightsFrom ) * ${(1 / HEIGHTS.step).toFixed(4)}, 0.0, ${(HEIGHTS.points - 1.001).toFixed(3)} );
	int kdAt = int( kdAlong );
	transformed.y -= ${(1 - RIDGE.of).toFixed(2)} * max( transformed.y - mix( kdHeights[ kdAt ], kdHeights[ kdAt + 1 ], kdAlong - float( kdAt ) ) - ${RIDGE.from.toFixed(1)}, 0.0 );
#include <project_vertex>`);
    };
    const both = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, shadowSide: THREE.DoubleSide });
    const add = <T extends THREE.Mesh>(mesh: T, depth: THREE.Material, layers: readonly number[]): T => {
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.customDepthMaterial = depth;
      mesh.layers.disableAll();
      for (const l of layers) mesh.layers.enable(l);
      this.group.add(mesh);
      return mesh;
    };
    const stand = (of: THREE.InstancedMesh, shape: THREE.BufferGeometry, layers: readonly number[], material = unseen, depth = many): void => {
      const as = new THREE.InstancedMesh(shape, material, 0);
      as.instanceMatrix = of.instanceMatrix;
      this.stands.push({ of, as: add(as, depth, layers) });
    };
    const { plants, houses, lamps } = chunks.shown;
    for (const [kind, levels] of plants.entries()) {
      if (kind === GRASS) continue;
      const last = levels.length - 1, simple = levels[Math.min(1, last)].geometry, far = levels[last].geometry, low = LOW.includes(kind);
      for (const [level, of] of levels.entries()) {
        if (level < 2 && (low || simple === far)) stand(of, simple, low ? [FAR_LAYER] : [FAR_LAYER, WIDE_LAYER]);
        else { if (level < 2) stand(of, simple, [FAR_LAYER]); stand(of, far, [WIDE_LAYER]); }
      }
    }
    this.houses = houses;
    stand(houses, houses.geometry, [SHADOW_LAYER, FAR_LAYER, WIDE_LAYER], unseen, town);
    stand(lamps, lamps.geometry, [SHADOW_LAYER, FAR_LAYER]);
    for (const lods of traffic.looks) for (const of of lods) stand(of, lods[1].geometry, [CARS_LAYER], both, cars);
    this.land = chunks.land.map((c) => ({ mesh: add(new THREE.Mesh(c.decorMesh.geometry, unseen), hills, []), works: add(new THREE.Mesh(c.worksMesh.geometry, unseen), single, []) }));
    for (const m of standing) if (m.castShadow) { m.layers.enable(FAR_LAYER); m.layers.enable(WIDE_LAYER); }
    this.group.visible = false;
    ctx.scene.add(this.group);
    // Drawn within the first picture of the world, right after the near map: what moves is where it will be seen, and three.js is in the middle of drawing (its shadow pass cannot be called by itself).
    const pass = ctx.renderer.shadowMap, draw = pass.render.bind(pass);
    pass.render = (lights, scene, camera) => {
      const ours = scene === ctx.scene && pass.enabled && pass.autoUpdate && lights.length > 0;
      if (ours) this.follow();
      draw(lights, scene, camera);
      if (ours && (this.due || (!this.warm && this.nearer.size > 0))) this.draw(draw, scene, camera);
    };
  }

  /** The maps of a quality level (none on Low), as far as shadows are on at all. */
  setLevel(name: TierName, shadows: boolean): void {
    const [a, b] = shadows ? SIZES[name] : SIZES.low;
    this.nearer.resize(a);
    this.wide.resize(b);
    this.group.visible = a > 0;
    if (a === 0) { this.here = this.ctx.far = 0; WORLD.kdFarOn.value.x = WORLD.kdFarOn.value.y = WORLD.kdFarCars.value = 0; this.chunks.setSun(null); }
  }

  /**
   * Before a picture: where the maps lie now, and which of them it draws. After applyLight, whose strength of the shadows they share. `camera`: the main one; `carZ`: our car
   * along the road; `spared`: the frame rate suffers.
   */
  update(l: Readonly<Light>, camera: THREE.Camera, look: THREE.Vector3, road: Road, carZ: number, originZ: number, spared: boolean): void {
    this.due = 0;
    // The origin has moved: a map drawn before is as good as ever, seen from the new one.
    if (originZ !== this.originZ && !Number.isNaN(this.originZ)) for (const m of this.maps) if (m.drawn) m.matrix.value.multiply(this.shift.makeTranslation(0, 0, originZ - this.originZ));
    this.originZ = originZ;
    if (this.nearer.size === 0) return;
    const strength = this.ctx.sun.shadow.intensity, far = WORLD.kdFarOn.value;
    if (this.nearer.drawn) this.here = Math.min(1, this.here + 1 / COMES_IN);
    this.ctx.far = this.here; // (also in the picture after another size: else the light would turn for a moment)
    this.spared = spared;
    far.set(this.nearer.drawn ? strength * this.ctx.far : 0, this.wide.drawn ? strength * this.ctx.far : 0, (2 * NEARER.half) / Math.max(1, this.nearer.size), (2 * WIDE.half) / Math.max(1, this.wide.size));
    WORLD.kdFarCars.value = spared ? 0 : 1;
    this.chunks.setSun(thrownFrom(l, this.ctx.far, this.toSun));
    this.lower.value = steep(this.toSun.y) / steep(Math.max(this.toSun.y, TOWN_FROM));
    // (Nobody sees them now. The first time they are drawn all the same: their shaders are made then, and not in the middle of a drive when the sun comes up.)
    if (strength <= 0 && this.nearer.drawn && (this.wide.drawn || this.wide.size === 0)) return;
    this.across.set(0, 1, 0).cross(this.toSun).normalize();
    this.upward.crossVectors(this.toSun, this.across);
    this.carZ = carZ;
    this.measure(road, camera.position.z + originZ);
    const flat = Math.hypot(look.x, look.z), lx = flat > 0.01 ? look.x / flat : 0, lz = flat > 0.01 ? look.z / flat : 1, eye = camera.position, z = eye.z + originZ;
    this.frames++;
    this.sinceWide++;
    if (!spared || this.frames % SPARED_EVERY === 0 || !this.nearer.drawn) { this.due |= 1; this.aim(this.nearer, eye.x + lx * NEARER.ahead, road.elevation(z + lz * NEARER.ahead), z + lz * NEARER.ahead); }
    if (this.wide.size === 0) return;
    const built = this.houses.instanceMatrix.version;
    if (built !== this.built) { this.built = built; this.sinceWide = Math.max(this.sinceWide, WIDE_EVERY - WIDE_BUILT); }
    const wx = eye.x + lx * WIDE.ahead, wz = z + lz * WIDE.ahead, at = this.wide.at, far_ = spared ? SPARED_WIDE : 1;
    if (!this.wide.drawn || this.sinceWide >= WIDE_EVERY || this.toSun.distanceToSquared(this.wideSun) > (far_ * WIDE_TURNED) ** 2 || Math.abs(wx - at[0]) > far_ * WIDE_MOVED || Math.abs(wz - at[2]) > far_ * WIDE_MOVED) { this.due |= 2; this.sinceWide = 0; this.wideSun.copy(this.toSun); this.aim(this.wide, wx, road.elevation(wz), wz); }
  }

  /** The road's height along the way, for the hills beside it. */
  private measure(road: Road, z: number): void {
    const { step, points, behind } = HEIGHTS, from = Math.floor((z - behind) / step) * step;
    this.heightsFrom.value = from - this.originZ;
    if (from === this.measured && road.seed === this.seed) return;
    this.measured = from;
    this.seed = road.seed;
    for (let i = 0; i < points; i++) this.heights.value[i] = road.elevation(from + i * step);
  }

  /** The square of a map round a place, moved by whole pixels (z is from the beginning of the road, not from the floating origin): else its edges would crawl. */
  private aim(m: Far, x: number, y: number, z: number): void {
    const { across, upward, toSun } = this, h = m.held, pixel = (2 * m.box.half) / m.size;
    if (Number.isNaN(h[0])) { h[0] = x; h[1] = y; h[2] = z; h[3] = h[4] = 0; }
    const dx = x - h[0], dy = y - h[1], dz = z - h[2], a = h[3] + dx * across.x + dy * across.y + dz * across.z, b = h[4] + dx * upward.x + dy * upward.y + dz * upward.z, da = Math.round(a / pixel) * pixel - a, db = Math.round(b / pixel) * pixel - b;
    if (Math.abs(dz) + Math.abs(dx) > HELD) { h[0] = x; h[1] = y; h[2] = z; h[3] = -da; h[4] = -db; }
    m.at[0] = x; m.at[1] = y; m.at[2] = z;
    const { sun } = m;
    sun.target.position.set(x + across.x * da + upward.x * db, y + across.y * da + upward.y * db, z + across.z * da + upward.z * db - this.originZ);
    sun.position.copy(sun.target.position).addScaledVector(toSun, m.box.before);
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
  }

  /** The stand-ins stand where the real things do now, just before the first map is drawn. */
  private follow(): void {
    if (!this.group.visible) return;
    for (const { of, as } of this.stands) { as.count = of.count; as.visible = of.visible && of.count > 0; }
    // Of the land only what can throw a shadow into a map: what lies in it, and toward the sun from there.
    const { toSun } = this, reach = (toSun.z / Math.max(0.01, toSun.y)) * HIGH_LAND, before = Math.min(NEARER.before, Math.max(0, reach)), behind = Math.min(NEARER.before, Math.max(0, -reach));
    const car = this.carZ, near = this.nearer.at[2], wide = this.wide.at[2], all = this.chunks.land;
    for (let i = 0; i < all.length; i++) {
      const c = all[i], { mesh, works } = this.land[i];
      mesh.visible = c.active;
      works.visible = c.active && c.worksMesh.visible;
      if (!c.active) continue;
      // (Its ends, as far as its shadow goes.)
      const from = c.z0 - before, to = c.z0 + CHUNK.length + behind;
      let mask = this.wide.size > 0 && to > wide - WIDE.half && from < wide + WIDE.half ? 1 << WIDE_LAYER : 0;
      if (to > near - NEARER.half && from < near + NEARER.half) mask |= 1 << FAR_LAYER;
      if (to > car - 40 && from < car + 40) mask |= 1 << SHADOW_LAYER;
      mesh.layers.mask = works.layers.mask = mask;
      mesh.position.z = works.position.z = c.decorMesh.position.z;
      mesh.updateMatrixWorld(); works.updateMatrixWorld();
    }
  }

  private draw(draw: THREE.WebGLShadowMap['render'], scene: THREE.Scene, camera: THREE.Camera): void {
    const pass = this.ctx.renderer.shadowMap;
    for (const m of this.maps) {
      const due = this.due & (m === this.nearer ? 1 : 2);
      if (!due && (this.warm || m.size === 0)) continue;
      if (m === this.nearer) { const { layers } = m.sun.shadow.camera; if (this.spared) { layers.disable(CARS_LAYER); layers.disable(SHADOW_LAYER); } else { layers.enable(CARS_LAYER); layers.enable(SHADOW_LAYER); } }
      this.one[0] = m.sun;
      pass.autoUpdate = true;
      draw(this.one, scene, camera);
      if (due) m.show();
    }
    this.due = 0;
    this.warm = true;
  }
}

/** Kinds of plants (planting.ts): grass throws no shadow, and what is low none that one sees from afar. */
const GRASS = 3, LOW: readonly number[] = [2, 4];
