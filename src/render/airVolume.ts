// Fog with a body: banks that lie on the road, drift and thin out, and hold the light of street lamps, headlights and tail
// lights. The air before the camera is cut into cells, some across the picture and many deep, thin ones near by and thick
// ones far away. Once a picture a small shader works out what light each cell sends to the eye and how much thicker than
// usual the fog in it is; a second one adds up all cells from the camera to each depth. Every material then reads the sum at
// its own distance (kdInAir, worldShading.ts). No depth picture is needed, and nothing is carried over from the picture
// before, so nothing trails behind when the camera turns.
// How much light a lamp leaves on the way through a cell is worked out exactly, not tried at one point of it: a lamp passed
// at 200 km/h does not flicker. The cells of all depths lie side by side in one picture, as WebGL cannot draw into a block.
import * as THREE from 'three';
import type { Road } from '../world/road';
import { lampOff } from '../world/lamps';
import { inTunnel } from '../world/works';
import { FULLSCREEN_VERTEX, fullscreenTriangle } from './fullscreen';
import { NOISE_SIZE } from './noise';
import type { Tier } from './quality';
import { AIR_LIGHT, LAMP, VOLUME, WORLD } from './worldShading';

/** The whole of it: 0 leaves the fog as it was before (and as Low has it). */
export const AIR_VOLUME = 1;
/** How much thicker and thinner than usual the banks are; 0: the same everywhere. */
export const BANKS = 1;
/** The fog that the thickest bank adds on a way as long as the draw distance, and how much clearer the air is between them. */
export const THICK = 100, THIN = 0.3;
/** How much of the light of the cars' lamps hangs in the fog; 0: none. */
export const CAR_AIR = 1;

export type VolumeLevel = 'off' | 'mid' | 'high';
/** What a quality level has: Low nothing, and neither has a card that draws straight to the canvas. */
export const volumeLevel = (tier: Pick<Tier, 'name' | 'hdr'>): VolumeLevel => (!tier.hdr || tier.name === 'low' ? 'off' : tier.name === 'high' ? 'high' : 'mid');
/** Cells across, up and deep; street lamps ahead (each post has two) and lamps of cars that light the air. */
const LEVELS = { mid: { x: 96, y: 54, z: 24, posts: 3, cars: 4 }, high: { x: 160, y: 90, z: 32, posts: 5, cars: 8 } } as const;
const MOST_POSTS = LEVELS.high.posts, MOST_CARS = LEVELS.high.cars;
/** The banks: metres one round of the noise covers for their big and small shapes, how much each counts, how much of the land is free of them, and how fast they get thinner with the height. */
export const BANK = { broad: 170, fine: 45, big: 4.4, small: 3.6, free: 0.3, low: 0.22 } as const;
/** Lamps of cars light the air up to here, metres. */
const CARS_SEEN = 120;

const LIGHT = /* glsl */`
uniform mat4 uTurn, uLens;
uniform vec3 uEye;
#define cameraPosition uEye
uniform vec3 kdLampColor, kdHeadPos, kdHeadDir, kdFog;
uniform float kdHead, kdRoadY;
uniform sampler2D kdNoise;
uniform vec4 uBanks; // how much more light and how much more fog they hold (for each metre), and how much light is lost on the way (for each metre)
uniform vec4 uBankAt; // how far they have drifted
uniform vec4 uPosts[ ${2 * MOST_POSTS} ];
uniform vec4 uCarAt[ ${MOST_CARS} ];
uniform vec3 uCarLit[ ${MOST_CARS} ];
uniform int uLamps, uCars;
uniform ivec3 uCells;
${AIR_LIGHT}
/** Light of a street lamp that shines down, on the way from t0 to t1 along r. \`soft\`: no finer than the cells can show. */
float lampBit( vec4 lamp, vec3 r, float t0, float t1, float soft ) {
	vec3 q = cameraPosition - lamp.xyz;
	if ( q.y > 0.0 ) { if ( r.y > -0.0001 ) return 0.0; t0 = max( t0, - q.y / r.y ); }
	else if ( r.y > 0.0001 ) t1 = min( t1, - q.y / r.y );
	if ( t1 <= t0 || lamp.w <= 0.0 ) return 0.0;
	float b = dot( q, r ), h = dot( q, q ) - b * b + soft, v = q.y - b * r.y, u0 = t0 + b, u1 = t1 + b;
	return lamp.w * max( ( r.y - v * u1 / h ) * inversesqrt( u1 * u1 + h ) - ( r.y - v * u0 / h ) * inversesqrt( u0 * u0 + h ), 0.0 );
}
/** How much of a bank of fog there is at p, 0..1. They lie low, and end some metres above the road. */
float bank( vec3 p, float wide ) {
	vec2 q = vec2( p.x + 0.8 * p.y, p.z - 1.7 * p.y );
	float a = textureLod( kdNoise, q * ${(1 / BANK.broad).toFixed(6)} + uBankAt.xy, log2( max( wide * ${(NOISE_SIZE / BANK.broad).toFixed(4)}, 1.0 ) ) ).r - 0.502;
	float b = textureLod( kdNoise, q.yx * ${(1 / BANK.fine).toFixed(6)} + uBankAt.zw, log2( max( wide * ${(NOISE_SIZE / BANK.fine).toFixed(4)}, 1.0 ) ) ).g - 0.515;
	return clamp( a * ${BANK.big.toFixed(2)} + b * ${BANK.small.toFixed(2)} - ${BANK.free.toFixed(2)}, 0.0, 1.0 ) * exp( - max( p.y - kdRoadY, 0.0 ) * ${BANK.low.toFixed(2)} );
}
void main() {
	ivec2 at = ivec2( gl_FragCoord.xy ), tile = at / uCells.xy, cell = at - tile * uCells.xy;
	int k = tile.y * ${VOLUME.columns} + tile.x;
	vec4 way = uLens * vec4( ( vec2( cell ) + 0.5 ) / vec2( uCells.xy ) * 2.0 - 1.0, 0.5, 1.0 );
	vec3 r = normalize( ( uTurn * vec4( way.xyz / way.w, 0.0 ) ).xyz );
	float t0 = kdDepthOf( float( k ), float( uCells.z ) ), t1 = kdDepthOf( float( k + 1 ), float( uCells.z ) ), mid = 0.5 * ( t0 + t1 ), wide = t1 - t0;
	float more = uBanks.y > 0.0 ? bank( cameraPosition + r * mid, wide ) : 0.0;
	if ( k == uCells.z - 1 ) t1 = 1000.0; // (the sky has all of it)
	vec3 sum = vec3( 0.0 );
	float cellWide = mid * 0.012;
	if ( kdAirLit > 0.0 ) {
		float lamps = 0.0, soft = 1.6 + cellWide * cellWide;
		for ( int i = 0; i < uLamps; i ++ ) lamps += lampBit( uPosts[ i ], r, t0, t1, soft );
		// The own headlights: how much of their cone the cell lies in, times what falls off with the distance from them.
		vec3 q = kdHeadPos - cameraPosition;
		float b = dot( q, r ), off = max( sqrt( max( dot( q, q ) - b * b, 0.0 ) ), 0.35 );
		vec3 u = normalize( r * mid - q );
		float beam = smoothstep( 0.86, 0.995, dot( u, kdHeadDir ) ) * smoothstep( 0.16, -0.02, u.y - kdHeadDir.y );
		if ( beam > 0.0 ) beam *= ( atan( ( t1 - b ) / off ) - atan( ( t0 - b ) / off ) ) / off;
		sum = kdLampColor * lamps + vec3( 1.0, 0.94, 0.82 ) * ( kdHead * 0.16 * beam );
		if ( kdBeacons > 0.0 ) sum += ( kdBeaconAir( r, t1 ) - kdBeaconAir( r, t0 ) ) * 0.07;
		sum *= kdAirLit;
	}
	for ( int i = 0; i < uCars; i ++ ) {
		vec3 q = uCarAt[ i ].xyz - cameraPosition;
		float b = dot( q, r ), h = sqrt( max( dot( q, q ) - b * b, 0.0 ) + 0.25 + cellWide * cellWide );
		sum += uCarLit[ i ] * ( ( atan( ( t1 - b ) / h ) - atan( ( t0 - b ) / h ) ) / h );
	}
	sum += kdFog * ( more * wide * uBanks.y * ( 0.12 + 0.3 * smoothstep( 0.0, 5.0, cameraPosition.y + r.y * mid - kdRoadY ) ) * exp( - uBanks.y * 0.3 * mid ) ); // (the sky shines on them from above)
	gl_FragColor = vec4( max( sum, 0.0 ) * ( ( 1.0 + more * uBanks.x ) * exp( - uBanks.z * mid ) ), more * wide * uBanks.y );
}`;

const SUM = /* glsl */`
uniform sampler2D tCells;
uniform ivec3 uCells;
void main() {
	ivec2 at = ivec2( gl_FragCoord.xy ), tile = at / uCells.xy, cell = at - tile * uCells.xy;
	int k = tile.y * ${VOLUME.columns} + tile.x;
	vec4 sum = vec4( 0.0 );
	for ( int i = 0; i <= k; i ++ ) sum += texelFetch( tCells, cell + ivec2( i % ${VOLUME.columns}, i / ${VOLUME.columns} ) * uCells.xy, 0 );
	gl_FragColor = sum;
}`;

const flat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
});

export class AirVolume {
  private level: VolumeLevel = 'off';
  private cells: THREE.WebGLRenderTarget | null = null;
  private sum: THREE.WebGLRenderTarget | null = null;
  /** Null: not tried yet. False: this browser or card cannot draw into such a picture, and the fog stays as it is on Low. */
  private works: boolean | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly mesh = new THREE.Mesh(fullscreenTriangle());
  private readonly uniforms = {
    uTurn: { value: new THREE.Matrix4() }, uLens: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() }, uCells: { value: new THREE.Vector3() },
    uBanks: { value: new THREE.Vector4() }, uBankAt: { value: new THREE.Vector4() }, uLamps: { value: 0 }, uCars: { value: 0 },
    uPosts: { value: Array.from({ length: 2 * MOST_POSTS }, () => new THREE.Vector4()) },
    uCarAt: { value: Array.from({ length: MOST_CARS }, () => new THREE.Vector4()) }, uCarLit: { value: Array.from({ length: MOST_CARS }, () => new THREE.Vector3()) },
    tCells: { value: null as THREE.Texture | null },
  };
  private readonly light = flat(LIGHT, { ...WORLD, ...this.uniforms });
  private readonly adding = flat(SUM, { tCells: this.uniforms.tCells, uCells: this.uniforms.uCells });
  /** Lamps of cars of this picture, the strongest first, one more than are drawn: place, colour, strength. */
  private readonly found = new Float64Array((MOST_CARS + 1) * 7);
  private many = 0;
  private readonly pt = { x: 0, y: 0, z: 0 };

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  setLevel(level: VolumeLevel): void {
    if (level === this.level) return;
    this.level = level;
    this.release();
  }

  /** Whether the next picture has it: somewhere to draw it, and something in the air. */
  private on = false;
  get shown(): boolean { return this.on; }

  /**
   * The air of the next picture. `fog` 0..1: how much of a foggy day it is; `lit`: WORLD.kdAirLit; `seed`: the road's, `seconds`: the run's, so that everybody
   * drives through the same banks at the same place; `originZ`: the floating origin.
   */
  begin(fog: number, lit: number, seed: number, seconds: number, originZ: number, drawDistance: number): void {
    this.many = 0;
    this.on = AIR_VOLUME > 0 && this.level !== 'off' && this.works !== false && (fog > 0.02 || lit > 0);
    if (!this.on) return;
    const u = this.uniforms, z = originZ - 0.35 * seconds, x = 0.6 * seconds, own = (seed >>> 0) % 4096;
    const much = BANKS * Math.min(1, fog) ** 1.5;
    u.uBanks.value.set(1.4 * much, (THICK * much) / drawDistance, (0.8 * fog * fog) / drawDistance, 0);
    WORLD.kdVolumeThin.value = THIN * much;
    const round = (v: number): number => v - Math.floor(v);
    u.uBankAt.value.set(round(x / BANK.broad + own * 0.0173), round(z / BANK.broad + own * 0.0311), round(z / BANK.fine + own * 0.0457), round((x * 1.4) / BANK.fine + own * 0.0229));
    u.uLamps.value = 0;
  }

  /** The street lamps that light the air: from a little behind the camera on, the way it looks (`way` 1: ahead). Each comes in and goes out by degrees. */
  lamps(road: Road, camZ: number, way: number, originZ: number): void {
    if (!this.on || this.level === 'off') return;
    const { posts } = LEVELS[this.level], u = this.uniforms, half = LAMP.spacing / 2, first = Math.ceil((camZ * way - 20 - half) / LAMP.spacing) * LAMP.spacing + half;
    for (let i = 0; i < posts; i++) {
      const past = first + i * LAMP.spacing - camZ * way, z = camZ + way * past;
      const lit = lampOff(road.seed, Math.floor(z / LAMP.spacing)) || inTunnel(road.seed, z) ? 0 : Math.min(1, (past + 20) / 12, Math.max(0, ((posts - 1) * LAMP.spacing + 30 - past) / 50));
      for (let side = 0; side < 2; side++) {
        road.pointAt(z, (side * 2 - 1) * LAMP.arm, this.pt);
        u.uPosts.value[2 * i + side].set(this.pt.x, this.pt.y + LAMP.height, z - originZ, lit);
      }
    }
    u.uLamps.value = 2 * posts;
  }

  /** A lamp of a car, `far` metres from the camera, with this light in the air round it. */
  add(x: number, y: number, z: number, far: number, r: number, g: number, b: number): void {
    if (!this.on || far > CARS_SEEN || this.level === 'off') return;
    const near = 1 - far / CARS_SEEN, k = CAR_AIR * near * near * (3 - 2 * near), much = (k * (r + g + b)) / (6 + far), f = this.found, most = LEVELS[this.level].cars + 1;
    if (much <= 0) return;
    let i = Math.min(this.many, most);
    while (i > 0 && f[(i - 1) * 7 + 6] < much) i--;
    if (i >= most) return;
    if (this.many < most) this.many++;
    f.copyWithin((i + 1) * 7, i * 7, (this.many - 1) * 7);
    f[i * 7] = x; f[i * 7 + 1] = y; f[i * 7 + 2] = z; f[i * 7 + 3] = r * k; f[i * 7 + 4] = g * k; f[i * 7 + 5] = b * k; f[i * 7 + 6] = much;
  }

  /** Draw it, for the pictures of this camera drawn until end(): `width` and `height` in pixels. */
  render(camera: THREE.PerspectiveCamera, width: number, height: number): void {
    if (!this.on || this.level === 'off') return;
    const { x, y, z, cars } = LEVELS[this.level], u = this.uniforms, r = this.renderer;
    if (!this.cells || !this.sum) if (!this.allocate(x, y, z)) { this.on = false; return; }
    // The weakest that finds no room any more is taken off all others: none appears or goes out at once.
    const f = this.found, n = Math.min(this.many, cars), rest = this.many > cars ? f[cars * 7 + 6] : 0;
    for (let i = 0; i < n; i++) {
      const o = i * 7, k = 1 - rest / f[o + 6];
      u.uCarAt.value[i].set(f[o], f[o + 1], f[o + 2], 0);
      u.uCarLit.value[i].set(f[o + 3] * k, f[o + 4] * k, f[o + 5] * k);
    }
    u.uCars.value = n;
    camera.updateMatrixWorld();
    u.uLens.value.copy(camera.projectionMatrixInverse);
    u.uTurn.value.copy(camera.matrixWorld);
    u.uEye.value.setFromMatrixPosition(camera.matrixWorld);
    const target = r.getRenderTarget(), auto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    this.draw(this.light, this.cells!);
    u.tCells.value = this.cells!.texture;
    this.draw(this.adding, this.sum!);
    r.setRenderTarget(target);
    r.shadowMap.autoUpdate = auto;
    WORLD.kdVolume.value = this.sum!.texture;
    WORLD.kdVolumeAt.value.set(1 / Math.max(1, width), 1 / Math.max(1, height), 0.5 / x, 0.5 / y);
    WORLD.kdVolumeDeep.value = z;
  }

  /** Pictures drawn from now on are not of that camera: mirrors, the cockpit. */
  end(): void { WORLD.kdVolumeDeep.value = 0; }

  /** Compile its shaders at load, not when the fog comes. */
  warm(camera: THREE.PerspectiveCamera): void {
    if (this.level === 'off') return;
    this.on = this.works !== false;
    this.render(camera, 1, 1);
    this.end();
    this.on = false;
  }

  private draw(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget): void {
    this.mesh.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.camera);
  }

  private allocate(x: number, y: number, z: number): boolean {
    const r = this.renderer, gl = r.getContext();
    if (this.works === null) this.works = r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float');
    if (!this.works) return false;
    const make = (filter: THREE.MagnificationTextureFilter) => new THREE.WebGLRenderTarget(x * VOLUME.columns, (y * z) / VOLUME.columns, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.LinearSRGBColorSpace, minFilter: filter as THREE.MinificationTextureFilter, magFilter: filter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
    this.cells = make(THREE.NearestFilter);
    this.sum = make(THREE.LinearFilter);
    this.uniforms.uCells.value.set(x, y, z);
    // (A driver may say that it can and still not do it: then nobody shall see a black fog.)
    const target = r.getRenderTarget();
    r.setRenderTarget(this.sum);
    this.works = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    r.setRenderTarget(target);
    if (!this.works) this.release();
    return this.works;
  }

  private release(): void {
    this.cells?.dispose();
    this.sum?.dispose();
    this.cells = this.sum = null;
    WORLD.kdVolume.value = this.uniforms.tCells.value = null;
    this.end();
  }
}
