// What light, water and lamps do to every surface of the world (P7), added to three's Lambert material: one set of
// uniforms shared by road, roadside, props and cars. Nothing here is a light object, so any number of street lamps
// costs the same, and neither night nor rain ever recompiles a shader.
//
// - Street lamps stand every 50 m on the median (chunks.ts). Their light is a formula of the place on the road: its
//   distance from the median and the metres along it. Road and roadside know both exactly; props and cars get them from
//   a curve fitted to the road around the camera.
// - The headlights of the car the camera is with are a beam worked out per pixel. Other cars' are drawn as pools of
//   light (glows.ts).
// - Wet asphalt is darker, has puddles, and mirrors: the sky, the lamps (a formula too), and on Mid and High a mirrored
//   picture of the lights or of the whole scene (reflection.ts).
// - Paint and glass mirror sky and lamps the same way.
import * as THREE from 'three';
import { ROAD, ROAD_LINE, roadLineFrom, type Road } from '../world/road';
import type { Light } from './atmosphere';
import { noiseTexture } from './noise';

/** Distance between street lamps, their height, and how far the arms reach from the median, metres. */
export const LAMP = { spacing: 50, height: 9.8, arm: 2.1 };

/**
 * How often the noise repeats per metre in the patterns on road and grass. The shader has the distance along the road
 * only up to whole kilometres (the floating origin moves by those), so each is a whole number of turns per 1000 m:
 * then a pattern goes on across chunks and origin shifts, and comes back after a kilometre.
 */
export const GROUND_SCALES = { puddles: 0.013, patches: 1 / 40, asphalt: 0.009, grassBig: 0.004, grassMid: 0.029, grassFine: 0.31, ripples: 0.37, ripplesToo: 0.23 } as const;
const G = Object.fromEntries(Object.entries(GROUND_SCALES).map(([k, v]) => [k, v.toFixed(4)])) as Record<keyof typeof GROUND_SCALES, string>;
/** Plants beside each other sway in different phases: radians per metre along the road, whole turns per 1000 m. */
export const SWAY_PER_METRE = (33 * 2 * Math.PI) / 1000;

const v3 = () => ({ value: new THREE.Vector3() });
/** Shared by every patched material and by the sky, rain and glow shaders. */
export const WORLD = {
  kdSkyTop: v3(), kdSkyLow: v3(), kdFog: v3(), kdHaze: v3(), kdSun: v3(), kdSunDir: v3(), kdBelow: v3(), kdLampColor: v3(),
  /** The floating origin along the road, for wheels that turn by the way travelled. */
  kdOriginZ: { value: 0 },
  /** How far the clouds have come, in turns of the noise. */
  kdDrift: { value: new THREE.Vector2() },
  kdDisc: { value: 1 }, kdWet: { value: 0 }, kdRain: { value: 0 }, kdTime: { value: 0 }, kdCarLights: { value: 0 },
  /** The road's centre line around the camera, for everything that stands beside it (road.ts roadLineAt). */
  kdRoadAt: { value: new Float32Array(ROAD_LINE.points) }, kdRoadFrom: { value: 0 },
  kdHeadPos: v3(), kdHeadDir: v3(), kdHead: { value: 0 },
  kdNoise: { value: null as THREE.Texture | null },
  /** The mirrored picture, the camera it was drawn with, and whether there is one this frame (reflection.ts). */
  kdMirror: { value: null as THREE.Texture | null }, kdMirrorView: { value: new THREE.Matrix4() }, kdMirrorOn: { value: 0 },
};

/** The world's light as shader functions: kdSkyAt, kdLampAt, kdHeadAt. */
export const PARS = /* glsl */`
uniform vec3 kdSkyTop, kdSkyLow, kdFog, kdSun, kdSunDir, kdBelow, kdLampColor, kdHeadPos, kdHeadDir;
uniform float kdDisc, kdWet, kdRain, kdTime, kdHead, kdCarLights;
uniform sampler2D kdNoise;
#ifdef KD_ROAD
uniform sampler2D kdMirror;
uniform mat4 kdMirrorView;
uniform float kdMirrorOn;
#endif
varying vec3 vKdWorld;
varying vec2 vKdLane;
#ifdef KD_PAINT
varying vec3 vKdSurface;
varying vec3 vKdFinish;
#endif

/** Colour of the sky in direction d, without clouds and disc. */
vec3 kdSkyAt( vec3 d ) {
	vec3 c = mix( kdSkyLow, kdSkyTop, sqrt( clamp( d.y, 0.0, 1.0 ) ) );
	c += kdSun * kdDisc * ( 0.035 * pow( max( dot( d, kdSunDir ), 0.0 ), 6.0 ) );
	return mix( kdBelow, c, smoothstep( -0.12, 0.02, d.y ) );
}
#ifdef KD_PAINT
/** What stands around a car, as its paint shows it: sky, a dark line of trees and hills, the road; roughness blurs it. */
vec3 kdAround( vec3 d, float rough ) {
	float w = mix( 0.012, 0.45, rough );
	vec3 up = kdSkyAt( vec3( d.x, max( d.y, 0.02 ), d.z ) ), road = kdBelow * 1.5 + kdSun * ( 0.085 * kdDisc * max( kdSunDir.y, 0.0 ) );
	float band = ( d.y - 0.05 - 0.035 * sin( d.x * 9.0 + d.z * 5.0 ) - 0.015 * sin( d.x * 31.0 - d.z * 23.0 ) ) / ( 0.085 + w );
	return mix( road, up, smoothstep( -w, w, d.y ) ) * ( 1.0 - 0.72 * ( 1.0 - rough ) * exp( - band * band ) );
}
#endif
/** Street light at a place: x metres from the median, z along the road, h above it. */
float kdLampAt( vec2 p, float h ) {
	float drop = max( ${LAMP.height.toFixed(1)} - h, 0.5 );
	float dz = abs( mod( p.y, ${LAMP.spacing.toFixed(1)} ) - ${(LAMP.spacing / 2).toFixed(1)} ), dx = max( abs( p.x ) - ${LAMP.arm.toFixed(1)}, 0.0 );
	float side = drop * drop + dx * dx * 0.3;
	float a = drop * inversesqrt( side + dz * dz * 0.4 ), b = drop * inversesqrt( side + ( ${LAMP.spacing.toFixed(1)} - dz ) * ( ${LAMP.spacing.toFixed(1)} - dz ) * 0.4 );
	return a * a * a + b * b * b;
}
/** The lamps themselves as seen in a mirror at p looking along r, drawn long by \`rough\`. */
float kdLampMirror( vec2 p, float h, vec3 r, float rough ) {
	if ( r.y < 0.01 ) return 0.0;
	float t = ( ${LAMP.height.toFixed(1)} - h ) / r.y;
	vec2 hit = p + r.xz * t;
	float dz = abs( mod( hit.y, ${LAMP.spacing.toFixed(1)} ) - ${(LAMP.spacing / 2).toFixed(1)} ), dx = abs( abs( hit.x ) - ${LAMP.arm.toFixed(1)} );
	float w = 0.45 + t * rough * 0.05, l = 0.6 + t * rough * 0.55;
	return exp( -dx * dx / ( w * w ) - dz * dz / ( l * l ) ) * smoothstep( 260.0, 60.0, t );
}
/** The beam of the headlights at world point p with normal n. */
float kdHeadAt( vec3 p, vec3 n ) {
	vec3 v = p - kdHeadPos;
	float d = length( v );
	vec3 u = v / max( d, 0.01 );
	float along = dot( u, kdHeadDir ), up = u.y - kdHeadDir.y;
	float beam = smoothstep( 0.72, 0.99, along ) * smoothstep( 0.1, -0.015, up );
	return beam * ( 0.45 + 0.55 * max( dot( n, -u ), 0.0 ) ) * smoothstep( 1.0, 17.0, d ) / ( 1.0 + d * d * 0.0008 );
}
`;

/** kdRoadX( z ): where the middle of the road is at z, for vertex shaders. */
export const ROAD_LINE_GLSL = /* glsl */`
uniform float kdRoadAt[ ${ROAD_LINE.points} ];
uniform float kdRoadFrom;
float kdRoadX( float z ) {
	float x = clamp( ( z - kdRoadFrom ) * ${(1 / ROAD_LINE.step).toFixed(4)}, 1.0, ${(ROAD_LINE.points - 2.001).toFixed(3)} );
	int k = int( x );
	float t = x - float( k ), a = kdRoadAt[ k - 1 ], b = kdRoadAt[ k ], c = kdRoadAt[ k + 1 ], d = kdRoadAt[ k + 2 ];
	return b + 0.5 * t * ( c - a + t * ( 2.0 * a - 5.0 * b + 4.0 * c - d + t * ( 3.0 * ( b - c ) + d - a ) ) );
}
`;

const VERTEX_PARS = /* glsl */`
#if ! defined( KD_DECOR ) && ! defined( KD_ROAD )
${ROAD_LINE_GLSL}
#endif
varying vec3 vKdWorld;
varying vec2 vKdLane;
#if defined( KD_DECOR ) || defined( KD_ROAD )
attribute float roadX;
#endif
#ifdef KD_PAINT
// Gloss, headlamp, tail lamp, share of the car's own colour (carBuild.ts). Without the attribute: all of it, no gloss.
attribute vec4 surface;
// Metal, roughness, how much of the sky is hidden (heroCars.ts); without the attribute: none.
attribute vec4 finish;
varying vec3 vKdSurface;
varying vec3 vKdFinish;
#endif
#ifdef KD_SWAY
uniform float kdTime, kdRain;
#endif
#ifdef KD_SPIN
attribute vec3 axle; // y, z, 1 / radius; 0: not a wheel
uniform float kdOriginZ;
#endif
`;

const VERTEX = /* glsl */`
	vec4 kdPlace = vec4( transformed, 1.0 );
	#ifdef USE_INSTANCING
	kdPlace = instanceMatrix * kdPlace;
	#endif
	vKdWorld = ( modelMatrix * kdPlace ).xyz;
	#if defined( KD_DECOR ) || defined( KD_ROAD )
	vKdLane = vec2( roadX, vKdWorld.z );
	#else
	vKdLane = vec2( vKdWorld.x - kdRoadX( vKdWorld.z ), vKdWorld.z );
	#endif
`;

/** Before the light is added up: water darkens the asphalt. */
const FRAGMENT_COLOR = /* glsl */`
	#ifdef KD_ROAD
	vec4 kdSoft = texture2D( kdNoise, vKdLane * vec2( 0.031, ${G.puddles} ) );
	float kdPuddle = kdWet > 0.0 ? smoothstep( 1.02 - 0.52 * kdWet, 1.16 - 0.52 * kdWet, kdSoft.r * 0.7 + kdSoft.g * 0.55 ) : 0.0;
	// Old and new asphalt: stretches and patches of another shade, so the road does not repeat every 12 m.
	vec2 kdPatch = vec2( floor( vKdLane.x / ${ROAD.laneWidth.toFixed(2)} + 0.5 ), mod( floor( vKdLane.y * ${G.patches} ), 25.0 ) );
	vec4 kdOld = texture2D( kdNoise, vKdLane.yx * vec2( ${G.asphalt}, 0.027 ) );
	diffuseColor.rgb *= ( 0.82 + 0.4 * kdOld.g ) * ( 0.94 + 0.12 * fract( sin( dot( kdPatch, vec2( 12.99, 78.23 ) ) ) * 437.58 ) );
	// Cracks filled with tar: thin lines where a slow noise passes its middle, on some stretches only, fading at their ends.
	float kdAlong = fract( vKdLane.y * ${G.patches} );
	diffuseColor.rgb *= 1.0 - 0.42 * smoothstep( 0.0052, 0.002, abs( kdOld.r - 0.5 ) ) * step( 0.6, fract( sin( kdPatch.y * 41.3 ) * 91.7 ) ) * smoothstep( 0.0, 0.15, kdAlong ) * smoothstep( 1.0, 0.85, kdAlong ) * smoothstep( 80.0, 30.0, length( cameraPosition - vKdWorld ) );
	diffuseColor.rgb *= 1.0 - kdWet * ( 0.42 + 0.25 * kdPuddle );
	#endif
	#ifdef KD_DECOR
	// Grass: dry and lush patches, tufts near by, and beyond the rail also shade in the hollows of the noise.
	if ( abs( vKdLane.x ) > ${(ROAD.outerEdge + 0.5).toFixed(2)} ) {
		vec2 kdG = vKdLane;
		float kdFar = length( cameraPosition - vKdWorld );
		vec3 kdBig = texture2D( kdNoise, kdG * ${G.grassBig} ).rgb, kdMid = texture2D( kdNoise, kdG * ${G.grassMid} + 0.4 ).rgb, kdFine = texture2D( kdNoise, kdG * ${G.grassFine} ).rgb;
		float kdDry = smoothstep( 0.42, 0.68, kdBig.r * 0.7 + kdMid.g * 0.3 );
		diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 1.42, 1.08, 0.9 ), kdDry );
		diffuseColor.rgb *= 0.72 + 0.56 * kdMid.r;
		diffuseColor.rgb *= 1.0 + ( kdFine.b - 0.5 ) * 1.1 * smoothstep( 110.0, 6.0, kdFar );
	}
	diffuseColor.rgb *= 1.0 - kdWet * 0.22;
	#endif
	#ifdef KD_PROP
	// A reflector throws the headlights straight back (its colour is stored four times too bright, chunks.ts).
	float kdReflect = step( 1.5, max( diffuseColor.r, diffuseColor.g ) );
	diffuseColor.rgb *= 1.0 - 0.75 * kdReflect;
	#endif
`;

const FRAGMENT_LIGHT = /* glsl */`
	vec3 kdN = inverseTransformDirection( normal, viewMatrix );
	vec3 kdV = normalize( cameraPosition - vKdWorld );
	float kdHeight = KD_HEIGHT;
	vec3 kdLocal = kdLampColor * ( kdLampAt( vKdLane, kdHeight ) * ( 0.3 + 0.7 * max( kdN.y, 0.0 ) ) );
	if ( kdHead > 0.0 ) kdLocal += vec3( 1.0, 0.94, 0.82 ) * ( kdHead * kdHeadAt( vKdWorld, kdN ) );
	#ifdef KD_PROP
	kdLocal += kdReflect * kdHead * 9.0 * smoothstep( 0.9, 0.995, dot( normalize( vKdWorld - kdHeadPos ), kdHeadDir ) );
	#endif
	outgoingLight += diffuseColor.rgb * kdLocal;
	#ifdef KD_ROAD
	if ( kdWet > 0.0 ) {
		float far = length( cameraPosition - vKdWorld );
		vec4 kdRip = texture2D( kdNoise, vKdLane * ${G.ripples} + vec2( kdTime * 0.31, -kdTime * 0.27 ) ) + texture2D( kdNoise, vKdLane * ${G.ripplesToo} - vec2( kdTime * 0.21, kdTime * 0.33 ) ) - 1.0;
		vec2 kdWave = kdRip.gb * ( 0.012 + 0.03 * kdRain * kdPuddle ) * smoothstep( 90.0, 5.0, far ) + ( kdSoft.ga - 0.5 ) * 0.02 * ( 1.0 - kdPuddle );
		vec3 kdNw = normalize( vec3( kdWave.x, 1.0, kdWave.y ) + kdN * 0.0001 );
		vec3 kdR = reflect( -kdV, kdNw );
		kdR.y = abs( kdR.y );
		float kdGloss = kdWet * mix( 0.42, 1.0, kdPuddle );
		float kdFresnel = 0.03 + 0.97 * pow( 1.0 - clamp( dot( kdNw, kdV ), 0.0, 1.0 ), 5.0 );
		vec3 kdSeen = kdSkyAt( kdR );
		if ( kdMirrorOn > 0.0 ) {
			// Asphalt is rough: the picture is smeared along the view, less where water stands on it.
			vec4 kdM = kdMirrorView * vec4( vKdWorld, 1.0 );
			vec2 kdUv = kdM.xy / kdM.w * 0.5 + 0.5 + kdWave * vec2( 0.8, 0.6 );
			float kdLong = mix( 0.05, 0.014, kdPuddle ) * ( 0.7 + 0.6 * kdSoft.a );
			vec3 kdPic = texture2D( kdMirror, kdUv ).rgb * 0.34 + ( texture2D( kdMirror, kdUv + vec2( 0.0, kdLong ) ).rgb + texture2D( kdMirror, kdUv - vec2( 0.0, kdLong ) ).rgb ) * 0.22
				+ ( texture2D( kdMirror, kdUv + vec2( 0.002, kdLong * 2.1 ) ).rgb + texture2D( kdMirror, kdUv - vec2( 0.002, kdLong * 2.1 ) ).rgb ) * 0.11;
			vec2 kdRim = smoothstep( vec2( 0.0 ), vec2( 0.04 ), kdUv ) * smoothstep( vec2( 1.0 ), vec2( 0.96 ), kdUv );
			kdSeen = mix( kdSeen, kdPic, kdRim.x * kdRim.y );
		}
		// The mirrored picture already shows the lamps; what is left is their long smear on the rough asphalt.
		kdSeen += kdLampColor * ( mix( 1.5, 0.5, kdMirrorOn ) * kdLampMirror( vKdLane, 0.0, normalize( reflect( -kdV, vec3( 0.0, 1.0, 0.0 ) ) + vec3( kdWave.x, 0.0, kdWave.y ) * 0.4 ), mix( 1.3, 0.6, kdPuddle ) ) );
		float kdShare = clamp( kdFresnel * kdGloss * 1.25, 0.0, 0.92 );
		outgoingLight = outgoingLight * ( 1.0 - kdShare ) + kdSeen * kdShare;
		outgoingLight += kdSun * kdDisc * kdGloss * 0.5 * pow( max( dot( kdR, kdSunDir ), 0.0 ), mix( 60.0, 400.0, kdPuddle ) );
	}
	#endif
	#ifdef KD_PAINT
	{
		vec3 kdR = reflect( -kdV, kdN );
		float kdCoat = vKdSurface.x, kdMetal = vKdFinish.x, kdRough = vKdFinish.y, kdOpen = 1.0 - vKdFinish.z;
		float kdFacing = clamp( dot( kdN, kdV ), 0.0, 1.0 ), kdSpec = max( dot( kdR, kdSunDir ), 0.0 );
		vec3 kdLampSeen = kdLampColor * ( 1.3 * kdLampMirror( vKdLane, kdHeight, kdR, 0.12 ) );
		// Metal flakes under the lacquer: a broad picture of the surroundings in the paint's own colour.
		if ( kdMetal > 0.0 ) {
			// The flakes lie flat: looked at from the side the colour is deeper.
			vec3 kdBase = diffuseColor.rgb * mix( 0.5, 1.0, kdFacing );
			outgoingLight *= 1.0 - 0.72 * kdMetal;
			outgoingLight += kdBase * ( kdMetal * mix( 0.45, 1.0, kdOpen ) ) * ( kdAround( kdR, kdRough ) * 1.5 + kdLampSeen * ( 1.0 - kdRough ) + kdSun * ( kdDisc * ( 0.16 + 0.5 * ( 1.0 - kdRough ) ) * pow( kdSpec, mix( 180.0, 7.0, kdRough ) ) ) );
		}
		// The lacquer itself: a sharp mirror, weak from above and strong at a flat angle.
		float kdShare = ( 0.045 + 0.7 * pow( 1.0 - kdFacing, 5.0 ) ) * kdCoat * mix( 0.25, 1.0, kdOpen );
		outgoingLight = mix( outgoingLight, kdAround( kdR, 0.0 ) + kdLampSeen, min( kdShare, 0.6 ) );
		outgoingLight += kdSun * ( kdDisc * kdCoat * kdOpen * ( 0.9 * pow( kdSpec, 900.0 ) + 0.1 * pow( kdSpec, 90.0 ) ) );
		// Lamps burn by day too, as cars do now: bright enough to be seen, not to dazzle.
		outgoingLight += vec3( 2.4, 2.25, 2.0 ) * ( vKdSurface.y * max( kdCarLights, 0.42 ) ) + vec3( 1.7, 0.09, 0.05 ) * ( vKdSurface.z * max( kdCarLights, 0.34 ) );
		#ifdef KD_GLASS
		// Window glass: dark, and the more of a mirror the flatter one looks at it.
		diffuseColor.a = clamp( opacity + kdShare * 1.25 + 0.6 * pow( kdSpec, 300.0 ) * kdDisc, 0.0, 1.0 );
		#endif
	}
	#endif
`;

/** Cars: only the paint takes the car's own colour; and wheels turn by the way their car has come along the road. */
const PAINT_COLOR = /* glsl */`
	#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
	vColor = vec4( 1.0 );
	#endif
	#ifdef USE_COLOR
	vColor.rgb *= color;
	#endif
	#ifdef USE_INSTANCING_COLOR
	vColor.rgb *= mix( vec3( 1.0 ), instanceColor.rgb, surface.w );
	#endif
	vKdSurface = surface.xyz;
	vKdFinish = finish.xyz;
`;
const SPIN_NORMAL = /* glsl */`
	#ifdef KD_SPIN
	float kdC = 1.0, kdS = 0.0;
	if ( axle.z > 0.0 ) {
		float kdTurn = mod( ( instanceMatrix[ 3 ].z + kdOriginZ ) * axle.z, 6.2831853 ) * sign( instanceMatrix[ 2 ].z );
		kdC = cos( kdTurn ); kdS = sin( kdTurn );
		objectNormal.yz = vec2( kdC * objectNormal.y - kdS * objectNormal.z, kdS * objectNormal.y + kdC * objectNormal.z );
	}
	#endif
`;
const SPIN_POSITION = /* glsl */`
	#ifdef KD_SPIN
	if ( axle.z > 0.0 ) {
		vec2 kdRim = transformed.yz - axle.xy;
		transformed.yz = axle.xy + vec2( kdC * kdRim.x - kdS * kdRim.y, kdS * kdRim.x + kdC * kdRim.y );
	}
	#endif
`;

/** Plants move in the wind, more at the top, each in its own time; a storm shakes them. */
const SWAY = /* glsl */`
	// Whole turns along the road and in time, so nothing twitches when the origin moves or the clock starts again.
	float kdPhase = instanceMatrix[ 3 ].x * 0.37 + instanceMatrix[ 3 ].z * ${SWAY_PER_METRE.toFixed(7)}, kdBeat = kdTime * 0.0062831853;
	float kdSway = transformed.y * transformed.y * ( 0.0012 + 0.0032 * kdRain );
	transformed.x += kdSway * ( sin( kdBeat * 175.0 + kdPhase ) + 0.5 * sin( kdBeat * 430.0 + kdPhase * 2.0 + transformed.y ) );
	transformed.z += kdSway * 0.7 * sin( kdBeat * 143.0 + kdPhase + 1.3 );
`;

/** 'traffic': paint, with wheels the shader turns. 'glass': paint one can look through. 'plant': a prop that sways. */
export type SurfaceKind = 'road' | 'decor' | 'prop' | 'plant' | 'paint' | 'traffic' | 'glass';

/** Give a Lambert material the world's lamps, headlights and water. */
export function patchSurface<T extends THREE.MeshLambertMaterial>(material: T, kind: SurfaceKind): T {
  const defines: Record<string, string> = {};
  const paint = kind === 'paint' || kind === 'traffic' || kind === 'glass';
  if (paint) defines.KD_PAINT = '';
  else if (kind === 'prop' || kind === 'plant') defines.KD_PROP = '';
  else defines[`KD_${kind.toUpperCase()}`] = '';
  if (kind === 'traffic') defines.KD_SPIN = '';
  if (kind === 'glass') defines.KD_GLASS = '';
  if (kind === 'plant') defines.KD_SWAY = '';
  // Height over the road, for the distance to the lamps: exact enough for cars and rails, zero on the road itself.
  defines.KD_HEIGHT = kind === 'road' ? '0.0' : paint ? '1.0' : 'clamp( vKdWorld.y - cameraPosition.y + 1.6, 0.0, 8.0 )';
  material.defines = { ...(material.defines ?? {}), ...defines };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, WORLD);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX}`);
    if (kind === 'plant') shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAY}`);
    if (paint) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <color_vertex>', PAINT_COLOR)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${SPIN_NORMAL}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SPIN_POSITION}`);
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <normal_fragment_begin>', `${FRAGMENT_COLOR}\n#include <normal_fragment_begin>`)
      .replace('#include <opaque_fragment>', `${FRAGMENT_LIGHT}\n#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `kd-${kind}`;
  return material;
}

let lineFrom = Number.NaN;
let lineOf: Road | null = null;

/** Update the shared uniforms for this frame. `clock`: seconds that stop in a pause, for what moves; `runSeconds`: the run's, so everyone has the same clouds. `z`: the camera's distance along the road, `originZ`: the floating origin. */
export function updateWorld(l: Readonly<Light>, wet: number, rain: number, clock: number, runSeconds: number, road: Road, z: number, originZ: number): void {
  const w = WORLD;
  w.kdSkyTop.value.fromArray(l.skyTop);
  w.kdSkyLow.value.fromArray(l.skyLow);
  w.kdFog.value.fromArray(l.fog);
  w.kdHaze.value.fromArray(l.haze);
  w.kdSun.value.fromArray(l.sun).multiplyScalar(Math.max(l.sunPower, 0.25 * l.disc));
  w.kdSunDir.value.set(l.dirX, l.dirY, l.dirZ);
  w.kdBelow.value.fromArray(l.below).multiplyScalar(0.35 * l.ambient);
  w.kdLampColor.value.set(1, 0.7, 0.4).multiplyScalar(2.3 * l.lamps);
  w.kdDisc.value = l.disc;
  w.kdWet.value = wet < 0.02 ? 0 : wet;
  w.kdRain.value = rain;
  w.kdTime.value = clock % 1000;
  w.kdDrift.value.set(runSeconds * 0.00035, runSeconds * 0.0009);
  w.kdOriginZ.value = originZ;
  w.kdCarLights.value = l.carLights;
  w.kdNoise.value ??= noiseTexture();
  const from = roadLineFrom(z);
  w.kdRoadFrom.value = from - originZ;
  if (from !== lineFrom || road !== lineOf) {
    lineFrom = from;
    lineOf = road;
    for (let i = 0; i < ROAD_LINE.points; i++) w.kdRoadAt.value[i] = road.lateral(from + i * ROAD_LINE.step);
  }
}
