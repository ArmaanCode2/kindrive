// The lights you see (P7): a glow at every lamp, headlight and tail light, and the pools of light on the road in front
// of (and behind) other cars. Two draws in all, additive, however many there are. A glow turns to the camera, is
// brightest seen from the front, never gets smaller than about a pixel far away, and grows in fog. A pool can be a streak as well: a
// car's tail lights as the asphalt mirrors them, drawn long toward whoever looks.
import * as THREE from 'three';
import { WORLD } from './worldShading';

const MAX_GLOWS = 1100;
/** (Counted in rush hour at night in heavy rain, on High: 83 at the most, streaks among them; seven friends and police cars bring some 40 more.) */
const MAX_POOLS = 280;
const GLOW_FLOATS = 10;
const POOL_FLOATS = 16;

const GLOW_VERTEX = /* glsl */`
attribute vec4 glow; // place, size in metres
attribute vec4 tint; // colour, share visible from every side (2 less: a soft one, that has a middle only far off, and never a white one)
attribute vec2 facing; // direction it shines, x and z
uniform float uHaze;
uniform float uPixel;
uniform float fogNear, fogFar;
varying vec3 vAt;
varying vec4 vTint;
void main() {
	vec4 mv = viewMatrix * vec4( glow.xyz, 1.0 );
	float far = -mv.z;
	vec3 toCam = normalize( cameraPosition - glow.xyz );
	float soft = step( tint.w, -0.5 ), front = mix( smoothstep( -0.05, 0.75, dot( toCam.xz, facing ) ), 1.0, tint.w + 2.0 * soft );
	float size = glow.w * ( 1.0 + 1.5 * uHaze );
	float least = far * uPixel;
	float shown = max( size, least );
	vTint.rgb = tint.rgb * front * ( size / shown ) * ( size / shown ) * ( 1.0 - 0.85 * smoothstep( fogNear, fogFar * 1.25, far ) );
	vTint.a = ( 1.0 - soft ) * smoothstep( 4.0, 14.0, shown / least ); // (a light of a few pixels has no middle: far off a brake light stays red)
	vAt = vec3( position.xy, 1.0 - soft * smoothstep( 6.0, 20.0, shown / least ) );
	mv.xy += position.xy * shown;
	// In front of the bodywork it sits on: only in depth, or it would slide off its lamp on the screen.
	vec4 at = projectionMatrix * mv, nearer = projectionMatrix * vec4( mv.xy, mv.z + min( 0.5, far * 0.1 ), 1.0 );
	at.z = nearer.z / nearer.w * at.w;
	gl_Position = far > 0.2 && front > 0.001 ? at : vec4( 2.0, 2.0, 2.0, 1.0 );
}`;
/** How white-hot the middle of a strong light is; 0: it keeps its colour. */
const HOT = 0.9;
const GLOW_FRAGMENT = /* glsl */`
varying vec3 vAt; // and how much of a middle it has
varying vec4 vTint;
void main() {
	float r = length( vAt.xy );
	if ( r > 1.0 ) discard;
	float k = 1.0 - r, strong = max( vTint.r, max( vTint.g, vTint.b ) );
	// The middle of a strong light is white-hot, whatever its colour: so a brake light is told from a tail light.
	gl_FragColor = vec4( vTint.rgb * ( 0.2 * k * k * k * k + 0.05 * k * k + 1.6 * vAt.z * smoothstep( 0.24, 0.07, r ) ) + vec3( ${HOT.toFixed(2)} * strong * vTint.a * vAt.z * smoothstep( 1.4, 4.0, strong ) * smoothstep( 0.2, 0.05, r ) ), 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;

/** Where in the width of a streak's quad the two lamps are, as a share of half of it. */
const STREAK_AT = 0.62;
const POOL_FRAGMENT = /* glsl */`
uniform float fogNear, fogFar;
uniform sampler2D kdNoise;
varying vec2 vAt; // across -1..1, along 0..1
varying vec2 vGround;
varying vec4 vPool; // and whether it is a streak
varying float vFar;
void main() {
	float light;
	vec2 dx = dFdx( vGround ), dy = dFdy( vGround );
	if ( vPool.w > 0.5 ) {
		// One under each lamp, brightest a third of the way to the eye, and broken by the grain of the asphalt.
		float lobe = ( abs( vAt.x ) - ${STREAK_AT.toFixed(2)} ) / mix( 0.1, 0.26, vAt.y );
		light = smoothstep( 0.0, 0.3, vAt.y ) * ( 1.0 - vAt.y ) * exp( - lobe * lobe ) * ( 0.35 + 1.3 * textureGrad( kdNoise, vGround * vec2( 1.3, 0.3 ), dx * vec2( 1.3, 0.3 ), dy * vec2( 1.3, 0.3 ) ).b );
	} else {
		float along = smoothstep( 0.0, 0.18, vAt.y ) * ( 1.0 - vAt.y ) * ( 1.0 - vAt.y );
		// (White light reaches further on the side of the verge, as that of all low beams: BEAM in worldShading.ts.)
		float wide = mix( 0.4, 1.0, vAt.y ), off = vPool.b > 0.4 * vPool.r ? vAt.x + 0.18 * vAt.y : vAt.x, across = max( 1.0 - off * off / ( wide * wide ), 0.0 ) * smoothstep( 1.0, 0.9, abs( vAt.x ) );
		light = along * across * across;
	}
	gl_FragColor = vec4( vPool.rgb * ( light * ( 1.0 - smoothstep( fogNear, fogFar, vFar ) ) ), 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;
const POOL_VERTEX = /* glsl */`
varying vec2 vAt, vGround;
varying vec4 vPool;
varying float vFar;
void main() {
	vAt = vec2( position.x * 2.0, position.z );
	vPool = vec4( abs( instanceColor ), instanceColor.r < 0.0 ? 1.0 : 0.0 ); // (red below nothing: a streak)
	vec4 at = instanceMatrix * vec4( position, 1.0 ), mv = modelViewMatrix * at;
	vGround = at.xz;
	vFar = -mv.z;
	gl_Position = projectionMatrix * mv;
}`;

export class Glows {
  private readonly glows: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly data: THREE.InstancedInterleavedBuffer;
  private readonly pools: THREE.InstancedMesh;
  private readonly uniforms = {
    uHaze: { value: 0 }, uPixel: { value: 0.0012 }, fogNear: { value: 1 }, fogFar: { value: 100 },
    kdPale: WORLD.kdPale, // (on Low each material makes its own screen colours, tone.ts; else the last pass does)
  };
  private n = 0;
  private nPools = 0;
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();

  constructor(scene: THREE.Scene, layer: number) {
    this.data = new THREE.InstancedInterleavedBuffer(new Float32Array(MAX_GLOWS * GLOW_FLOATS), GLOW_FLOATS);
    this.data.setUsage(THREE.DynamicDrawUsage);
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('glow', new THREE.InterleavedBufferAttribute(this.data, 4, 0));
    g.setAttribute('tint', new THREE.InterleavedBufferAttribute(this.data, 4, 4));
    g.setAttribute('facing', new THREE.InterleavedBufferAttribute(this.data, 2, 8));
    g.instanceCount = 0;
    this.glows = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: GLOW_VERTEX, fragmentShader: GLOW_FRAGMENT, uniforms: this.uniforms, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.glows.frustumCulled = false;
    this.glows.renderOrder = 8;
    this.glows.visible = false;
    this.glows.userData.warm = true;
    this.glows.layers.enable(layer);
    scene.add(this.glows);

    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
    this.pools = new THREE.InstancedMesh(quad, new THREE.ShaderMaterial({
      vertexShader: POOL_VERTEX, fragmentShader: POOL_FRAGMENT, uniforms: { ...this.uniforms, kdNoise: WORLD.kdNoise }, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }), MAX_POOLS);
    this.pools.setColorAt(0, new THREE.Color(0));
    this.pools.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pools.frustumCulled = false;
    this.pools.renderOrder = 2;
    this.pools.count = 0;
    this.pools.visible = false;
    scene.add(this.pools);
  }

  begin(): void {
    this.n = this.nPools = 0;
  }

  /** A light at (x, y, z), `size` metres across its halo, shining toward (dx, dz); `around` 1: seen from every side. `soft`: the lamp itself is drawn by somebody else, close by this is only what shines round it. */
  add(x: number, y: number, z: number, size: number, r: number, g: number, b: number, dx: number, dz: number, around = 0, soft = false): void {
    if (this.n >= MAX_GLOWS) return;
    const a = this.data.array as Float32Array, o = this.n++ * GLOW_FLOATS;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = size;
    a[o + 4] = r; a[o + 5] = g; a[o + 6] = b; a[o + 7] = soft ? around - 2 : around;
    a[o + 8] = dx; a[o + 9] = dz;
  }

  /** Light on the road, from `pos` (road level) `length` metres along the car's +Z (negative: behind it). */
  addPool(pos: THREE.Vector3, rot: THREE.Quaternion, width: number, length: number, r: number, g: number, b: number): void {
    if (this.nPools >= MAX_POOLS) return;
    const i = this.nPools++;
    this.m.compose(pos, rot, this.s.set(length < 0 ? -width : width, 1, length)); // both turned: the quad keeps facing up
    this.m.elements[13] += 0.04;
    this.pools.setMatrixAt(i, this.m);
    const c = this.pools.instanceColor!.array as Float32Array;
    c[i * 3] = r; c[i * 3 + 1] = g; c[i * 3 + 2] = b;
  }

  /** Two lamps `half` metres left and right of the middle, mirrored by the road: from `from` (road level) by (x, y, z) toward the eye. */
  addStreak(from: THREE.Vector3, x: number, y: number, z: number, half: number, r: number, g: number, b: number): void {
    if (this.nPools >= MAX_POOLS) return;
    const i = this.nPools++, flat = Math.hypot(x, z) || 1, wide = (2 * half) / STREAK_AT;
    this.m.set((wide * z) / flat, 0, x, from.x, 0, 1, y, from.y + 0.04, (-wide * x) / flat, 0, z, from.z, 0, 0, 0, 1);
    this.pools.setMatrixAt(i, this.m);
    const c = this.pools.instanceColor!.array as Float32Array;
    c[i * 3] = -Math.max(r, 1e-4); c[i * 3 + 1] = g; c[i * 3 + 2] = b;
  }

  /** `haze`: fog and rain in the air, 0..1. `fog`: the scene's. `rows`: pixel rows the scene is drawn at. */
  end(haze: number, fog: THREE.Fog, rows: number, fovDegrees: number): void {
    const u = this.uniforms;
    u.uHaze.value = haze;
    u.fogNear.value = fog.near;
    u.fogFar.value = fog.far;
    u.uPixel.value = (Math.tan((fovDegrees * Math.PI) / 360) * 2.6) / Math.max(1, rows);
    this.geometry.instanceCount = this.n;
    this.glows.visible = this.n > 0;
    if (this.n > 0) {
      this.data.clearUpdateRanges();
      this.data.addUpdateRange(0, this.n * GLOW_FLOATS);
      this.data.needsUpdate = true;
    }
    this.pools.count = this.nPools;
    this.pools.visible = this.nPools > 0;
    if (this.nPools > 0) {
      this.pools.instanceMatrix.clearUpdateRanges();
      this.pools.instanceMatrix.addUpdateRange(0, this.nPools * POOL_FLOATS);
      this.pools.instanceMatrix.needsUpdate = true;
      this.pools.instanceColor!.clearUpdateRanges();
      this.pools.instanceColor!.addUpdateRange(0, this.nPools * 3);
      this.pools.instanceColor!.needsUpdate = true;
    }
  }

  /** Lights on now (for the overlay and the checks). */
  get count(): number {
    return this.n;
  }

  /** Is anything lit at all? */
  static lit(): boolean {
    return WORLD.kdCarLights.value > 0.01;
  }
}
