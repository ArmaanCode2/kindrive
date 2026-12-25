// Spray from wet roads and smoke from sliding tyres (P7): soft balls of mist that drift, grow and fade. A fixed pool,
// one draw, nothing allocated per frame; when it is full the oldest puff makes room.
import * as THREE from 'three';
import { BURNS_GLSL, ROAD_LINE_GLSL, WORLD } from './worldShading';

export const MAX_PUFFS = 520;
/** x y z size alpha turn light */
const FLOATS = 7;

const VERTEX = /* glsl */`
uniform vec3 kdLampColor, kdHeadPos, kdHeadDir, uAmbient;
${ROAD_LINE_GLSL}${BURNS_GLSL}
uniform float kdHead, fogNear, fogFar;
attribute vec4 puff;
attribute vec3 look; // alpha, turn, brightness
varying vec2 vUv;
varying vec4 vColor;
void main() {
	vec4 mv = viewMatrix * vec4( puff.xyz, 1.0 );
	float far = -mv.z, c = cos( look.y ), s = sin( look.y );
	mv.xy += mat2( c, s, -s, c ) * position.xy * puff.w;
	vUv = position.xy;
	float lz = abs( mod( puff.z, 50.0 ) - 25.0 ), off = max( abs( puff.x - kdRoadX( puff.z ) ) - 2.1, 0.0 );
	float lamp = 9.0 * inversesqrt( 81.0 + lz * lz * 0.45 + off * off * 0.3 );
	vec3 v = puff.xyz - kdHeadPos; float d = length( v );
	float beam = smoothstep( 0.82, 0.98, dot( v / max( d, 0.1 ), kdHeadDir ) ) / ( 1.0 + d * d * 0.003 );
	vColor.rgb = look.z * ( uAmbient + kdLampColor * ( 0.3 * kdBurnsAt( puff.z ) * lamp * lamp * lamp ) + vec3( 1.0, 0.95, 0.85 ) * ( kdHead * 0.1 * beam ) );
	vColor.a = look.x * ( 1.0 - smoothstep( fogNear, fogFar, far ) ) * smoothstep( 1.5, 7.0, far );
	gl_Position = projectionMatrix * mv;
}`;
const FRAGMENT = /* glsl */`
uniform sampler2D kdNoise;
varying vec2 vUv;
varying vec4 vColor;
void main() {
	float r = length( vUv );
	float n = texture2D( kdNoise, vUv * 0.16 + 0.5 ).r;
	float a = vColor.a * smoothstep( 1.0, 0.25, r + ( 0.5 - n ) * 0.8 );
	if ( a < 0.004 ) discard;
	gl_FragColor = vec4( vColor.rgb, a );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;

export class Puffs {
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly mesh: THREE.Mesh;
  private readonly data: THREE.InstancedInterleavedBuffer;
  private readonly uniforms = { uAmbient: { value: new THREE.Vector3() }, fogNear: { value: 1 }, fogFar: { value: 100 } };
  // Per puff: place, speed, age, life, size at the start and its growth, alpha, turn, brightness.
  private readonly p = new Float32Array(MAX_PUFFS * 14);
  private next = 0;
  /** Puffs of the quality level. */
  private limit = MAX_PUFFS;

  constructor(scene: THREE.Scene) {
    this.data = new THREE.InstancedInterleavedBuffer(new Float32Array(MAX_PUFFS * FLOATS), FLOATS);
    this.data.setUsage(THREE.DynamicDrawUsage);
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('puff', new THREE.InterleavedBufferAttribute(this.data, 4, 0));
    g.setAttribute('look', new THREE.InterleavedBufferAttribute(this.data, 3, 4));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...WORLD, ...this.uniforms }, transparent: true, depthWrite: false,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.visible = false;
    this.mesh.userData.warm = true;
    scene.add(this.mesh);
  }

  setLimit(n: number): void {
    this.limit = Math.min(MAX_PUFFS, n);
    for (let i = this.limit; i < MAX_PUFFS; i++) this.p[i * 14 + 7] = 0;
    if (this.next >= this.limit) this.next = 0;
  }

  /** `life` seconds, from `size` metres growing by `grow` a second. */
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, grow: number, alpha: number, bright: number): void {
    if (this.limit === 0) return;
    const o = this.next * 14, p = this.p;
    this.next = (this.next + 1) % this.limit;
    p[o] = x; p[o + 1] = y; p[o + 2] = z; p[o + 3] = vx; p[o + 4] = vy; p[o + 5] = vz;
    p[o + 6] = 0; p[o + 7] = life; p[o + 8] = size; p[o + 9] = grow; p[o + 10] = alpha; p[o + 11] = Math.random() * 6.28; p[o + 12] = bright; p[o + 13] = Math.random() - 0.5;
  }

  /** Move everything on by `dt`; `drag`: share of the speed lost a second. `ambient`: light on the mist. */
  update(dt: number, r: number, g: number, b: number, fog: THREE.Fog): void {
    const p = this.p, out = this.data.array as Float32Array, keep = Math.exp(-2.6 * dt);
    let n = 0;
    for (let i = 0; i < this.limit; i++) {
      const o = i * 14;
      if (p[o + 6] >= p[o + 7]) continue;
      p[o + 6] += dt;
      const t = p[o + 6] / p[o + 7];
      if (t >= 1) continue;
      p[o] += p[o + 3] * dt; p[o + 1] += p[o + 4] * dt; p[o + 2] += p[o + 5] * dt;
      p[o + 3] *= keep; p[o + 4] *= keep; p[o + 5] *= keep;
      const k = n++ * FLOATS;
      out[k] = p[o]; out[k + 1] = p[o + 1]; out[k + 2] = p[o + 2]; out[k + 3] = p[o + 8] + p[o + 9] * p[o + 6];
      out[k + 4] = p[o + 10] * Math.min(1, t * 8) * (1 - t) * (1 - t); out[k + 5] = p[o + 11] + p[o + 13] * p[o + 6]; out[k + 6] = p[o + 12];
    }
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n === 0) return;
    this.uniforms.uAmbient.value.set(r, g, b);
    this.uniforms.fogNear.value = fog.near;
    this.uniforms.fogFar.value = fog.far;
    this.data.clearUpdateRanges();
    this.data.addUpdateRange(0, n * FLOATS);
    this.data.needsUpdate = true;
  }

  shiftZ(dz: number): void {
    for (let i = 0; i < MAX_PUFFS; i++) this.p[i * 14 + 2] += dz;
  }

  clear(): void {
    for (let i = 0; i < MAX_PUFFS; i++) this.p[i * 14 + 7] = 0;
    this.geometry.instanceCount = 0;
    this.mesh.visible = false;
  }

  get alive(): number {
    return this.geometry.instanceCount;
  }
}
