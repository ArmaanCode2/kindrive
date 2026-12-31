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
/** The fog that the thickest bank adds on a way as long as `over` (fogOver), and how much clearer the air is between them. */
export const THICK = 100, THIN = 0.6;
/** How much of the light of the cars' lamps hangs in the fog, of the cones under the street lamps and of the own beam; 0: none. And the wisps low over the road, between the wheels; 0: none. */
export const CAR_AIR = 1, CONES = 12, BEAMS = 1.2, WISPS = 0.9;
/** The cone of light under a street lamp in the fog, degrees from the middle to its edge. */
export const CONE_WIDE = 47;
const CONE_EDGE = Math.cos((CONE_WIDE * Math.PI) / 180) ** 2;

export type VolumeLevel = 'off' | 'mid' | 'high';
/** What a quality level has: Low nothing, and neither has a card that draws straight to the canvas. Nor a player who switched shadows off: without them the shaders do not know how to read it (kdInAir). */
export const volumeLevel = (tier: Pick<Tier, 'name' | 'hdr' | 'shadowMapSize'>): VolumeLevel => (!tier.hdr || tier.shadowMapSize === 0 || tier.name === 'low' ? 'off' : tier.name === 'high' ? 'high' : 'mid');
/** Cells across, up and deep; street lamps ahead (each post has two) and lamps of cars that light the air. */
const LEVELS = { mid: { x: 96, y: 54, z: 24, posts: 3, cars: 4 }, high: { x: 160, y: 90, z: 32, posts: 5, cars: 8 } } as const;
const MOST_POSTS = LEVELS.high.posts, MOST_CARS = LEVELS.high.cars;
/** The banks: metres one round of the noise covers for their big and small shapes, how much each counts, how much of the land is free of them, and how fast they get thinner with the height. */
export const BANK = { broad: 170, fine: 45, big: 4.4, small: 3.6, free: 0.3, low: 0.22 } as const;
/** Lamps of cars light the air up to here, metres; numbers kept of each. */
const CARS_SEEN = 120, ONE = 9;

const LIGHT = /* glsl */`
uniform mat4 uTurn, uLens;
uniform vec3 uEye;
#define cameraPosition uEye
uniform vec3 kdLampColor, kdHeadPos, kdHeadDir, kdFog;
uniform float kdHead, kdRoadY;
uniform sampler2D kdNoise;
uniform vec4 uBanks; // how much of the light only they hold, 0..1, how much more fog (for each metre), and how much light is lost on the way (for each metre)
uniform vec4 uBankAt; // how far they have drifted
uniform float uSlope; // of the road before the camera
uniform vec4 uPosts[ ${2 * MOST_POSTS} ];
uniform vec4 uCarAt[ ${MOST_CARS} ];
uniform vec3 uCarLit[ ${MOST_CARS} ];
uniform vec3 uCarWay[ ${MOST_CARS} ];
uniform int uLamps, uCars;
uniform ivec3 uCells;
${AIR_LIGHT}
/**
 * Light of a lamp that shines along \`axis\`, on the way from t0 to t1 along r: a cone of ${CONE_WIDE} degrees to each side, brightest in its middle and down to
 * nothing at its edge. q: from the lamp to the camera; \`soft\`: no finer than the cells can show. The sum along a straight way has an exact answer:
 * first where that way goes into the cone and out of it, then the light between.
 */
float coneBit( vec3 q, vec3 axis, vec3 r, float t0, float t1, float soft ) {
	const float edge = ${CONE_EDGE.toFixed(4)};
	float b = dot( q, r ), c = dot( axis, r ), v = dot( axis, q ) - b * c, u0 = t0 + b, u1 = t1 + b, h = max( dot( q, q ) - b * b, 0.0 ) + soft;
	float a2 = c * c - edge, b2 = v * c, d = b2 * b2 - a2 * ( v * v - edge * h );
	if ( abs( a2 ) < 0.001 ) a2 = 0.001;
	if ( a2 < 0.0 ) {
		if ( d <= 0.0 ) return 0.0;
		d = sqrt( d );
		u0 = max( u0, ( d - b2 ) / a2 ); u1 = min( u1, ( - d - b2 ) / a2 );
		if ( v + c * 0.5 * ( u0 + u1 ) <= 0.0 ) return 0.0; // (the same cone the other way up)
	} else {
		d = sqrt( max( d, 0.0 ) );
		if ( c > 0.0 ) u0 = max( u0, ( d - b2 ) / a2 ); else u1 = min( u1, ( - d - b2 ) / a2 );
	}
	if ( u1 <= u0 ) return 0.0;
	vec2 u = vec2( u0, u1 ), s = inversesqrt( u * u + h ), s3 = s * s * s;
	vec2 sum = v * v * v * u * ( s3 + 2.0 * s / h ) / ( 3.0 * h ) - v * v * c * s3 + v * c * c * u * u * u * s3 / h + c * c * c * ( h * s3 / 3.0 - s ) - edge * ( v * u * s / h - c * s );
	return max( sum.y - sum.x, 0.0 );
}
/** How far the way from t0 to t1 lies in a beam, times what falls off with the distance from its lamp. */
float beamBit( vec3 q, vec3 axis, vec3 r, float t0, float t1, float soft ) {
	float b = dot( q, r ), h = sqrt( max( dot( q, q ) - b * b, 0.0 ) + soft );
	vec3 u = normalize( q + r * clamp( - b, t0 + 0.3 * ( t1 - t0 ), t0 + 0.7 * ( t1 - t0 ) ) );
	float lit = smoothstep( 0.88, 0.995, dot( u, axis ) ) * smoothstep( 0.085, 0.015, u.y - axis.y );
	return lit > 0.0 ? lit * ( atan( ( t1 + b ) / h ) - atan( ( t0 + b ) / h ) ) / h : 0.0;
}
/** The banks at p: how much of one there is, 0..1 without its height, and how high above the road p is. The wisps between the wheels are their smallest shapes. */
vec3 bank( vec3 p, float wide ) {
	float up = max( p.y - kdRoadY - uSlope * ( p.z - cameraPosition.z ), 0.0 );
	vec2 q = vec2( p.x + 0.8 * p.y, p.z - 1.7 * p.y );
	float a = textureLod( kdNoise, q * ${(1 / BANK.broad).toFixed(6)} + uBankAt.xy, log2( max( wide * ${(NOISE_SIZE / BANK.broad).toFixed(4)}, 1.0 ) ) ).r - 0.502;
	float b = textureLod( kdNoise, q.yx * ${(1 / BANK.fine).toFixed(6)} + uBankAt.zw, log2( max( wide * ${(NOISE_SIZE / BANK.fine).toFixed(4)}, 1.0 ) ) ).g - 0.515;
	return vec3( clamp( a * ${BANK.big.toFixed(2)} + b * ${BANK.small.toFixed(2)} - ${BANK.free.toFixed(2)}, 0.0, 1.0 ), up, up < 2.0 ? ${WISPS.toFixed(2)} * smoothstep( 0.02, 0.16, b + 0.3 * a ) * exp( - 2.6 * up ) : 0.0 );
}
void main() {
	ivec2 at = ivec2( gl_FragCoord.xy ), tile = at / uCells.xy, cell = at - tile * uCells.xy;
	int k = tile.y * ${VOLUME.columns} + tile.x;
	vec4 way = uLens * vec4( ( vec2( cell ) + 0.5 ) / vec2( uCells.xy ) * 2.0 - 1.0, 0.5, 1.0 );
	vec3 r = normalize( ( uTurn * vec4( way.xyz / way.w, 0.0 ) ).xyz );
	float t0 = kdDepthOf( float( k ), float( uCells.z ) ), t1 = kdDepthOf( float( k + 1 ), float( uCells.z ) ), mid = 0.5 * ( t0 + t1 ), wide = t1 - t0;
	vec3 body = uBanks.y > 0.0 ? bank( cameraPosition + r * mid, wide ) : vec3( 0.0 );
	float more = max( body.x * exp( - body.y * ${BANK.low.toFixed(2)} ), body.z ), thick = more * uBanks.y;
	if ( k == uCells.z - 1 ) t1 = 1000.0; // (the sky has all of it)
	vec3 sum = vec3( 0.0 );
	float cellWide = mid * 0.012, soft = cellWide * cellWide;
	if ( kdAirLit > 0.0 ) {
		float lamps = 0.0;
		for ( int i = 0; i < uLamps; i ++ ) if ( uPosts[ i ].w > 0.0 ) lamps += uPosts[ i ].w * coneBit( cameraPosition - uPosts[ i ].xyz, vec3( 0.0, -1.0, 0.0 ), r, t0, t1, 1.6 + soft );
		sum = kdLampColor * ( ${CONES.toFixed(2)} * lamps ) + vec3( 1.0, 0.94, 0.82 ) * ( kdHead * kdBeamSeen * ${BEAMS.toFixed(2)} * beamBit( cameraPosition - kdHeadPos, kdHeadDir, r, t0, t1, 0.12 + soft ) );
		if ( kdBeacons > 0.0 ) sum += ( kdBeaconAir( r, t1 ) - kdBeaconAir( r, t0 ) ) * 0.07;
		sum *= kdAirLit;
	}
	for ( int i = 0; i < uCars; i ++ ) {
		vec3 q = cameraPosition - uCarAt[ i ].xyz;
		if ( uCarAt[ i ].w > 0.5 ) sum += uCarLit[ i ] * beamBit( q, uCarWay[ i ], r, t0, t1, 0.12 + soft );
		else { // (a tail lamp dyes the fog close by only)
			float b = dot( q, r ), h = max( dot( q, q ) - b * b, 0.0 ) + 0.6 + soft;
			vec2 u = vec2( t0, t1 ) + b;
			u *= inversesqrt( u * u + h ) / h;
			sum += uCarLit[ i ] * ( u.y - u.x );
		}
	}
	// What the lamps light is the fog that is there: much in a bank, little between two. (Higher up, too: there the banks are seen by it only.)
	float held = mix( 1.0, 0.55 + 2.2 * max( body.x * exp( - 0.05 * body.y ), 0.7 * body.z ), uBanks.x );
	// The sky shines on the banks from above.
	gl_FragColor = vec4( sum * ( held * exp( - uBanks.z * mid ) ) + kdFog * ( thick * wide * ( 0.12 + 0.3 * smoothstep( 0.0, 5.0, body.y ) ) * exp( - uBanks.y * 0.3 * mid ) ), thick * wide );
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

/** Haze under clouds: by day nobody sees a bank or a beam in so little fog, and the volume is not drawn. */
const HAZE = 0.14;

export class AirVolume {
  private level: VolumeLevel = 'off';
  /** How much of the lights of cars is seen in the air, 0..1. */
  private lampsShow = 1;
  /** Its pictures, the light of each cell and the sum; High has both sizes. */
  private readonly drawnIn: Partial<Record<'mid' | 'high', { cells: THREE.WebGLRenderTarget; sum: THREE.WebGLRenderTarget }>> = {};
  /** By day there are no lamps to show finely: High then does with the cells of Medium. */
  private size: 'mid' | 'high' = 'mid';
  /** Null: not tried yet. False: this browser or card cannot draw into such a picture, and the fog stays as it is on Low. */
  private works: boolean | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly mesh = new THREE.Mesh(fullscreenTriangle());
  private readonly uniforms = {
    uTurn: { value: new THREE.Matrix4() }, uLens: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() }, uCells: { value: new THREE.Vector3() },
    uBanks: { value: new THREE.Vector4() }, uBankAt: { value: new THREE.Vector4() }, uLamps: { value: 0 }, uCars: { value: 0 },
    uPosts: { value: Array.from({ length: 2 * MOST_POSTS }, () => new THREE.Vector4()) },
    uCarAt: { value: Array.from({ length: MOST_CARS }, () => new THREE.Vector4()) }, uCarLit: { value: Array.from({ length: MOST_CARS }, () => new THREE.Vector3()) }, uCarWay: { value: Array.from({ length: MOST_CARS }, () => new THREE.Vector3()) }, uSlope: { value: 0 },
    tCells: { value: null as THREE.Texture | null },
  };
  private readonly light = flat(LIGHT, { ...WORLD, ...this.uniforms });
  private readonly adding = flat(SUM, { tCells: this.uniforms.tCells, uCells: this.uniforms.uCells });
  /** Lamps of cars of this picture, the strongest first, one more than are drawn: place, colour, strength, the way it shines (of a tail lamp: nothing). */
  private readonly found = new Float64Array((MOST_CARS + 1) * ONE);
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
   * drives through the same banks at the same place; `originZ`: the floating origin; `over`: what the fog's distances are a share of (fogOver); `slope`: how much the road rises before the camera, for each metre.
   */
  begin(fog: number, lit: number, seed: number, seconds: number, originZ: number, over: number, slope = 0): void {
    this.many = 0;
    this.on = AIR_VOLUME > 0 && this.level !== 'off' && this.works !== false && (fog > HAZE || lit > 0);
    if (!this.on) return;
    this.size = this.level === 'high' && lit > 0 ? 'high' : 'mid';
    const u = this.uniforms, z = originZ - 0.35 * seconds, x = 0.6 * seconds, own = (seed >>> 0) % 4096;
    const some = Math.min(1, Math.max(0, (fog - HAZE) / 0.12)), much = BANKS * Math.min(1, fog) ** 1.5 * some; // (it comes from nothing, so that nobody sees it switched on)
    this.lampsShow = lit > 0 ? 1 : some;
    u.uBanks.value.set(Math.min(1, much), (THICK * much) / over, (0.8 * fog * fog) / over, 0);
    WORLD.kdVolumeThin.value = THIN * much;
    const round = (v: number): number => v - Math.floor(v);
    u.uBankAt.value.set(round(x / BANK.broad + own * 0.0173), round(z / BANK.broad + own * 0.0311), round(z / BANK.fine + own * 0.0457), round((x * 1.4) / BANK.fine + own * 0.0229));
    u.uLamps.value = 0;
    u.uSlope.value = slope;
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

  /** A lamp of a car, `far` metres from the camera, with this light in the air before it: a headlight shines along (dx, dz), a tail lamp (neither) dyes the fog round it. */
  add(x: number, y: number, z: number, far: number, r: number, g: number, b: number, dx = 0, dz = 0): void {
    if (!this.on || far > CARS_SEEN || this.level === 'off') return;
    const near = 1 - far / CARS_SEEN, k = CAR_AIR * near * near * (3 - 2 * near), much = (this.lampsShow * k * (r + g + b) * (dx === 0 && dz === 0 ? 12 : 1)) / (6 + far), // (a brake lamp before any headlight)
      f = this.found, most = LEVELS[this.level].cars + 1;
    if (much <= 0) return;
    let i = Math.min(this.many, most);
    while (i > 0 && f[(i - 1) * ONE + 6] < much) i--;
    if (i >= most) return;
    if (this.many < most) this.many++;
    f.copyWithin((i + 1) * ONE, i * ONE, (this.many - 1) * ONE);
    const o = i * ONE;
    f[o] = x; f[o + 1] = y; f[o + 2] = z; f[o + 3] = r * k * this.lampsShow; f[o + 4] = g * k * this.lampsShow; f[o + 5] = b * k * this.lampsShow; f[o + 6] = much; f[o + 7] = dx; f[o + 8] = dz;
  }

  /** Draw it, for the pictures of this camera drawn until end(): `width` and `height` in pixels. */
  render(camera: THREE.PerspectiveCamera, width: number, height: number): void {
    if (!this.on || this.level === 'off') return;
    const { x, y, z } = LEVELS[this.size], { cars } = LEVELS[this.level], u = this.uniforms, r = this.renderer, to = this.drawnIn[this.size] ?? this.allocate(this.size);
    if (!to) { this.on = false; return; }
    u.uCells.value.set(x, y, z);
    // The weakest that finds no room any more is taken off all others: none appears or goes out at once.
    const f = this.found, n = Math.min(this.many, cars), rest = this.many > cars ? f[cars * ONE + 6] : 0;
    for (let i = 0; i < n; i++) {
      const o = i * ONE, k = 1 - rest / f[o + 6], beam = f[o + 7] !== 0 || f[o + 8] !== 0;
      u.uCarAt.value[i].set(f[o], f[o + 1], f[o + 2], beam ? 1 : 0);
      u.uCarWay.value[i].set(f[o + 7], beam ? -0.04 : 0, f[o + 8]);
      u.uCarLit.value[i].set(f[o + 3] * k, f[o + 4] * k, f[o + 5] * k);
    }
    u.uCars.value = n;
    camera.updateMatrixWorld();
    u.uLens.value.copy(camera.projectionMatrixInverse);
    u.uTurn.value.copy(camera.matrixWorld);
    u.uEye.value.setFromMatrixPosition(camera.matrixWorld);
    const target = r.getRenderTarget(), auto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    this.draw(this.light, to.cells);
    u.tCells.value = to.cells.texture;
    this.draw(this.adding, to.sum);
    r.setRenderTarget(target);
    r.shadowMap.autoUpdate = auto;
    WORLD.kdVolume.value = to.sum.texture;
    WORLD.kdVolumeAt.value.set(1 / Math.max(1, width), 1 / Math.max(1, height), 0.5 / x, 0.5 / y);
    WORLD.kdVolumeDeep.value = z;
  }

  /** Pictures drawn from now on are not of that camera: mirrors, the cockpit. */
  end(): void { WORLD.kdVolumeDeep.value = 0; }

  /** Compile its shaders at load, not when the fog comes. */
  warm(camera: THREE.PerspectiveCamera): void {
    if (this.level === 'off') return;
    for (const size of this.level === 'high' ? ['high', 'mid'] as const : ['mid'] as const) {
      this.on = this.works !== false;
      this.size = size;
      this.render(camera, 1, 1);
      this.end();
    }
    this.on = false;
  }

  private draw(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget): void {
    this.mesh.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.camera);
  }

  private allocate(size: 'mid' | 'high'): { cells: THREE.WebGLRenderTarget; sum: THREE.WebGLRenderTarget } | null {
    const r = this.renderer, gl = r.getContext(), { x, y, z } = LEVELS[size];
    if (this.works === null) this.works = r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float');
    if (!this.works) return null;
    const make = (filter: THREE.MagnificationTextureFilter) => new THREE.WebGLRenderTarget(x * VOLUME.columns, (y * z) / VOLUME.columns, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.LinearSRGBColorSpace, minFilter: filter as THREE.MinificationTextureFilter, magFilter: filter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
    const made = (this.drawnIn[size] = { cells: make(THREE.NearestFilter), sum: make(THREE.LinearFilter) }), target = r.getRenderTarget();
    // (A driver may say that it can and still not do it: then nobody shall see a black fog.)
    r.setRenderTarget(made.sum);
    this.works = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    r.setRenderTarget(target);
    if (this.works) return made;
    this.release();
    return null;
  }

  private release(): void {
    for (const size of ['mid', 'high'] as const) { this.drawnIn[size]?.cells.dispose(); this.drawnIn[size]?.sum.dispose(); delete this.drawnIn[size]; }
    WORLD.kdVolume.value = this.uniforms.tCells.value = null;
    this.end();
  }
}
