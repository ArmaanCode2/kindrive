// The sky dome (P7): gradient, sun or moon, stars and drifting clouds in one shader, one draw. Close to the horizon it
// turns into the fog's colour, so the road ends in the sky without an edge.
import * as THREE from 'three';
import { AIR_LIGHT, AIR_READ, SUN_GLOW, WORLD } from './worldShading';

const VERTEX = /* glsl */`
varying vec3 vDir;
void main() {
	vDir = position;
	vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
	gl_Position = p.xyww; // at the far plane, whatever the dome's size
}`;

const FRAGMENT = /* glsl */`
uniform vec3 kdSkyTop, kdSkyLow, kdFog, kdHaze, kdSun, kdSunDir, kdLampColor, kdHeadPos, kdHeadDir;
uniform float kdHead, kdFine;
uniform vec2 kdDrift, kdCloudDir;
uniform float kdDisc, uCloud, uStars, uHaze, uFlash, uStrike;
uniform sampler2D kdNoise;
varying vec3 vDir;
#include <common>
${SUN_GLOW}${AIR_LIGHT}${AIR_READ}
float cover( vec2 p ) { return texture2D( kdNoise, p ).r * 0.62 + texture2D( kdNoise, p * 2.7 + 0.31 ).g * 0.38; }
void main() {
	vec3 d = normalize( vDir );
	float up = clamp( d.y, 0.0, 1.0 ), toSun = max( dot( d, kdSunDir ), 0.0 ), toFire = max( dot( d, kdFireDir ), 0.0 );
	bool burns = kdFire.r > 0.0; // (only round sunset and sunrise: at night and by day the card is spared it)
	vec3 c = kdDome( d );
	if ( burns ) c += kdFire * ( toFire * toFire * exp( - 5.0 * up ) );
	if ( uStars > 0.0 ) {
		vec3 g = d * 170.0; vec3 cell = floor( g );
		float r = rand( cell.xy + cell.z * 1.7 );
		float s = smoothstep( 0.42, 0.0, length( g - cell - 0.5 ) ) * step( 0.9962, r );
		c += s * uStars * smoothstep( 0.03, 0.3, up ) * ( 0.35 + 90.0 * ( r - 0.9962 ) );
	}
	c += kdSun * kdDisc * ( 0.05 * pow( toSun, 6.0 ) + 0.16 * pow( toSun, 60.0 ) + 9.0 * smoothstep( 0.99935, 0.9997, toSun ) );
	vec4 hills = vec4( 0.0 );
	if ( uCloud > 0.02 && d.y > 0.0 ) {
		// (Under a burning sky those further up are out of the fire: purple, not orange.)
		float low = 0.8;
		vec3 fire = vec3( 0.0 );
		if ( burns ) { low -= 0.6 * min( kdFire.r, 1.0 ) * sqrt( up ); fire = kdFire * ( ( 0.1 + 0.6 * toFire * toFire ) * exp( - 3.0 * up ) ); }
		vec2 p = d.xz / ( d.y + 0.14 ) * 0.055 + kdDrift;
		float n = cover( p ), edge = 0.78 - 0.56 * uCloud;
		float thick = smoothstep( edge, edge + 0.24, n );
		// (Their side toward the light. On Low it fades away with the evening: by the moon it is hardly seen, and the time goes into the lamps on the road.)
		float lit = 0.62, sides = kdFine > 0.0 ? 1.0 : clamp( 1.0 - 0.77 * kdLampColor.g, 0.0, 1.0 );
		if ( sides > 0.0 ) lit = clamp( 0.62 + sides * ( n - cover( p + kdCloudDir * 0.014 ) ) * 3.2, 0.0, 1.0 );
		vec3 bright = kdSkyLow * low + kdSkyTop * 0.25 + kdSun * ( 0.1 + 0.5 * pow( toSun, 8.0 ) * kdDisc ) + fire;
		vec3 shade = ( kdSkyLow * 0.25 + kdSkyMid * 0.4 + kdSkyTop * 0.2 ) * ( 1.0 - 0.3 * thick );
		c = mix( c, mix( shade, bright, lit ), thick * 0.92 * smoothstep( 0.0, 0.2, d.y ) );
	}
	if ( uFlash > 0.02 && d.y > 0.0 && d.z > 0.0 ) {
		// A bolt from the clouds to the ground, somewhere ahead, and a thinner branch of it.
		float x = atan( d.x, d.z ) - ( uStrike - 0.5 ) * 1.7, y = d.y;
		float bend = ( texture2D( kdNoise, vec2( y * 0.9 + uStrike * 7.0, uStrike ) ).r - 0.5 ) * 0.42 + ( texture2D( kdNoise, vec2( y * 6.0 + uStrike * 3.0, 0.3 ) ).g - 0.5 ) * 0.07;
		float bolt = 0.0009 / ( abs( x - bend ) + 0.0009 );
		float side = ( texture2D( kdNoise, vec2( y * 2.3 + uStrike * 5.0, 0.8 ) ).r - 0.5 ) * 0.3 + ( 0.3 - y ) * 0.45;
		bolt += 0.4 * smoothstep( 0.32, 0.26, y ) * smoothstep( 0.08, 0.14, y ) * 0.0007 / ( abs( x - bend - side * step( 0.0, 0.3 - y ) ) + 0.0007 );
		c += vec3( 0.75, 0.82, 1.0 ) * ( uFlash * smoothstep( 0.62, 0.5, y ) * ( 9.0 * bolt * bolt + 0.25 * bolt ) );
	}
	// The air toward the sun glows, over the land (kdInAir) as over the sky, so the two still meet without an edge.
	vec3 glow = kdGlow( d );
	c = mix( kdFog + glow, c, smoothstep( 0.0, 0.05 + uHaze, d.y ) );
	// Three ridges of far hills, each paler than the one before it. The nearest has the colour the land fades to
	// (scene.fog), so the last trees melt into it; fog and rain swallow them all.
	if ( d.y < 0.11 ) {
		float az = atan( d.x, d.z ) / 6.2831853;
		for ( int i = 0; i < 3; i++ ) {
			float k = float( i );
			float ridge = 0.012 + 0.018 * k + ( 0.055 + 0.012 * k ) * ( texture2D( kdNoise, vec2( az * ( 3.0 - 0.0 * k ) + 0.37 * k, 0.21 + 0.31 * k ) ).r - 0.32 ) + 0.006 * texture2D( kdNoise, vec2( az * 9.0, 0.7 + 0.1 * k ) ).b;
			vec3 tone = mix( kdHaze, kdFog, 0.36 * k ) + glow;
			if ( i == 0 ) hills = vec4( tone, 0.0 );
			float inside = smoothstep( ridge + 0.0012, ridge - 0.0012, d.y );
			hills = i == 0 ? vec4( tone, inside ) : mix( vec4( tone, inside ), hills, hills.a );
			hills.a = max( hills.a, inside );
		}
		c = mix( c, hills.rgb, hills.a );
	}
	if ( kdVolumeDeep > 0.0 ) c += kdVolumeCell( kdVolumeDeep - 1.0 ).rgb;
	else if ( kdAirLit > 0.0 ) c += kdAirLight( d, 1000.0 );
	gl_FragColor = vec4( c, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;

export class Sky {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = { uCloud: { value: 0 }, uStars: { value: 0 }, uHaze: { value: 0 }, uFlash: { value: 0 }, uStrike: { value: 0 } };

  constructor() {
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { ...WORLD, ...this.uniforms },
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 14), material);
    // Behind everything, and drawn after it: only pixels nothing else covers are worked out.
    this.mesh.renderOrder = 5;
    this.mesh.frustumCulled = false;
  }

  update(cloud: number, stars: number, fog: number, flash: number, strike: number): void {
    this.uniforms.uFlash.value = flash;
    this.uniforms.uStrike.value = strike;
    this.uniforms.uCloud.value = cloud;
    this.uniforms.uStars.value = stars;
    this.uniforms.uHaze.value = 0.1 + 0.9 * fog;
  }
}
