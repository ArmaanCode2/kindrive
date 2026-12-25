// The lights you see (P7): a glow at every lamp, headlight and tail light, and the pools of light on the road in front
// of (and behind) other cars. Two draws in all, additive, however many there are. A glow turns to the camera, is
// brightest seen from the front, never gets smaller than about a pixel far away, and grows in fog.
import * as THREE from 'three';
import { WORLD } from './worldShading';

const MAX_GLOWS = 1100;
const MAX_POOLS = 190;
const GLOW_FLOATS = 10;
const POOL_FLOATS = 16;

const GLOW_VERTEX = /* glsl */`
attribute vec4 glow; // place, size in metres
attribute vec4 tint; // colour, share visible from every side
attribute vec2 facing; // direction it shines, x and z
uniform float uHaze;
uniform float uPixel;
uniform float fogNear, fogFar;
varying vec2 vAt;
varying vec3 vTint;
void main() {
	vec4 mv = viewMatrix * vec4( glow.xyz, 1.0 );
	float far = -mv.z;
	vec3 toCam = normalize( cameraPosition - glow.xyz );
	float front = mix( smoothstep( -0.05, 0.75, dot( toCam.xz, facing ) ), 1.0, tint.w );
	float size = glow.w * ( 1.0 + 1.5 * uHaze );
	float least = far * uPixel;
	float shown = max( size, least );
	vTint = tint.rgb * front * ( size / shown ) * ( size / shown ) * ( 1.0 - 0.85 * smoothstep( fogNear, fogFar * 1.25, far ) );
	vAt = position.xy;
	mv.xy += position.xy * shown;
	// In front of the bodywork it sits on: only in depth, or it would slide off its lamp on the screen.
	vec4 at = projectionMatrix * mv, nearer = projectionMatrix * vec4( mv.xy, mv.z + min( 0.5, far * 0.1 ), 1.0 );
	at.z = nearer.z / nearer.w * at.w;
	gl_Position = far > 0.2 && front > 0.001 ? at : vec4( 2.0, 2.0, 2.0, 1.0 );
}`;
const GLOW_FRAGMENT = /* glsl */`
varying vec2 vAt;
varying vec3 vTint;
void main() {
	float r = length( vAt );
	if ( r > 1.0 ) discard;
	float k = 1.0 - r, strong = max( vTint.r, max( vTint.g, vTint.b ) );
	// The middle of a strong light is white-hot, whatever its colour: so a brake light is told from a tail light.
	gl_FragColor = vec4( vTint * ( 0.2 * k * k * k * k + 0.05 * k * k + 1.6 * smoothstep( 0.24, 0.07, r ) ) + vec3( 0.9 * strong * smoothstep( 1.4, 4.0, strong ) * smoothstep( 0.2, 0.05, r ) ), 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;

const POOL_FRAGMENT = /* glsl */`
uniform float fogNear, fogFar;
varying vec2 vAt; // across -1..1, along 0..1
varying vec3 vPool;
varying float vFar;
void main() {
	float along = smoothstep( 0.0, 0.18, vAt.y ) * ( 1.0 - vAt.y ) * ( 1.0 - vAt.y );
	float wide = mix( 0.4, 1.0, vAt.y ), across = max( 1.0 - vAt.x * vAt.x / ( wide * wide ), 0.0 );
	gl_FragColor = vec4( vPool * ( along * across * across * ( 1.0 - smoothstep( fogNear, fogFar, vFar ) ) ), 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;
const POOL_VERTEX = /* glsl */`
varying vec2 vAt;
varying vec3 vPool;
varying float vFar;
void main() {
	vAt = vec2( position.x * 2.0, position.z );
	vPool = instanceColor;
	vec4 mv = modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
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
      vertexShader: POOL_VERTEX, fragmentShader: POOL_FRAGMENT, uniforms: this.uniforms, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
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

  /** A light at (x, y, z), `size` metres across its halo, shining toward (dx, dz); `around` 1: seen from every side. */
  add(x: number, y: number, z: number, size: number, r: number, g: number, b: number, dx: number, dz: number, around = 0): void {
    if (this.n >= MAX_GLOWS) return;
    const a = this.data.array as Float32Array, o = this.n++ * GLOW_FLOATS;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = size;
    a[o + 4] = r; a[o + 5] = g; a[o + 6] = b; a[o + 7] = around;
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
