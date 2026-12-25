// Falling rain (P7): thin streaks in a box that travels with the camera, one draw. Each drop's place is worked out in
// the vertex shader from a fixed random seed and the time, so nothing is updated per frame but a few numbers. A streak
// points along the drop's speed as seen from the moving camera: standing still it falls, at speed it flies at you.
import * as THREE from 'three';
import { Rng } from '../core/prng';
import { TUBE_GLSL } from './worksGlsl';
import { BURNS_GLSL, ROAD_LINE_GLSL, WORLD } from './worldShading';

/** Most streaks ever drawn (High, in a downpour). */
export const MAX_DROPS = 3600;

const VERTEX = /* glsl */`
uniform vec3 kdSkyLow, kdLampColor, kdHeadPos, kdHeadDir;
uniform float kdHead, kdTime, uShown, uPixel, kdRoadY;
uniform vec3 uCentre, uDrift;
${ROAD_LINE_GLSL}${BURNS_GLSL}${TUBE_GLSL}
attribute vec4 seed;
varying float vAcross;
varying vec4 vColor;
const vec3 BOX = vec3( 34.0, 15.0, 40.0 );
void main() {
	vec3 fall = vec3( 0.7, -9.2 - 2.0 * seed.w, 0.0 );
	vec3 p = uCentre + mod( seed.xyz * BOX + fall * kdTime - uCentre, BOX ) - 0.5 * BOX;
	vec3 streak = ( fall - uDrift ) * 0.034;
	vec3 toCam = cameraPosition - p;
	float far = length( toCam );
	vec3 side = normalize( cross( streak, toCam ) );
	float width = max( 0.006, far * uPixel );
	vec3 at = p + streak * position.y + side * ( position.x * width );
	vAcross = position.x;
	// Light on the drop: sky, street lamps, and the beam of the headlights, which makes it sparkle.
	float off = abs( abs( p.x - kdRoadX( p.z ) ) - 2.1 );
	float lz = abs( mod( p.z, 50.0 ) - 25.0 ), drop = max( 9.8 - ( p.y - kdRoadY ), 0.6 );
	float lamp = drop * inversesqrt( drop * drop + off * off * 0.5 + lz * lz * 0.6 );
	vec3 v = p - kdHeadPos; float d = length( v );
	float beam = smoothstep( 0.86, 0.99, dot( v / d, kdHeadDir ) ) / ( 1.0 + d * d * 0.006 );
	vec3 light = kdSkyLow * 1.35 + kdLampColor * ( 0.55 * kdBurnsAt( p.z ) * lamp * lamp * lamp ) + vec3( 1.0, 0.95, 0.85 ) * ( kdHead * 0.16 * beam );
	float share = clamp( 0.006 / width, 0.2, 1.0 );
	vColor = vec4( light, 0.8 * share * smoothstep( 1.3, 3.2, far ) * smoothstep( 20.0, 9.0, far ) );
	gl_Position = seed.w * ${MAX_DROPS.toFixed(1)} < uShown ? projectionMatrix * viewMatrix * vec4( at, 1.0 ) : vec4( 2.0, 2.0, 2.0, 1.0 );
	// None falls in a tunnel.
	if ( kdTubes > 0.0 ) { vec2 in_ = kdDepths( vec2( p.x - kdRoadX( p.z ), p.z ) ); if ( min( in_.x, in_.y ) > 0.0 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); }
}`;
const FRAGMENT = /* glsl */`
varying float vAcross;
varying vec4 vColor;
void main() {
	gl_FragColor = vec4( vColor.rgb, vColor.a * ( 1.0 - vAcross * vAcross ) );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;

export class Rain {
  private readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly uniforms = {
    uCentre: { value: new THREE.Vector3() }, uDrift: { value: new THREE.Vector3() }, uShown: { value: 0 }, uPixel: { value: 0.001 },
  };

  constructor(scene: THREE.Scene) {
    const g = this.geometry, rng = new Rng(77), seeds = new Float32Array(MAX_DROPS * 4);
    for (let i = 0; i < MAX_DROPS; i++) {
      seeds[i * 4] = rng.next(); seeds[i * 4 + 1] = rng.next(); seeds[i * 4 + 2] = rng.next();
      seeds[i * 4 + 3] = i / MAX_DROPS; // in order: the first n are the ones shown
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...WORLD, ...this.uniforms }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.mesh.visible = false;
    this.mesh.userData.warm = true;
    scene.add(this.mesh);
  }

  /** `most`: streaks of the quality level in a downpour; `velocity`: the camera's, m/s; `rows`: pixel rows drawn. */
  update(rain: number, most: number, camera: THREE.PerspectiveCamera, ahead: THREE.Vector3, velocity: THREE.Vector3, rows: number): void {
    const n = Math.round(Math.min(MAX_DROPS, most) * Math.min(1, rain * 1.15));
    this.mesh.visible = n > 0;
    if (n === 0) return;
    this.geometry.instanceCount = n;
    const u = this.uniforms;
    u.uShown.value = n;
    u.uCentre.value.copy(camera.position).addScaledVector(ahead, 11);
    u.uDrift.value.copy(velocity);
    u.uPixel.value = (Math.tan((camera.fov * Math.PI) / 360) * 1.1) / Math.max(1, rows);
  }
}
