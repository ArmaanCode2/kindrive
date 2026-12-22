// The sky dome (P7): gradient, sun or moon, stars and drifting clouds in one shader, one draw. Close to the horizon it
// turns into the fog's colour, so the road ends in the sky without an edge.
import * as THREE from 'three';
import { WORLD } from './worldShading';

const VERTEX = /* glsl */`
varying vec3 vDir;
void main() {
	vDir = position;
	vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
	gl_Position = p.xyww; // at the far plane, whatever the dome's size
}`;

const FRAGMENT = /* glsl */`
uniform vec3 kdSkyTop, kdSkyLow, kdFog, kdSun, kdSunDir;
uniform float kdDisc, kdTime, uCloud, uStars, uHaze;
uniform sampler2D kdNoise;
varying vec3 vDir;
#include <common>
float cover( vec2 p ) { return texture2D( kdNoise, p ).r * 0.62 + texture2D( kdNoise, p * 2.7 + 0.31 ).g * 0.38; }
void main() {
	vec3 d = normalize( vDir );
	float up = clamp( d.y, 0.0, 1.0 ), toSun = max( dot( d, kdSunDir ), 0.0 );
	vec3 c = mix( kdSkyLow, kdSkyTop, sqrt( up ) );
	if ( uStars > 0.0 ) {
		vec3 g = d * 170.0; vec3 cell = floor( g );
		float r = rand( cell.xy + cell.z * 1.7 );
		float s = smoothstep( 0.42, 0.0, length( g - cell - 0.5 ) ) * step( 0.9962, r );
		c += s * uStars * smoothstep( 0.03, 0.3, up ) * ( 0.35 + 90.0 * ( r - 0.9962 ) );
	}
	c += kdSun * kdDisc * ( 0.05 * pow( toSun, 6.0 ) + 0.16 * pow( toSun, 60.0 ) + 9.0 * smoothstep( 0.99935, 0.9997, toSun ) );
	vec4 hills = vec4( 0.0 );
	if ( uCloud > 0.02 && d.y > 0.0 ) {
		vec2 p = d.xz / ( d.y + 0.14 ) * 0.055 + kdTime * vec2( 0.00035, 0.0009 );
		float n = cover( p ), edge = 0.78 - 0.56 * uCloud;
		float thick = smoothstep( edge, edge + 0.24, n );
		float lit = clamp( 0.62 + ( n - cover( p + kdSunDir.xz * 0.014 ) ) * 3.2, 0.0, 1.0 );
		vec3 bright = kdSkyLow * 0.8 + kdSkyTop * 0.25 + kdSun * ( 0.1 + 0.5 * pow( toSun, 8.0 ) * kdDisc );
		vec3 shade = ( kdSkyLow * 0.45 + kdSkyTop * 0.4 ) * ( 1.0 - 0.3 * thick );
		c = mix( c, mix( shade, bright, lit ), thick * 0.92 * smoothstep( 0.0, 0.2, d.y ) );
	}
	c = mix( kdFog, c, smoothstep( 0.0, 0.05 + uHaze, d.y ) );
	// Three ridges of far hills, each paler than the one before it; fog and rain swallow them.
	if ( d.y < 0.11 && uHaze < 0.6 ) {
		float az = atan( d.x, d.z ) / 6.2831853;
		for ( int i = 0; i < 3; i++ ) {
			float k = float( i );
			float ridge = 0.012 + 0.018 * k + ( 0.055 + 0.012 * k ) * ( texture2D( kdNoise, vec2( az * ( 3.0 - 0.0 * k ) + 0.37 * k, 0.21 + 0.31 * k ) ).r - 0.32 ) + 0.006 * texture2D( kdNoise, vec2( az * 9.0, 0.7 + 0.1 * k ) ).b;
			vec3 tone = mix( kdFog, mix( vec3( 0.10, 0.15, 0.13 ) * ( kdFog + kdSun * 0.25 ), kdSkyLow, 0.18 ), ( 0.62 - 0.19 * k ) * ( 1.0 - uHaze * 1.6 ) );
			if ( i == 0 ) hills = vec4( tone, 0.0 );
			float inside = smoothstep( ridge + 0.0012, ridge - 0.0012, d.y );
			hills = i == 0 ? vec4( tone, inside ) : mix( vec4( tone, inside ), hills, hills.a );
			hills.a = max( hills.a, inside );
		}
		c = mix( c, hills.rgb, hills.a );
	}
	gl_FragColor = vec4( c, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;

export class Sky {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = { uCloud: { value: 0 }, uStars: { value: 0 }, uHaze: { value: 0 } };

  constructor() {
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { ...WORLD, ...this.uniforms },
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 14), material);
    // Behind everything, and drawn after it: only pixels nothing else covers are worked out.
    this.mesh.renderOrder = 5;
    this.mesh.frustumCulled = false;
  }

  update(cloud: number, stars: number, fog: number): void {
    this.uniforms.uCloud.value = Math.max(cloud, 0.3); // a clear day has a few small clouds as well
    this.uniforms.uStars.value = stars;
    this.uniforms.uHaze.value = 0.1 + 0.9 * fog;
  }
}
