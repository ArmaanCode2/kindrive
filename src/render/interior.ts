// Light inside a car (P7C). The cabin is drawn without lamps of its own: this material works the light out from the world
// outside. The sky comes in through the glass, the sun throws the shadow of roof and doors over the seats and moves with
// every bend, the street lamps sweep past at night, and chrome and glass mirror the sky ahead.
import * as THREE from 'three';
import type { CarId } from '../vehicle/cars';
import { FLESH_VERTEX_PARS, fleshVertex, SEEPED } from './flesh';
import { SKIN_PARS, SKIN_STEPS, SKIN_VERTEX, SKIN_VERTEX_PARS, skinOf } from './skins';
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
#ifdef KD_SKIN
${SKIN_VERTEX_PARS}
#endif
void main() {
	#ifdef KD_SKIN
${SKIN_VERTEX}
	#endif
	vStuff = position; vFace = abs( normal ); // (before it turns: the grain sits in the leather of the wheel)
	vec4 at = vec4( position, 1.0 );
	vec3 n = normal;
	#ifdef MOVES
	at = uPart * at; n = mat3( uPart ) * n;
	#endif
	vAt = at.xyz; vIn = n; vTint = color * mix( vec3( 1.0 ), uCoat, surface.w ); vLook = finish.xyz; vCoat = surface.x;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

/** kdThroughGlass( at ): how much of a sun above the horizon gets to a place in the cabin, past roof, doors and back. */
const INSIDE_PARS = /* glsl */`
uniform vec3 uInside, uSunIn, uEyeIn;
uniform mat3 uTurn;
uniform vec4 uRoof, uDoor;
uniform vec2 uLane;
float kdThroughGlass( vec3 at ) {
	vec3 hit = at + uSunIn * ( ( uRoof.x - at.y ) / max( uSunIn.y, 0.03 ) );
	float side = smoothstep( uRoof.y - 0.03, uRoof.y + 0.05, abs( hit.x ) );
	float ends = max( smoothstep( uRoof.w - 0.03, uRoof.w + 0.05, hit.z ), smoothstep( uRoof.z + 0.04, uRoof.z - 0.04, hit.z ) );
	float door = 1.0;
	if ( abs( uSunIn.x ) > 0.01 ) door = smoothstep( uDoor.x, uDoor.x + 0.04, at.y + uSunIn.y * ( uDoor.y * sign( uSunIn.x ) - at.x ) / uSunIn.x );
	return max( ends * max( door, step( abs( hit.x ), uDoor.y - 0.08 ) ), side * door );
}
`;

const FRAGMENT = /* glsl */`
uniform vec3 uGlow;
varying vec3 vAt, vIn, vTint, vLook, vStuff, vFace;
varying float vCoat;
#ifdef KD_SKIN
${SKIN_PARS}
#endif
void main() {
	vec3 own = vTint;
	#ifdef KD_SKIN
${SKIN_STEPS}	own = kdPictured( vTint, 1.0 - 0.7 * vLook.z );
	#endif
	// In a tunnel: its vault instead of the sky, no street lamps, and the sun only as far as it shines in (its own lamps are in uInside).
	if ( kdTubes > 0.0 ) kdEnter( uLane + vAt.xz, 0.9 );
	vec3 n = normalize( vIn );
	if ( ! gl_FrontFacing ) n = -n;
	#ifdef KD_SKIN
	vec3 sheet = n; // (lacquer lies smooth over the weave)
	if ( kdFine > 0.0 ) n = kdRelief( n, dFdx( vAt ), dFdy( vAt ) );
	#endif
	// Leather and soft plastic have a grain, 3 mm across, and are not quite the same all over. Glass, chrome and lacquer are smooth.
	float grain = 1.0;
	vec2 flat_ = vFace.y > max( vFace.x, vFace.z ) ? vStuff.xz : vFace.x > vFace.z ? vStuff.zy : vStuff.xy;
	vec2 along = dFdx( vStuff.xz + vStuff.yy ), down = dFdy( vStuff.xz + vStuff.yy );
	#ifdef KD_SKIN
	if ( kdHole ) discard;
	#endif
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
	if ( s > 0.0 && kdDisc > 0.0 && uSunIn.y > 0.0 ) light += kdSun * ( 0.62 * kdDisc * kdSunShare * s * kdThroughGlass( vAt ) * mix( 0.5, 1.0, open ) );
	// Street lamps go by overhead: their light comes in from the front, then from the sides, then is gone.
	if ( kdLampColor.g > 0.0 ) light += kdLampColor * ( ( 1.0 - kdCover ) * kdLampAt( uLane + vAt.xz, 0.9 ) * ( 0.1 + 0.42 * max( n.y, 0.0 ) + 0.25 * max( n.z, 0.0 ) + 0.2 * abs( n.x ) ) * open * deep );
	// The lines of light, on what is right beside them.
	float near = min( abs( vAt.y - uDoor.z ), 0.4 );
	light += uGlow * ( exp( -near * 16.0 ) * step( 0.25, max( vAt.z, abs( vAt.x ) - 0.4 ) ) );
	// (Cloth and leather in here are lighter than the same stuff in the dark of a car seen from outside.)
	vec3 c = ( own * ( 1.5 * grain ) + 0.012 * ( 1.0 - vLook.x ) ) * light * ( 1.0 - 0.6 * vLook.x );
	// What shines mirrors the sky ahead and overhead, as far as it is seen from here.
	vec3 r = reflect( -v, n );
	float facing = clamp( dot( n, v ), 0.0, 1.0 ), fresnel = 0.04 + 0.96 * pow( 1.0 - facing, 5.0 );
	float seen = smoothstep( -0.15, 0.55, max( r.z, abs( r.x ) - 0.2 ) ) * smoothstep( -0.25, 0.1, r.y ) * mix( 0.2, 1.0, open );
	vec3 sky = mix( uInside * 0.12, kdSkyAt( normalize( uTurn * vec3( r.x, max( r.y, 0.02 ), r.z ) ) ), seen );
	float gloss = vCoat * vCoat;
	#ifdef KD_SKIN
	// The lacquer over carbon and trims, sharp, with the sun and the lamps in it.
	vec3 over = reflect( -v, sheet );
	float straight = clamp( dot( sheet, v ), 0.0, 1.0 ), glossy = 0.07 + 0.8 * pow( 1.0 - straight, 4.0 ), there = smoothstep( -0.15, 0.55, max( over.z, abs( over.x ) - 0.2 ) ) * smoothstep( -0.25, 0.1, over.y ) * mix( 0.35, 1.0, open );
	vec3 bright = mix( uInside * 0.14, kdSkyAt( normalize( uTurn * vec3( over.x, max( over.y, 0.02 ), over.z ) ) ) * 1.25, there );
	c = mix( c, bright, min( 0.8, glossy * gloss ) );
	#else
	c = mix( c, sky, min( 0.8, fresnel * gloss * 0.8 ) );
	#endif
	c += own * sky * ( vLook.x * ( 1.0 - 0.5 * vLook.y ) * 1.1 );
	// Leather and plastic: a soft sheen at a flat angle.
	c += uInside * ( 0.05 * pow( 1.0 - facing, 3.0 ) * ( 1.0 - gloss ) * open * deep );
	gl_FragColor = vec4( c, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;

/** The world's light without what its surfaces hand over. */
const BARE_PARS = PARS.replace(/(flat )?varying [^\n]*\n/g, '');

/** `moves`: the part turns inside the car (the steering wheel): `uPart` takes it to the car's axes. `skin`: of this car, which has pictures; `part`: that of the material for all others. */
export function interiorMaterial(side: THREE.Side = THREE.FrontSide, moves = false, skin?: CarId, part?: THREE.IUniform): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: (skin ? '#define KD_SKIN\n' : '') + (moves ? 'uniform mat4 uPart;\n#define MOVES\n' : '') + VERTEX, fragmentShader: (skin ? '#define KD_SKIN\n' : '') + BARE_PARS + INSIDE_PARS + FRAGMENT,
    uniforms: { ...WORLD, ...INSIDE, ...(skin ? skinOf(skin) : {}), ...(moves ? { uPart: part ?? { value: new THREE.Matrix4() } } : {}) }, side,
  });
}

/**
 * People in the seats, and the hands and arms of whoever drives, are drawn without lamps: their light is painted on. Where they are skin (flesh.ts) it gets darker and redder away from the windows,
 * the sun that comes in through the glass shines through ears and finger tips and round whatever it falls on, and the sky lies on it as a faint shine.
 */
export function withSkin(m: THREE.MeshBasicMaterial): THREE.MeshBasicMaterial {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, WORLD, INSIDE);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${FLESH_VERTEX_PARS}varying vec3 vKdLooks, vKdFromEye;`).replace('#include <project_vertex>', /* glsl */`#include <project_vertex>
	vec4 kdPlace = vec4( transformed, 1.0 );
	mat3 kdTurned = mat3( modelMatrix );
	#ifdef USE_INSTANCING
	kdPlace = instanceMatrix * kdPlace; kdTurned *= mat3( instanceMatrix );
	#endif
	${fleshVertex('kdTurned')}	vKdLooks = kdTurned * normal; vKdFromEye = ( modelMatrix * kdPlace ).xyz - cameraPosition;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${BARE_PARS}${INSIDE_PARS}${SEEPED}varying vec3 vKdLooks, vKdFromEye;`).replace('#include <opaque_fragment>', /* glsl */`
	if ( kdFlesh * vKdFlesh.x > 0.0 ) {
		// (In the axes of the car.)
		vec3 n = normalize( vKdLooks * uTurn ), at = uEyeIn + vKdFromEye * uTurn, v = normalize( - vKdFromEye * uTurn );
		if ( kdTubes > 0.0 ) kdEnter( uLane + at.xz, 0.9 );
		// The light comes in through the windscreen and the sides, as on the leather beside it, and where there is less of it, it has come through the skin.
		float lit = min( 0.24 + 0.72 * max( dot( n, vec3( 0.0, 0.5, 0.866 ) ), 0.0 ) + 0.5 * max( n.y, 0.0 ) + 0.18 * abs( n.x ), 1.1 ), d = dot( n, uSunIn ), flat_ = 1.0 - clamp( dot( n, v ), 0.0, 1.0 );
		vec3 more = outgoingLight * ( pow( vec3( lit ), vec3( 0.62, 1.0, 1.15 ) ) - 1.0 );
		if ( kdDisc > 0.0 && uSunIn.y > 0.0 ) more += vColor.rgb * kdSun * ( 0.5 * kdDisc * kdSunShare * kdThroughGlass( at ) ) * ( kdSeeped( d ) + 0.5 * max( d, 0.0 ) );
		flat_ *= flat_;
		more += uInside * ( 0.002 + 0.05 * flat_ * flat_ ); // (more of it lies on dark skin like chalk)
		outgoingLight += more * ( kdFlesh * vKdFlesh.x );
	}
	#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'kd-seated';
  return m;
}
