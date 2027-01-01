// Skin. Light does not stop at it as at paint: it goes in and comes out a little further on, red the furthest. So the edge between light and shade is soft and a
// little red, ears and finger tips glow with the sun or a lamp behind them, and there is a faint soft shine on all of it.
//
// Each point of a person says with `flesh` whether it is skin, and how thin what it belongs to is (people/index.ts, person.ts); a shape without it has none. The
// light of the world is in worldShading.ts (kind 'person'), that in the seats, where people are drawn without lamps, in interior.ts. Low draws skin as anything else.
import * as THREE from 'three';

const near = (x: number, full: number, none: number): number => Math.min(1, Math.max(0, (Math.abs(x) - none) / (full - none)));

/** Whether a colour (sRGB) of a character is skin, whose own colour is `skin`. On the head lips count, shaven hair and all its tones; on body and arms there is brass, leather and khaki, which come close to it: there it has to be nearly the same. */
export function isFlesh(color: number, skin: number, head: boolean): boolean {
  const part = (c: number): readonly [number, number, number] => { const r = (c >> 16) + 1, g = (c >> 8 & 255) + 1, b = (c & 255) + 1; return [Math.log(r / g), Math.log(g / b), r + g + b]; };
  const a = part(color), b = part(skin), red = a[0] - b[0], yellow = a[1] - b[1], bright = a[2] / b[2], off = Math.abs(red) + Math.abs(yellow);
  return head ? bright > 0.55 && bright < 1.08 && (off < 0.19 || (red > 0 && yellow < 0.01 && yellow > -0.3)) : off < 0.09 && bright > 0.9 && bright < 1.1;
}
/** So thin are fingers, beside an ear (1). */
export const FINGERS = 0.15;
/** How thin it is at a place of the seated body (seat space), 0..1. All characters have the same ears (tools/models/people/human.mjs), noses and hands. */
export const thinAt = (x: number, y: number, z: number, head: boolean): number => (head ? Math.max(near(x, 0.079, 0.0715) * near(y - 0.6215, 0.03, 0.038) * near(z - 0.097, 0.024, 0.032), 0.35 * near(z, 0.2, 0.19) * near(y - 0.606, 0.008, 0.016)) : FINGERS * near(z, 0.5, 0.45));

/** For a shape: skin or not, how thin (-1: no skin), and for thin places of the head which way it is out of the head (`p`: where the points are, seat space): a sun on the other side of it does not reach them. */
export const fleshOf = (n: number, at: (i: number) => number, p: ArrayLike<number> | null = null): THREE.BufferAttribute => {
  const a = new Uint8Array(n * 4).fill(128);
  for (let i = 0; i < n; i++) {
    const thin = at(i);
    a[i * 4] = thin >= 0 ? 255 : 0; a[i * 4 + 1] = Math.round(255 * Math.max(0, thin));
    if (!p || thin <= 0 || p[i * 3 + 1] < 0.45) continue;
    const x = p[i * 3], z = p[i * 3 + 2] - 0.1, l = Math.hypot(x, z) || 1;
    a[i * 4 + 2] = Math.round(128 + (127 * x) / l); a[i * 4 + 3] = Math.round(128 + (127 * z) / l);
  }
  return new THREE.BufferAttribute(a, 4, true);
};

/** Skin; how thin; and how much of that the sun can get behind. */
export const FLESH_VERTEX_PARS = /* glsl */`
attribute vec4 flesh;
uniform vec3 kdSunDir;
varying vec3 vKdFlesh;
`;
/** `turn`: from the axes of the seated body to those of the world. */
export const fleshVertex = (turn: string): string => `
	vKdFlesh = vec3( flesh.xy, flesh.y * smoothstep( -0.4, 0.1, dot( flesh.zw * 2.0 - 1.0, ( kdSunDir * ${turn} ).xz ) ) );
`;
/** kdSeeped( d ): light of a sun that stands at d (the cosine to where the skin looks) which the skin lets out again and paint would not, as a share of it. */
export const SEEPED = /* glsl */`
uniform float kdFlesh;
varying vec3 vKdFlesh;
const vec3 kdThroughIt = vec3( 0.6, 0.13, 0.05 ); // what is left of white light behind an ear
vec3 kdSeeped( float d ) {
	vec3 w = vec3( 0.42, 0.14, 0.07 ) + vec3( 0.3, 0.05, 0.02 ) * vKdFlesh.z;
	return max( pow( clamp( ( d + w ) / ( 1.0 + w ), 0.0, 1.0 ), 1.0 + w ) - max( d, 0.0 ), 0.0 ) + kdThroughIt * ( vKdFlesh.z * clamp( ( 0.25 - d ) * 1.6, 0.0, 1.0 ) );
}
`;
/** kdOnSkin( own, n, v, sun, sky, h ): what comes to the light on a surface of the colour `own` in the world because it is skin; `sky`: what it has of the sky already. (After PARS of worldShading.ts.) */
export const FLESH_PARS = /* glsl */`${SEEPED}
vec3 kdOnSkin( vec3 own, vec3 n, vec3 v, vec3 sun, vec3 sky, float h ) {
	float d = dot( n, kdSunDir ), flat_ = 1.0 - clamp( dot( n, v ), 0.0, 1.0 ), open_ = 1.0;
	#ifdef USE_INSTANCING
	// (In a car: under a roof, which a high sun does not get past. Who was thrown out of it is no instance.)
	open_ = 0.4; sun *= smoothstep( 0.85, 0.4, kdSunDir.y );
	#endif
	vec3 inside = sun * ( RECIPROCAL_PI * kdSeeped( d ) );
	// Street lamps and headlights: what falls on the far side of it. (Their light on this side goes round its edge already.)
	vec3 past = kdThroughIt * vKdFlesh.y + vec3( 0.07, 0.012, 0.0 );
	if ( kdLampColor.g > 0.0 && kdCover < 1.0 ) inside += kdLampColor * past * ( ( 1.0 - kdCover ) * kdLampOn( vKdLane, h, - n ) );
	if ( kdHead > 0.0 ) inside += vec3( 1.0, 0.94, 0.82 ) * past * ( kdHead * kdHeadAt( vKdWorld, - n ) );
	// The shine: the sun, wide and weak, and the sky at a flat angle.
	vec3 half_ = v + kdSunDir;
	float gleam = max( dot( n, half_ ) / max( length( half_ ), 0.01 ), 0.0 );
	gleam *= gleam; gleam *= gleam; gleam *= gleam; gleam *= gleam;
	flat_ *= flat_;
	// (Skin is no mirror: it has no horizon in it, which drew a line on a cheek in the dusk.)
	vec3 up = reflect( - v, n );
	float high = smoothstep( -0.7, 0.7, up.y );
	up.y = max( up.y, 0.02 );
	vec3 shine = sun * ( 0.045 * gleam * smoothstep( 0.0, 0.5, d ) ) + kdSkyAt( up ) * ( open_ * high * ( 0.005 + 0.12 * flat_ * flat_ ) );
	// (And in the shade a face is not grey.)
	return ( own * inside + sky * vec3( 0.16, 0.02, -0.03 ) * ( 1.0 + vKdFlesh.y ) + shine ) * ( kdFlesh * vKdFlesh.x );
}
`;
