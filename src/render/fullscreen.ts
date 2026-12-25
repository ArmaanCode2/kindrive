// One triangle over the whole target, for passes that work on a picture (picture.ts, bloom.ts).
import * as THREE from 'three';

export const FULLSCREEN_VERTEX = /* glsl */`
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 1.0, 1.0 ); }`;

/**
 * A pixel that is no number counts as dark in what is spread over the picture (glow, shafts), or one of them would blacken half of it. clamp() alone does not
 * say what becomes of it: each driver does as it likes. No comparison with it is true.
 */
export const COUNTS = /* glsl */`
float kdCounts( float x ) { return x > 0.0 ? min( x, 40.0 ) : 0.0; }
vec3 kdCounts( vec3 c ) { return vec3( kdCounts( c.r ), kdCounts( c.g ), kdCounts( c.b ) ); }
`;

/** One triangle that covers the screen. */
export function fullscreenTriangle(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return g;
}

/**
 * What speed does to the picture: things rushing past at its edges draw streaks away from the point one drives at, longer
 * the faster it goes. `uBlur`: that point (0..1), length of the streaks at one screen's width from it, and 1 when the
 * player's own car stands in the picture (it stays sharp). `used`: share of the target in use; `limit`: its last texel.
 */
export const SPEED_BLUR = /* glsl */`
uniform vec4 uBlur;
vec3 kdRushing( sampler2D world, vec2 at, vec2 used, vec2 limit ) {
	vec2 d = at - uBlur.xy, wide = d * vec2( 1.0, d.y > 0.0 ? 0.7 : 1.15 );
	float amount = uBlur.z * smoothstep( 0.02, 0.24, dot( wide, wide ) );
	vec2 car = ( at - vec2( 0.5, 0.2 ) ) * vec2( 5.2, 3.4 );
	amount *= mix( 1.0, smoothstep( 0.8, 1.9, dot( car, car ) ), uBlur.w );
	vec3 sum = textureLod( world, min( at * used, limit ), 0.0 ).rgb;
	if ( amount > 0.0006 ) {
		vec2 step = -d * used * amount / 6.0, uv = at * used + step * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
		sum = vec3( 0.0 );
		for ( int i = 0; i < 6; i ++ ) sum += textureLod( world, min( uv + step * float( i ), limit ), 0.0 ).rgb;
		sum /= 6.0;
	}
	return sum;
}`;
/** Streaks of a car at this speed (m/s), as `uBlur.z`: a shutter open for half a frame at 60 a second. */
export const speedBlur = (speed: number): number => Math.min(0.075, Math.max(0, (Math.abs(speed) - 9) * 0.00115));
