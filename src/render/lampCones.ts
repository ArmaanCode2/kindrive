// The light a street lamp throws into clear night air: a faint cone under the nearest lamps ahead, one draw for all of them. In rain
// and fog Medium and High work the light in the air out exactly instead (kdAirLight); Low has only these, stronger then.
import * as THREE from 'three';
import { LAMP, WORLD } from './worldShading';

/** Two lamps on each of so many posts. */
const POSTS = 3;

const VERTEX = /* glsl */`
attribute vec4 cone; // the lamp, and how strong it is
uniform vec3 kdLampColor;
varying vec2 vAt; // across -1..1, down 0..1
varying vec3 vLit;
void main() {
	vec3 to = cameraPosition - cone.xyz;
	// It turns to the camera round the vertical, as every cone looks the same from all sides.
	vec3 across = normalize( vec3( to.z, 0.0, - to.x ) );
	vAt = vec2( position.x, - position.y );
	vLit = kdLampColor * cone.w;
	gl_Position = projectionMatrix * viewMatrix * vec4( cone.xyz + across * ( position.x * mix( 0.2, 3.6, vAt.y ) ) - vec3( 0.0, vAt.y * ${(LAMP.height - 0.2).toFixed(1)}, 0.0 ), 1.0 );
}`;
const FRAGMENT = /* glsl */`
varying vec2 vAt;
varying vec3 vLit;
void main() {
	float edge = 1.0 - vAt.x * vAt.x, down = 1.0 - vAt.y;
	gl_FragColor = vec4( vLit * ( edge * edge * ( 0.25 + 0.75 * down * down ) * down ), 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;

export class LampCones {
  private readonly mesh: THREE.Mesh;
  private readonly data = new THREE.InstancedBufferAttribute(new Float32Array(POSTS * 2 * 4), 4);
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private n = 0;

  constructor(scene: THREE.Scene) {
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, -1, -1, 0, 1, -1, 0, 1, 0, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('cone', this.data.setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { kdLampColor: WORLD.kdLampColor }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.visible = false;
    this.mesh.userData.warm = true;
    scene.add(this.mesh);
  }

  begin(): void { this.n = 0; }

  /** A lamp at (x, y, z), `far` metres from the camera: one right over it is not drawn, the next ones come in by degrees. */
  add(x: number, y: number, z: number, far: number, strength: number): void {
    const s = strength * Math.min(1, Math.max(0, (far - 14) / 16)) * Math.min(1, Math.max(0, (POSTS * LAMP.spacing - 4 - far) / 40));
    if (s <= 0.002 || this.n >= POSTS * 2) return;
    this.data.setXYZW(this.n++, x, y, z, s);
  }

  end(): void {
    this.geometry.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    this.data.needsUpdate = this.n > 0;
  }
}
