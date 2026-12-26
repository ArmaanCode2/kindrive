// Light inside a car (P7C). The cabin is drawn without lamps of its own: this material works the light out from the world
// outside. The sky comes in through the glass, the sun throws the shadow of roof and doors over the seats and moves with
// every bend, the street lamps sweep past at night, and chrome and glass mirror the sky ahead.
import * as THREE from 'three';
import { PARS, WORLD } from './worldShading';

/** What changes from frame to frame; shared by all parts of the cabin. */
export const INSIDE = {
  /** The light of the moment in the cabin. */
  uInside: { value: new THREE.Vector3(1, 1, 1) },
  /** Toward the sun, in the car's axes; the eye there. */
  uSunIn: { value: new THREE.Vector3(0, 1, 0) }, uEyeIn: { value: new THREE.Vector3() },
  /** From the car's axes to the world's. */
  uTurn: { value: new THREE.Matrix3() },
  /** Roof: height, half width, rear and front end (cabinKit.ts). */
  uRoof: { value: new THREE.Vector4(0.7, 0.6, -1.1, 0.1) },
  /** Lower edge of the side windows, half the width of the car there, and the height of the lines of light. */
  uDoor: { value: new THREE.Vector4(0.36, 0.78, 9, 0) },
  /** Where the car is on the road: metres from the median, and along it (for the street lamps). */
  uLane: { value: new THREE.Vector2() },
  /** Colour of the lines of light, as they shine on what is near them. */
  uGlow: { value: new THREE.Vector3() },
  /** The colour of the car: painted metal shows inside, too (`surface.w`, as on the body). */
  uCoat: { value: new THREE.Color(0xffffff) },
};

const VERTEX = /* glsl */`
attribute vec4 surface, finish;
attribute vec3 color;
uniform vec3 uCoat;
varying vec3 vAt, vIn, vTint, vLook, vStuff, vFace;
varying float vCoat;
void main() {
	vStuff = position; vFace = abs( normal ); // (before it turns: the grain sits in the leather of the wheel)
	vec4 at = vec4( position, 1.0 );
	vec3 n = normal;
	#ifdef MOVES
	at = uPart * at; n = mat3( uPart ) * n;
	#endif
	vAt = at.xyz; vIn = n; vTint = color * mix( vec3( 1.0 ), uCoat, surface.w ); vLook = finish.xyz; vCoat = surface.x;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const FRAGMENT = /* glsl */`
uniform vec3 uInside, uSunIn, uEyeIn, uGlow;
uniform mat3 uTurn;
uniform vec4 uRoof, uDoor;
uniform vec2 uLane;
varying vec3 vAt, vIn, vTint, vLook, vStuff, vFace;
varying float vCoat;
void main() {
	// In a tunnel: its vault instead of the sky, no street lamps, and the sun only as far as it shines in (its own lamps are in uInside).
	if ( kdTubes > 0.0 ) kdEnter( uLane + vAt.xz, 0.9 );
	vec3 n = normalize( vIn );
	if ( ! gl_FrontFacing ) n = -n;
	// Leather and soft plastic have a grain, 3 mm across, and are not quite the same all over. Glass, chrome and lacquer are smooth.
	float grain = 1.0;
	vec2 flat_ = vFace.y > max( vFace.x, vFace.z ) ? vStuff.xz : vFace.x > vFace.z ? vStuff.zy : vStuff.xy;
	vec2 along = dFdx( vStuff.xz + vStuff.yy ), down = dFdy( vStuff.xz + vStuff.yy );
	if ( kdFine > 0.0 ) {
		float soft = ( 1.0 - vLook.x ) * ( 1.0 - vCoat * vCoat );
		vec3 skin = textureGrad( kdNoise, flat_ * 13.0, along * 13.0, down * 13.0 ).rgb, worn = textureGrad( kdNoise, flat_ * 0.9 + 0.3, along, down ).rgb;
		n = normalize( n + vec3( skin.b - 0.5, 0.6 * ( skin.g - 0.46 ), 0.5 * ( skin.g - skin.b ) ) * ( 0.42 * soft ) );
		grain = mix( 1.0, ( 0.8 + 0.4 * skin.b ) * ( 0.88 + 0.26 * worn.g ), soft );
	}
	vec3 v = normalize( uEyeIn - vAt );
	float open = 1.0 - vLook.z;
	// The sky through the windscreen and the side windows; little reaches the footwells.
	float deep = smoothstep( uDoor.x - 0.78, uDoor.x - 0.12, vAt.y );
	float windows = 0.3 + 0.42 * max( dot( n, vec3( 0.0, 0.5, 0.866 ) ), 0.0 ) + 0.3 * max( n.y, 0.0 ) + 0.16 * abs( n.x );
	vec3 light = uInside * ( windows * mix( 0.3, 1.0, open ) * mix( 0.28, 1.0, deep ) * 1.5 );
	// The sun: does the way to it leave the cabin through glass?
	float s = dot( n, uSunIn );
	if ( s > 0.0 && kdDisc > 0.0 && uSunIn.y > 0.0 ) {
		vec3 hit = vAt + uSunIn * ( ( uRoof.x - vAt.y ) / max( uSunIn.y, 0.03 ) );
		float side = smoothstep( uRoof.y - 0.03, uRoof.y + 0.05, abs( hit.x ) );
		float ends = max( smoothstep( uRoof.w - 0.03, uRoof.w + 0.05, hit.z ), smoothstep( uRoof.z + 0.04, uRoof.z - 0.04, hit.z ) );
		float door = 1.0;
		if ( abs( uSunIn.x ) > 0.01 ) door = smoothstep( uDoor.x, uDoor.x + 0.04, vAt.y + uSunIn.y * ( uDoor.y * sign( uSunIn.x ) - vAt.x ) / uSunIn.x );
		light += kdSun * ( 0.62 * kdDisc * kdSunShare * s * max( ends * max( door, step( abs( hit.x ), uDoor.y - 0.08 ) ), side * door ) * mix( 0.5, 1.0, open ) );
	}
	// Street lamps go by overhead: their light comes in from the front, then from the sides, then is gone.
	if ( kdLampColor.g > 0.0 ) light += kdLampColor * ( ( 1.0 - kdCover ) * kdLampAt( uLane + vAt.xz, 0.9 ) * ( 0.1 + 0.42 * max( n.y, 0.0 ) + 0.25 * max( n.z, 0.0 ) + 0.2 * abs( n.x ) ) * open * deep );
	// The lines of light, on what is right beside them.
	float near = min( abs( vAt.y - uDoor.z ), 0.4 );
	light += uGlow * ( exp( -near * 16.0 ) * step( 0.25, max( vAt.z, abs( vAt.x ) - 0.4 ) ) );
	// (Cloth and leather in here are lighter than the same stuff in the dark of a car seen from outside.)
	vec3 c = ( vTint * ( 1.5 * grain ) + 0.012 * ( 1.0 - vLook.x ) ) * light * ( 1.0 - 0.6 * vLook.x );
	// What shines mirrors the sky ahead and overhead, as far as it is seen from here.
	vec3 r = reflect( -v, n );
	float facing = clamp( dot( n, v ), 0.0, 1.0 ), fresnel = 0.04 + 0.96 * pow( 1.0 - facing, 5.0 );
	float seen = smoothstep( -0.15, 0.55, max( r.z, abs( r.x ) - 0.2 ) ) * smoothstep( -0.25, 0.1, r.y ) * mix( 0.2, 1.0, open );
	vec3 sky = mix( uInside * 0.12, kdSkyAt( normalize( uTurn * vec3( r.x, max( r.y, 0.02 ), r.z ) ) ), seen );
	float gloss = vCoat * vCoat;
	c = mix( c, sky, min( 0.8, fresnel * gloss * 0.8 ) );
	c += vTint * sky * ( vLook.x * ( 1.0 - 0.5 * vLook.y ) * 1.1 );
	// Leather and plastic: a soft sheen at a flat angle.
	c += uInside * ( 0.05 * pow( 1.0 - facing, 3.0 ) * ( 1.0 - gloss ) * open * deep );
	gl_FragColor = vec4( c, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;

/** `moves`: the part turns inside the car (the steering wheel): `uPart` takes it to the car's axes. */
export function interiorMaterial(side: THREE.Side = THREE.FrontSide, moves = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: (moves ? 'uniform mat4 uPart;\n#define MOVES\n' : '') + VERTEX, fragmentShader: PARS.replace(/(flat )?varying [^\n]*\n/g, '') + FRAGMENT,
    uniforms: { ...WORLD, ...INSIDE, ...(moves ? { uPart: { value: new THREE.Matrix4() } } : {}) }, side,
  });
}
