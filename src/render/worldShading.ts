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
import { lampOff } from '../world/lamps';
import { ASPHALT_INNER, BARRIER_WALLS, CORNERS } from '../world/chunkGeometry';
import { ROAD, ROAD_LINE, roadLineFrom, type Road } from '../world/road';
import { BRIDGE, NEAR_WORKS, TUNNEL, worksAround } from '../world/works';
import type { Light } from './atmosphere';
import { FLESH_PARS, FLESH_VERTEX_PARS, fleshVertex } from './flesh';
import { noiseTexture } from './noise';
import { DROPS, DROPS_BEND, dropsGlint, DROPS_LENS, DROPS_PARS, DROPS_SHARE, DROPS_STEPS, onCar } from './paintDrops';
import { FLAKE_PARS, FLAKE_STEPS, PAINT_MADE, PAINT_UNIFORMS, type PaintUniforms } from './paints';
import { BADGE_SETS, BEACON_LIGHT, BEACONS, POLICE_COLOR, POLICE_VERTEX } from './policeGlsl';
import { SKIN_PARS, SKIN_STEPS, SKIN_VERTEX, SKIN_VERTEX_PARS, type SkinUniforms } from './skins';
import { DECK_COLOR, TUBE_LAMPS, TUBE_LIGHT, WORKS_COLOR } from './worksGlsl';

/**
 * Distance between street lamps, their height, and how far the arms reach from the median, metres; and how bright they are: a fifth less
 * reaches road and cars than before the moods (2.3 with the film curve of then; moods.test.ts). Some do not burn: world/lamps.ts.
 */
export const LAMP = { spacing: 50, height: 9.8, arm: 2.1, light: 2.07 };
/** A reflector: its height on its post, its size (chunks.ts), and how many pixels it is wide at least. */
export const REFLECTOR = { y: 0.72, wide: 0.07, high: 0.17, pixels: 2.2 } as const;

/**
 * The thin edge of light round a car: what its lacquer and rounded edges catch of the sky, of the moon and of a low sun behind it. `night`: by night, when a
 * dark car would else be lost against a dark road; `day`: hardly any, or white and yellow cars would glow; `sun`: before a low sun; `behind`: the headlights of
 * the car behind on our back. 0 switches each off.
 */
export const RIM = { night: 2.2, day: 0.05, sun: 0.5, behind: 1 };
/** How much of what stands round it a car mirrors in the shadow of a bridge or a truck: the road beside it lies in the shadow, too. */
const SHADED = 0.62;
/** The low beam (kdHeadAt): how high its edge lies over the direction the lamps point, as a slope, how steep and how far it rises toward the verge, and what is left of the light above it. */
export const BEAM = { edge: 0.046, kink: 0.27, rise: 0.17, spill: 0.1 } as const;
/**
 * What really stands round a car, as it mirrors it on High (liveMirror.ts): pixels along one side of its picture, how far from the middle of the road the woods and houses are taken to stand,
 * how much of the made-up dark line at the horizon is left beside it, and from where to where it goes over into what is made up, metres from the car it is drawn for.
 * So that the paint shines as it does under an open sky: what stands there is taken to be about as bright as the sky it hides (`lift`, so many times brighter at most), a part of the sky shines through it (`sky`),
 * it stands out from what is round it by so much more (`crisp`), and this much of the line of light along the shoulder goes where it stands (`shoulder`). At night it is as dark as the sky or darker, and hides next to nothing (`night`: the part of the sky then).
 */
export const LIVE = { size: 256, woods: 22, line: 0.5, near: 12, far: 26, lift: 1.08, most: 3.6, sky: 0.38, night: 0.9, crisp: 1, shoulder: 0.3 } as const;
/** How strong each part of the night is; 0 switches it off. */
export const AT_NIGHT = {
  /** Street lamps ahead stand on dry asphalt as long soft streaks. */
  streaks: 1,
  /** A road that is only damp shines more at night than its water alone would make it. */
  damp: 0.9,
  /** The painted lines throw the light of lamps and headlights back. */
  beads: 0.35,
  /** The light of each lamp comes from where it hangs, and runs over a car as it passes. (So much that rear, roof and bonnet get a fifth less than before on the whole, as the road does.) */
  sweep: 0.7,
};

/**
 * How often the noise repeats per metre in the patterns on road and grass. The shader has the distance along the road
 * only up to whole kilometres (the floating origin moves by those), so each is a whole number of turns per 1000 m:
 * then a pattern goes on across chunks and origin shifts, and comes back after a kilometre.
 */
export const GROUND_SCALES = { puddles: 0.013, patches: 1 / 40, asphalt: 0.009, stonesA: 0.7, stonesB: 1.1, stonesC: 1.9, stonesD: 0.9, clouds: 0.002, fields: 0.008, grassBig: 0.004, grassMid: 0.029, grassFine: 0.31, ripples: 0.37, ripplesToo: 0.23 } as const;
const G = Object.fromEntries(Object.entries(GROUND_SCALES).map(([k, v]) => [k, v.toFixed(4)])) as Record<keyof typeof GROUND_SCALES, string>;
/** Plants beside each other sway in different phases: radians per metre along the road, whole turns per 1000 m. */
/** The square round the car in which the sun throws shadows: half its side, and from where to where along the light, metres. */
export const SUN_BOX = { half: 22, near: 1, far: 640 } as const;
/** Over this share of the square they fade out toward its rim. */
export const SUN_RIM = 0.07;
export const SWAY_PER_METRE = (33 * 2 * Math.PI) / 1000;

/** So many posts of street lamps light the air in front of the camera. */
export const LIT_POSTS = 3;

/**
 * The air before the camera cut into cells (airVolume.ts): how many depths lie side by side in one row of its picture, how thick the first ones are (`near`: the greater, the more even) and how far the last begins, metres.
 * `most`: the most that the banks of fog on the way can add (its light falls to 1 / e at 1), far off, and `ahead`: as far as `stop` metres, in which one has to be able to stop from 150 km/h.
 */
export const VOLUME = { columns: 8, near: 4, far: 260, most: 1.4, ahead: 0.3, stop: 96 } as const;

const v3 = () => ({ value: new THREE.Vector3() });
/** Shared by every patched material and by the sky, rain and glow shaders. */
export const WORLD = {
  kdSkyTop: v3(), kdSkyMid: v3(), kdSkyLow: v3(), kdFire: v3(), kdFireDir: v3(), kdCloudDir: { value: new THREE.Vector2() }, kdFog: v3(), kdHaze: v3(), kdSun: v3(), kdSunDir: v3(), kdBelow: v3(), kdLampColor: v3(), kdDark: { value: 0 },
  /** The floating origin along the road, for wheels that turn by the way travelled. */
  kdOriginZ: { value: 0 },
  /** How far the clouds have come, in turns of the noise, and how much of the sun they take from the land below. */
  kdDrift: { value: new THREE.Vector2() }, kdShade: { value: 0 },
  /** Mist: how thick at its foot (0: none), one over how high it stands, and the height of its foot. */
  kdMist: v3(),
  /** 1 on Mid and High: detail that Low does without. A number, not a second set of shaders: a lower level can come in the middle of a drive. */
  kdFine: { value: 0 },
  /** 1 on Mid and High: light goes into skin (flesh.ts). */
  kdFlesh: { value: 0 },
  /** Light in the air, in rain and fog at night: how much of it (0: none is worked out); and the street lamps round the camera, x y z and how much each counts. */
  kdAirLit: { value: 0 }, kdPosts: { value: Array.from({ length: LIT_POSTS }, () => new THREE.Vector4()) },
  /** Fog with a body (airVolume.ts): its picture, one pixel of the screen and half a cell, how many cells deep (0: there is none), and how much clearer the air is between its banks. */
  kdVolume: { value: null as THREE.Texture | null }, kdVolumeAt: { value: new THREE.Vector4() }, kdVolumeDeep: { value: 0 }, kdVolumeThin: { value: 0 },
  /** The headlights of the car behind ours: their place, and how strong they shine on our back, 0: nobody is there (roadLights.ts). */
  kdBehind: { value: new THREE.Vector4() },
  /** 1: cars have their edge of light (RIM); 0 on Low, which has no time for it. */
  kdEdgeOn: { value: 1 },
  /** How wide one pixel of the picture is, one metre away: a reflector is never drawn smaller than about that. */
  kdPixel: { value: 0 },
  /** Height of the road where the camera is. */
  kdRoadY: { value: 0 },
  /** How pale the finished picture is (tone.ts). */
  kdPale: { value: 0 },
  kdDisc: { value: 1 }, kdWet: { value: 0 }, kdRain: { value: 0 }, kdTime: { value: 0 }, kdCarLights: { value: 0 },
  /** The road's centre line around the camera, for everything that stands beside it (road.ts roadLineAt). */
  kdRoadAt: { value: new Float32Array(ROAD_LINE.points) }, kdRoadFrom: { value: 0 },
  kdHeadPos: v3(), kdHeadDir: v3(), kdHead: { value: 0 },
  /** How much of our own beam shows in fog and rain, 0..1: none from ahead of a car that has no white lamps. */
  kdBeamSeen: { value: 1 },
  /** Height of the sea near by (sea.ts), far below everything where there is none. */
  kdSea: { value: -1e5 },
  /** The beach: from here to there along the road (floating origin), on this side of it. */
  kdShore: { value: new THREE.Vector3(0, 0, 1) },
  /** The web of cracks in a windscreen (glass.ts). */
  kdCracks: { value: null as THREE.Texture | null },
  kdNoise: { value: null as THREE.Texture | null },
  /** The mirrored picture, the camera it was drawn with, and whether there is one this frame (reflection.ts). */
  /** Tunnels and high bridges near by (updateWorks, worksGlsl.ts): how far one sees in the first (0: none), whether there is one of the others, and the two nearest of each. */
  kdTubes: { value: 0 }, kdDecks: { value: 0 }, kdTube: { value: Array.from({ length: NEAR_WORKS }, () => new THREE.Vector4()) }, kdDeck: { value: Array.from({ length: NEAR_WORKS }, () => new THREE.Vector4()) }, kdTubeColor: v3(),
  /** Police (policeGlsl.ts): the paint of their cars, how many light bars are near (0: none is worked out), where each is and how far it reaches (one over the square of it), and its light in this moment. */
  kdLivery: { value: null as THREE.Texture | null }, kdBeacons: { value: 0 }, kdBeaconAt: { value: Array.from({ length: BEACONS }, () => new THREE.Vector4()) }, kdBeaconLit: { value: Array.from({ length: BEACONS }, () => new THREE.Vector3()) },
  /** The sun's shadows far ahead (farShadows.ts): the nearer map and the wide one, the way from the world into each; how much of a shadow each draws (0: there is none) and how wide one of its pixels is, metres. */
  kdFarMap: { value: null as THREE.Texture | null }, kdWideMap: { value: null as THREE.Texture | null }, kdFarAt: { value: new THREE.Matrix4() }, kdWideAt: { value: new THREE.Matrix4() }, kdFarOn: { value: new THREE.Vector4(0, 0, 1, 1) }, kdFarCars: { value: 0 },
  kdMirror: { value: null as THREE.Texture | null }, kdMirrorView: { value: new THREE.Matrix4() }, kdMirrorOn: { value: 0 }, kdSmear: { value: 1 },
  /** What stands round the car the camera is with (liveMirror.ts): its picture, the middle of it and how much it counts (0: there is none), where each face was drawn from, and the height of the road there.
   * And the nearest car on either side of it, +x and -x: where its near flank stands, its middle along the road and half its length (below 0: there is none). */
  kdLive: { value: null as THREE.Texture | null }, kdLiveMid: { value: new THREE.Vector4() }, kdLiveFrom: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) }, kdLiveRoad: { value: 0 }, kdLiveNext: { value: [new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, -1)] },
  /** Rain on the cars (paintDrops.ts). */
  ...DROPS,
};

/**
 * kdDome( d ): the clear sky in direction d, from its colour at the horizon over the one half way down to the one overhead.
 * kdGlow( d ): what the air in direction d has of the sun and of the fire along the horizon under it, for the sky and for all that lies far off.
 */
export const SUN_GLOW = /* glsl */`
uniform vec3 kdSkyMid, kdFire, kdFireDir;
vec3 kdDome( vec3 d ) {
	float u = sqrt( clamp( d.y, 0.0, 1.0 ) );
	return mix( mix( kdSkyLow, kdSkyMid, u ), mix( kdSkyMid, kdSkyTop, u ), u );
}
vec3 kdGlow( vec3 d ) {
	// (After sunset the light comes from the moon, and the fire is still where the sun went down.)
	float s = max( dot( d, kdSunDir ), 0.0 ), f = max( dot( d, kdFireDir ), 0.0 );
	vec3 fire = kdFire * ( f * f );
	s *= s; s *= s;
	float t = s * s;
	return kdSun * ( kdDisc * ( 0.05 * s + 0.12 * t * t ) ) + fire;
}
`;

/**
 * kdAirLight( r, t ): what rain and fog show of the lamps and of the own headlights, along the way from the camera in
 * direction r as far as t metres. Nothing is stepped through for a lamp that shines down: the sum along a straight way has
 * an exact answer. The beam takes a few samples, evenly spread as seen from the headlights, where the light is.
 */
export const AIR_LIGHT = /* glsl */`
uniform vec4 kdPosts[ ${LIT_POSTS} ];
uniform float kdAirLit, kdBeamSeen;
${BEACON_LIGHT}float kdLampAir( vec4 lamp, vec3 r, float t ) {
	vec3 q = cameraPosition - lamp.xyz;
	float from = 0.0, to = t;
	if ( q.y > 0.0 ) { if ( r.y > -0.0001 ) return 0.0; from = - q.y / r.y; }
	else if ( r.y > 0.0001 ) to = min( t, - q.y / r.y );
	if ( to <= from || lamp.w <= 0.0 ) return 0.0;
	float b = dot( q, r ), h = dot( q, q ) - b * b + 2.6, v = q.y - b * r.y, u0 = from + b, u1 = to + b;
	return lamp.w * max( ( r.y - v * u1 / h ) * inversesqrt( u1 * u1 + h ) - ( r.y - v * u0 / h ) * inversesqrt( u0 * u0 + h ), 0.0 );
}
float kdBeamAir( vec3 r, float t ) {
	vec3 q = kdHeadPos - cameraPosition;
	float mid = dot( q, r ), off = max( sqrt( max( dot( q, q ) - mid * mid, 0.0 ) ), 0.35 ), a = atan( - mid / off ), b = atan( ( t - mid ) / off ), sum = 0.0;
	for ( int i = 0; i < 3; i ++ ) {
		vec3 u = normalize( r * ( mid + off * tan( mix( a, b, ( float( i ) + 0.5 ) / 3.0 ) ) ) - q );
		sum += smoothstep( 0.86, 0.995, dot( u, kdHeadDir ) ) * smoothstep( 0.085, 0.015, u.y - kdHeadDir.y );
	}
	return sum * ( b - a ) / ( 3.0 * off );
}
vec3 kdAirLight( vec3 r, float t ) {
	float lamps = ${Array.from({ length: LIT_POSTS }, (_, i) => `kdLampAir( kdPosts[ ${i} ], r, t )`).join(' + ')};
	vec3 sum = kdLampColor * lamps + vec3( 1.0, 0.94, 0.82 ) * ( kdHead * kdBeamSeen * 0.16 * kdBeamAir( r, t ) );
	if ( kdBeacons > 0.0 ) sum += kdBeaconAir( r, t ) * 0.07;
	return kdAirLit * sum;
}
/** Where cell k of \`deep\` begins, metres from the camera. */
float kdDepthOf( float k, float deep ) { return ${VOLUME.near.toFixed(1)} * ( exp2( k / deep * ${Math.log2(1 + VOLUME.far / VOLUME.near).toFixed(5)} ) - 1.0 ); }
`;

/** Reading the air from its picture. kdVolumeOf( t ): the light from the camera to t metres, and how much fog the banks on the way add. */
export const AIR_READ = /* glsl */`
uniform highp sampler2D kdVolume;
uniform vec4 kdVolumeAt;
uniform float kdVolumeDeep, kdVolumeThin;
vec4 kdVolumeCell( float k ) {
	float row = floor( k * ${(1 / VOLUME.columns).toFixed(5)} );
	vec2 at = clamp( gl_FragCoord.xy * kdVolumeAt.xy, kdVolumeAt.zw, 1.0 - kdVolumeAt.zw );
	return textureLod( kdVolume, ( vec2( k - ${VOLUME.columns.toFixed(1)} * row, row ) + at ) / vec2( ${VOLUME.columns.toFixed(1)}, kdVolumeDeep * ${(1 / VOLUME.columns).toFixed(5)} ), 0.0 );
}
vec4 kdVolumeOf( float t ) {
	float s = min( log2( 1.0 + t * ${(1 / VOLUME.near).toFixed(5)} ) * kdVolumeDeep * ${(1 / Math.log2(1 + VOLUME.far / VOLUME.near)).toFixed(6)}, kdVolumeDeep ), k = min( floor( s ), kdVolumeDeep - 1.0 );
	vec4 end = kdVolumeCell( k );
	return ( k > 0.5 ? mix( kdVolumeCell( k - 1.0 ), end, s - k ) : end * s );
}
`;

/** Which posts burn: kdBurns( number of the post, counted from the origin of the scene ); kdBurnsAt( z ): between two of them it goes over from one to the other. */
export const BURNS_GLSL = /* glsl */`
uniform uint kdDark; // (a bit for each post that is off; asked for every pixel, so there is one word of them)
float kdBurns( float n ) { return 1.0 - float( ( kdDark >> ( uint( int( n ) ) & 31u ) ) & 1u ); }
float kdBurnsAt( float z ) {
	float n = floor( z * ${(1 / LAMP.spacing).toFixed(4)} ), past = z * ${(1 / LAMP.spacing).toFixed(4)} - n - 0.5;
	return mix( kdBurns( n ), kdBurns( n + sign( past ) ), 4.0 * abs( past * past * past ) );
}
`;

/**
 * The far shadows (farShadows.ts) and what a car mirrors of the world (liveMirror.ts) are in the shaders of High and in no others: switched off by a number alone the shadows still took a fifth of every picture on a chip without memory of its own.
 * A change makes every shader anew, so it waits for a calm moment (quality.ts, withShadersOf).
 */
let rich = false;
const asked = new Set<THREE.Material>();
export function setRichShaders(on: boolean): void {
  if (on === rich) return;
  rich = on;
  for (const m of asked) m.needsUpdate = true;
}
/** For a material that has one of them, when it has its shader: on High KD_FAR, and with `live` KD_LIVE. */
export function richly<T extends THREE.Material>(material: T, live = false): T {
  const defines = `#define KD_FAR\n${live ? '#define KD_LIVE\n' : ''}`;
  const before = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    if (!rich) return;
    shader.vertexShader = defines + shader.vertexShader;
    shader.fragmentShader = defines + shader.fragmentShader;
  };
  material.customProgramCacheKey = () => `${key.call(material)}${rich ? '-rich' : ''}`;
  asked.add(material);
  material.addEventListener('dispose', () => asked.delete(material));
  return material;
}

/** With the far maps a low sun throws its shadows as if it stood this high, the sine of it (scene.ts, thrownFrom). */
export const THROWN_FROM = 0.34;
/** Over this share of a far map its shadows fade out toward its rim. */
const FAR_RIM = 0.05;
/** kdMapped( p, low ): how much of the sun's shadow the far maps draw at the world point p; what is drawn there as a sheet as well goes by as much. `low`: cars, bushes and stones are in the nearer map only. */
export const FAR_PARS = /* glsl */`
#if defined( USE_SHADOWMAP ) && defined( KD_FAR )
uniform mat4 kdFarAt, kdWideAt;
uniform vec4 kdFarOn;
uniform float kdFarCars; // 1: cars are in the nearer of the far maps
float kdInMap( vec3 c ) { vec3 r = min( c, 1.0 - c ); return smoothstep( 0.0, ${FAR_RIM.toFixed(2)}, min( min( r.x, r.y ), r.z * 4.0 ) ); }
float kdMapped( vec3 p, bool low ) {
	float share = kdFarOn.x > 0.0 ? kdFarOn.x * kdInMap( ( kdFarAt * vec4( p, 1.0 ) ).xyz ) : 0.0;
	return low || kdFarOn.y <= 0.0 ? share : max( share, kdFarOn.y * kdInMap( ( kdWideAt * vec4( p, 1.0 ) ).xyz ) );
}
#endif
`;
/**
 * kdFarSun( p, n, high ): how much of the sun gets past what stands far off, at the world point p of a surface that faces n. `high`: only what stands more than so many metres before it, along the light, is asked for.
 * A pixel of the picture covers a long piece of the road far ahead: the four looks are spread over it, or thin shadows would crawl there. All of them lie on the surface itself, so none needs a margin of its own.
 */
const FAR_SHADOW = /* glsl */`${FAR_PARS}
#if defined( USE_SHADOWMAP ) && defined( KD_FAR )
uniform sampler2DShadow kdFarMap, kdWideMap;
float kdFarLooks( sampler2DShadow map, vec3 c, vec3 a, vec3 b ) {
	return 0.25 * ( textureLod( map, c - 1.5 * a + b, 0.0 ) + textureLod( map, c - 0.5 * a - b, 0.0 ) + textureLod( map, c + 0.5 * a + b, 0.0 ) + textureLod( map, c + 1.5 * a - b, 0.0 ) );
}
vec3 kdThrown() { return vec3( kdSunDir.x, max( kdSunDir.y, ${THROWN_FROM.toFixed(2)} ), kdSunDir.z ); } // the way to where these shadows come from
float kdFarSun( vec3 p, vec3 n, float high ) {
	if ( kdFarOn.x + kdFarOn.y <= 0.0 ) return 1.0;
	vec3 look = p - cameraPosition;
	float t = length( look ), down = dot( look, n ), lit = 1.0;
	vec3 along = look - n * down;
	along *= inversesqrt( max( dot( along, along ), 0.0001 ) );
	vec3 beside = cross( n, along ), from = p + kdThrown() * high, c = ( kdFarAt * vec4( from, 1.0 ) ).xyz;
	float wide = 0.25 * t * kdPixel, far = min( wide * t / max( abs( down ), 0.02 * t + 0.01 ), 2.0 ), within = kdFarOn.x > 0.0 ? kdInMap( c ) : 0.0;
	if ( within < 1.0 && kdFarOn.y > 0.0 ) {
		vec3 d = ( kdWideAt * vec4( from, 1.0 ) ).xyz;
		float share = kdFarOn.y * kdInMap( d );
		if ( share > 0.0 ) lit = mix( 1.0, kdFarLooks( kdWideMap, d, mat3( kdWideAt ) * along * max( far, 0.9 * kdFarOn.w ), mat3( kdWideAt ) * beside * max( wide, 0.9 * kdFarOn.w ) ), share );
	}
	if ( within > 0.0 ) lit = mix( lit, mix( 1.0, kdFarLooks( kdFarMap, c, mat3( kdFarAt ) * along * max( far, 0.9 * kdFarOn.z ), mat3( kdFarAt ) * beside * max( wide, 0.9 * kdFarOn.z ) ), kdFarOn.x ), within );
	return lit;
}
#endif
`;

/** The world's light as shader functions: kdSkyAt, kdLampAt, kdHeadAt; and kdInAir, the air in between. */
export const PARS = /* glsl */`
uniform vec3 kdSkyTop, kdSkyLow, kdFog, kdSun, kdSunDir, kdBelow, kdLampColor, kdHeadPos, kdHeadDir, kdMist;
uniform float kdDisc, kdWet, kdRain, kdTime, kdHead, kdCarLights, kdSea, kdFine, kdRoadY;
uniform vec4 kdBehind;
uniform float kdEdgeOn;
uniform float kdPixel;
uniform vec3 kdShore;
uniform vec2 kdDrift;
uniform sampler2D kdNoise;
#ifdef KD_ROAD
uniform float kdDecks;
uniform vec4 kdDeck[ 2 ];
uniform sampler2D kdMirror;
uniform mat4 kdMirrorView;
uniform float kdMirrorOn, kdSmear;
#endif
varying vec3 vKdWorld;
varying vec2 vKdLane;
#ifdef KD_STILL
uniform sampler2D kdLivery;
#endif
#ifdef KD_DECOR
varying float vKdGround;
#endif
#ifdef KD_WORKS
varying vec3 vKdBuilt;
#endif
#ifdef KD_LEAF
varying vec4 vKdLeaf;
#endif
#ifdef KD_TOWN
varying vec3 vKdWall;
flat varying vec3 vKdFace; // (the same all over a wall: a rounding edge would sparkle)
flat varying float vKdHouse;
#endif
#ifdef KD_SCREEN
uniform sampler2D kdCracks;
varying vec3 vKdDamage;
varying vec2 vKdPane;
#endif

${SUN_GLOW}${AIR_LIGHT}${AIR_READ}${TUBE_LIGHT}${FAR_SHADOW}
/** A colour c at the world point p as it looks from here: \`air\` in front of it, \`far\` 0..1 by the distance alone, and mist that lies on the low ground. */
vec3 kdInAir( vec3 p, vec3 c, vec3 air, float far ) {
	vec3 w = p - cameraPosition;
	float t = max( length( w ), 0.01 );
	// In a tunnel the air is clear: what is far off there is dark, not hazy.
	vec3 kdIndoors = kdCover > 0.0 ? mix( c, kdTubeColor * 0.3, smoothstep( 0.35 * kdTubes, kdTubes, t ) ) : c;
	if ( kdCover >= 1.0 ) return kdIndoors;
	if ( kdMist.x > 0.0 ) {
		// Thinner with the height: how much of it lies along the way has an exact answer.
		float x = clamp( w.y * kdMist.y, -1.2, 8.0 ); // (from 10 m down it gets no thicker: a deep valley is not full of it)
		float thick = kdMist.x * exp( - clamp( ( cameraPosition.y - kdMist.z ) * kdMist.y, -2.0, 8.0 ) ) * t * ( abs( x ) > 0.001 ? ( 1.0 - exp( - x ) ) / x : 1.0 - 0.5 * x );
		far = 1.0 - exp( - min( thick, 8.0 ) ) * ( 1.0 - far );
	}
	vec3 lit = vec3( 0.0 );
	// (Low has neither shadows nor this fog, and does not carry the code for it.)
	#ifdef USE_SHADOWMAP
	if ( kdVolumeDeep > 0.0 ) {
		vec4 body = kdVolumeOf( t );
		// (Between the banks the air is clearer than it was; and however many lie on the way, they add no more than VOLUME says: near enough to matter whatever stands on the road is seen through the thickest.)
		if ( kdVolumeThin > 0.0 ) far = 1.0 - pow( max( 1.0 - far, 0.0 ), 1.0 - kdVolumeThin ) * exp( - body.a / ( 1.0 + body.a / mix( ${VOLUME.ahead.toFixed(2)}, ${VOLUME.most.toFixed(2)}, smoothstep( ${VOLUME.stop.toFixed(1)}, ${(2 * VOLUME.stop).toFixed(1)}, t ) ) ) );
		lit = body.rgb;
	}
	#endif
	#ifndef KD_GLASS
	if ( kdVolumeDeep <= 0.0 && kdAirLit > 0.0 ) lit = kdAirLight( w / t, t );
	#endif
	c = mix( c, air + kdGlow( w / t ), far );
	#ifndef KD_GLASS
	c += lit;
	#endif
	return kdCover > 0.0 ? mix( c, kdIndoors, kdCover ) : c;
}
/** Colour of the sky in direction d, without clouds and disc; of the vault for a place in a tunnel. */
vec3 kdSkyAt( vec3 d ) {
	if ( kdCover >= 1.0 ) return kdTubeSeen( d );
	float toSun = max( dot( d, kdSunDir ), 0.0 ), toFire = max( dot( d, kdFireDir ), 0.0 );
	vec3 c = kdDome( d ) + kdSun * kdDisc * ( 0.035 * pow( toSun, 6.0 ) ) + kdFire * ( toFire * toFire * max( 1.0 - 3.0 * d.y, 0.0 ) );
	c = mix( kdBelow, c, smoothstep( -0.12, 0.02, d.y ) );
	return kdCover > 0.0 ? mix( c, kdTubeSeen( d ), kdCover ) : c;
}
float kdInSun = 1.0; // how much of the sun gets past whatever stands between (kdCarShadow, kdSunShadow, kdFarSun)
#ifdef KD_PAINT
float kdUnder = 1.0; // the same just above the roof: 0 under a bridge, on every side of the car
/** How much of its surroundings a car mirrors where it lies in a shadow: the less the more sun there is to be shaded from (none in a tunnel, little in rain and by the moon). */
float kdDimmed() { return 1.0 - ${(1 - SHADED).toFixed(2)} * ( 1.0 - kdUnder ) * kdSunShare * min( kdSun.g, 1.0 ); }
float kdLiveNight() { return min( kdLampColor.g, 1.0 ) * ( 1.0 - kdCover ); }
float kdLiveHere = 0.0, kdLiveBlur = 0.0, kdLiveHid = 0.0; // how much it counts here, which level of it has pixels as big as the ones it is seen in, and how much of the sky it hid where it was last asked
#ifdef KD_LIVE
uniform samplerCube kdLive;
uniform vec4 kdLiveMid;
uniform vec3 kdLiveFrom[ 6 ], kdLiveNext[ 2 ];
uniform float kdLiveRoad;
/** What really stands in direction d, over c, what is made up there (up: the sky alone). The ray goes as far as the wall in the middle, the rail or the woods beside the road, and is looked for from where that face was drawn. */
vec3 kdLiveOver( vec3 c, vec3 up, vec3 d, float rough, float live ) {
	float own = abs( vKdBeside ), away = max( abs( d.x ), 0.03 ), high = max( vKdWorld.y - kdLiveRoad, 0.05 );
	bool inward = d.x * vKdBeside < 0.0;
	float t = ( inward ? own - ${BARRIER_WALLS[0].halfWidth.toFixed(2)} : ${(-BARRIER_WALLS[2].offset - BARRIER_WALLS[2].halfWidth).toFixed(2)} - own ) / away;
	if ( t < 0.0 || high + d.y * t > 0.85 ) t = max( ( inward ? own : - own ) + mix( ${LIVE.woods.toFixed(1)}, ${(ROAD.outerEdge + 0.2).toFixed(1)}, kdCover ), 1.0 ) / away;
	t = min( t, mix( 3.0 / max( d.y - 0.6, 0.02 ), 6.6 / max( d.y, 0.05 ), kdCover ) ); // (what is overhead is near: bridges, signs, the arms of the lamps; a tunnel has its vault there)
	if ( d.y < 0.0 ) t = min( t, high / - d.y );
	vec3 to = vKdWorld + d * min( t, 150.0 ), m = to - kdLiveMid.xyz, a = abs( m );
	int face = a.x > max( a.y, a.z ) ? ( m.x > 0.0 ? 0 : 1 ) : a.y > a.z ? ( m.y > 0.0 ? 2 : 3 ) : ( m.z > 0.0 ? 4 : 5 );
	to -= kdLiveFrom[ face ];
	float level = clamp( max( kdLiveBlur, ${(Math.log2(LIVE.size) + 2 * Math.log2(1.16)).toFixed(2)} + 2.0 * log2( rough + 0.01 ) ), 0.0, 5.0 );
	// (wide: the same, so blurred that it says only how bright all that is that stands about there.)
	vec4 seen = textureLod( kdLive, to, level ), wide = textureLod( kdLive, to, max( level, ${(Math.log2(LIVE.size) - 2).toFixed(1)} ) );
	const vec3 bright = vec3( 0.3, 0.5, 0.2 );
	float lift = clamp( ${LIVE.lift.toFixed(2)} * dot( up, bright ) * wide.a / max( dot( wide.rgb, bright ), 0.0001 ), 1.0, ${LIVE.most.toFixed(2)} );
	float hides = mix( ${(1 - LIVE.sky).toFixed(2)}, ${(1 - LIVE.night).toFixed(2)}, kdLiveNight() );
	vec3 sharp = c * ( 1.0 - hides * seen.a ) + min( seen.rgb * lift, 4.0 ), soft = c * ( 1.0 - hides * wide.a ) + min( wide.rgb * lift, 4.0 );
	kdLiveHid = seen.a * live;
	return mix( c, max( sharp + ( sharp - soft ) * ${LIVE.crisp.toFixed(2)}, 0.0 ), live );
}
#endif
/** What stands around a car, as its paint shows it: sky with its clouds, a dark line of trees and hills that slides by as the car drives, the road; roughness blurs it. */
vec3 kdAround( vec3 d, float rough ) {
	float w = mix( 0.012, 0.45, rough );
	vec3 up = kdSkyAt( vec3( d.x, max( d.y, 0.02 ), d.z ) ), road = ( kdBelow * 1.5 + kdSun * ( 0.085 * kdDisc * kdSunShare * max( kdSunDir.y, 0.0 ) ) ) * ( 1.0 - kdCover ) + kdTubeColor * ( 0.3 * kdCover );
	float line;
	if ( kdFine > 0.0 ) {
		// As if it all stood 15 m beside the road.
		float past = vKdWorld.z + clamp( d.z / max( abs( d.x ), 0.05 ), -6.0, 6.0 ) * 15.0;
		float soft = 1.0 + 4.0 * rough;
		#ifdef KD_COAT
		soft += 3.5 * smoothstep( 0.75, 0.2, abs( d.x ) ); // (toward front and rear it is squeezed together: on a bright boot lid it was streaks)
		#endif
		line = 0.42 * ( textureLod( kdNoise, vec2( past * 0.011, d.x > 0.0 ? 0.2 : 0.7 ), soft ).g - 0.42 );
		float cloud = textureLod( kdNoise, d.xz / ( max( d.y, 0.0 ) + 0.14 ) * 0.055 + kdDrift, 1.0 + 5.0 * rough ).r;
		up = mix( up, kdSkyLow * 0.85 + kdSun * 0.09, 0.7 * ( 1.0 - kdCover ) * smoothstep( 0.48, 0.66, cloud ) * smoothstep( 0.02, 0.25, d.y ) );
	} else line = 0.035 * sin( d.x * 9.0 + d.z * 5.0 ) + 0.015 * sin( d.x * 31.0 - d.z * 23.0 );
	float band = ( d.y - 0.05 - line ) / ( 0.085 + w );
	float live = kdLiveHere * ( 1.0 - smoothstep( 0.55, 0.9, rough ) );
	#ifdef KD_LIVE
	live *= smoothstep( 4.2, 2.9, dot( vKdWorld - kdLiveMid.xyz, d ) ); // (away from the car it was drawn for, another car would mirror itself)
	#endif
	kdLiveHid = 0.0;
	vec3 c = mix( road, up, smoothstep( -w, w, d.y ) ) * ( ( 1.0 - 0.72 * ( 1.0 - ${(1 - LIVE.line).toFixed(2)} * live ) * ( 1.0 - rough ) * exp( - band * band ) ) * mix( kdDimmed(), 1.0, live * smoothstep( -w, w, d.y ) ) );
	#ifdef KD_LIVE
	// (What throws the shadow a car lies in is itself in the picture: only the road is still darker for it.)
	if ( live > 0.0 ) c = kdLiveOver( c, up, d, rough, live );
	#endif
	return c;
}
#ifdef KD_GLOSS
/**
 * The same as the polished paint of a show car has it: near by the road with its lines, the wall in the middle and the rail outside, each where it stands, so that they run along
 * the doors as the car drives; and what is bright in the sky brighter still, as it is beside a screen's white.
 */
float kdOverRoad = 0.6; // how high over the road the place is
vec3 kdPolished( vec3 d, float rough ) {
	vec3 c = kdAround( d, rough );
	if ( kdFine > 0.0 && kdCover < 1.0 && rough < 0.6 ) {
		float high = kdOverRoad, own = abs( vKdBeside ), out_ = d.x * sign( vKdBeside ), clear = ( 1.0 - kdCover ) * ( 1.0 - rough * 1.6 );
		vec3 lit = kdSkyLow * 0.62 + kdSkyTop * 0.2 + kdSun * ( 0.3 * kdDisc * kdSunShare * kdInSun * max( kdSunDir.y, 0.15 ) );
		if ( d.y < -0.012 ) {
			float t = high / - d.y, x = own + out_ * t, wide = 0.075 + 0.012 * t + rough * 0.25, fade = clear * smoothstep( 46.0, 10.0, t ) * step( 0.6, x );
			vec2 at = abs( x - vec2( ${(ROAD.innerEdge + ROAD.laneWidth).toFixed(2)}, ${(ROAD.innerEdge + 2 * ROAD.laneWidth).toFixed(2)} ) );
			float dash = smoothstep( 1.5 + wide, 1.5 - wide, abs( mod( vKdWorld.z + d.z * t, 12.0 ) - 1.5 ) );
			vec2 line = smoothstep( vec2( wide * 1.5 ), vec2( wide * 0.4 ), at );
			#ifdef KD_COAT
			fade *= smoothstep( 0.35, 0.7, abs( d.x ) ); // (they run along the doors; on a bright boot lid they looked like scratches)
			#endif
			c = mix( c, lit * 0.8, max( line.x, line.y ) * dash * fade * ( 1.0 - kdLiveHid ) ); // (only the dashes: a line without an end looks like a stripe painted on the car)
		}
		float away = abs( out_ );
		if ( away > 0.06 ) {
			bool inward = out_ < 0.0;
			float t = ( inward ? own - ${BARRIER_WALLS[0].halfWidth.toFixed(2)} : ${(-BARRIER_WALLS[2].offset - BARRIER_WALLS[2].halfWidth).toFixed(2)} - own ) / away, y = high + d.y * t, edge = 0.012 + 0.006 * t + 0.3 * rough;
			if ( t > 0.0 && t < 60.0 ) {
				float wall = inward ? smoothstep( - edge, edge, y ) * smoothstep( ${(2 * BARRIER_WALLS[0].halfHeight).toFixed(2)} + edge, ${(2 * BARRIER_WALLS[0].halfHeight).toFixed(2)} - edge, y ) : smoothstep( 0.45 - edge, 0.45 + edge, y ) * smoothstep( 0.76 + edge, 0.76 - edge, y );
				vec3 stuff = inward ? lit * mix( 0.36, 0.66, clamp( y * 1.2, 0.0, 1.0 ) ) : lit * ( 0.5 + 0.42 * smoothstep( 0.09, 0.03, abs( y - 0.67 ) ) );
				#ifdef KD_LIVE
				// (The live picture has both, too, but not as sharp; only the car that stands before them hides them.)
				vec3 next = kdLiveNext[ d.x > 0.0 ? 0 : 1 ];
				float there = ( next.x - vKdWorld.x ) / d.x;
				if ( next.z > 0.0 && there > 0.0 && there < t ) wall *= 1.0 - kdLiveHere * smoothstep( next.z, next.z - 0.4, abs( vKdWorld.z + d.z * there - next.y ) );
				#endif
				c = mix( c, stuff, wall * clear * smoothstep( 60.0, 25.0, t ) );
			}
		}
	}
	c *= mix( 0.2 + 0.7 * rough, 1.0, smoothstep( -0.25 - rough, 0.02 + rough, d.y ) );
	float white = dot( c, vec3( 0.3, 0.5, 0.2 ) );
	return mix( vec3( white ), c, 0.6 ) * ( 1.0 + 0.6 * smoothstep( 0.6, 1.2, white ) );
}
#endif
#endif
/** Light of one lamp: drop metres below it, dx beside it and dz along the road from it. */
float kdLampPart( float drop, float dx, float dz ) {
	float a = drop * inversesqrt( drop * drop + dx * dx * 0.3 + dz * dz * 0.4 );
	return a * a * a;
}
${TUBE_LAMPS}${BURNS_GLSL}/** What reaches the ground d metres along the road from it: as far as the next post and no further, so there is no seam between two posts, whichever of them burn. */
float kdLampReach( float drop, float dx, float d ) {
	float q = d * ${(1 / LAMP.spacing).toFixed(4)}; q *= q;
	return kdLampPart( drop, dx, d ) * max( 1.0 - q * q, 0.0 );
}
/** Street light at a place: x metres from the median, z along the road, h above it. */
float kdLampAt( vec2 p, float h ) {
	float n = floor( p.y * ${(1 / LAMP.spacing).toFixed(4)} ), past = p.y - ( n + 0.5 ) * ${LAMP.spacing.toFixed(1)}, dz = abs( past ), drop = max( ${LAMP.height.toFixed(1)} - h, 0.5 ), dx = max( abs( p.x ) - ${LAMP.arm.toFixed(1)}, 0.0 );
	return kdBurns( n ) * kdLampReach( drop, dx, dz ) + kdBurns( n + sign( past ) ) * kdLampReach( drop, dx, ${LAMP.spacing.toFixed(1)} - dz );
}
/** The same on a surface that faces n: each of the two lamps shines from where it hangs, so its light runs over a car from the bonnet to the boot as it passes. On level ground it is kdLampAt. */
float kdLampOn( vec2 p, float h, vec3 n ) {
	float post = floor( p.y * ${(1 / LAMP.spacing).toFixed(4)} ), past = p.y - ( post + 0.5 ) * ${LAMP.spacing.toFixed(1)}, dz = abs( past ), way = past > 0.0 ? 1.0 : -1.0, next = way * ( ${LAMP.spacing.toFixed(1)} - dz );
	float drop = max( ${LAMP.height.toFixed(1)} - h, 0.5 ), dx = max( abs( p.x ) - ${LAMP.arm.toFixed(1)}, 0.0 ), side = ( ${LAMP.arm.toFixed(1)} - abs( p.x ) ) * sign( p.x ), out_ = drop * drop + side * side;
	float turn = 0.84 * ${AT_NIGHT.sweep.toFixed(2)}, even = mix( 0.3, 0.16, ${AT_NIGHT.sweep.toFixed(2)} ), up = even + ( 1.0 - even ) * max( n.y, 0.0 );
	return kdBurns( post ) * kdLampReach( drop, dx, dz ) * max( up + turn * ( n.x * side - n.z * past ) * inversesqrt( out_ + past * past ), 0.05 )
		+ kdBurns( post + way ) * kdLampReach( drop, dx, ${LAMP.spacing.toFixed(1)} - dz ) * max( up + turn * ( n.x * side + n.z * next ) * inversesqrt( out_ + next * next ), 0.05 );
}
/** The lamps themselves as seen in a mirror at p looking along r, drawn long by \`rough\`. */
float kdLampMirror( vec2 p, float h, vec3 r, float rough ) {
	if ( r.y < 0.01 ) return 0.0;
	float t = ( ${LAMP.height.toFixed(1)} - h ) / r.y;
	vec2 hit = p + r.xz * t;
	float dz = abs( mod( hit.y, ${LAMP.spacing.toFixed(1)} ) - ${(LAMP.spacing / 2).toFixed(1)} ), dx = abs( abs( hit.x ) - ${LAMP.arm.toFixed(1)} );
	float w = 0.45 + t * rough * 0.025, l = 0.6 + t * rough * 0.55; // (narrow and long: a streak, not a wash of light)
	return kdBurnsAt( hit.y ) * exp( -dx * dx / ( w * w ) - dz * dz / ( l * l ) ) * smoothstep( 260.0, 60.0, t );
}
/**
 * The beam of the headlights at world point p with normal n: a low beam as cars have it on roads where one drives on the right. Wide and even before the car, a bright middle far ahead,
 * and above a sharp edge nearly nothing; toward the verge that edge rises, for whoever walks there, on the other side it stays low, for whoever comes.
 */
float kdHeadAt( vec3 p, vec3 n ) {
	vec3 v = p - kdHeadPos;
	float d = length( v );
	vec3 u = v / max( d, 0.01 );
	float along = dot( u, kdHeadDir ), up = u.y - kdHeadDir.y;
	if ( along < 0.6 ) return 0.0;
	float side = ( u.z * kdHeadDir.x - u.x * kdHeadDir.z ) / along; // to the right of its middle
	float edge = ${BEAM.edge.toFixed(3)} + ${BEAM.kink.toFixed(3)} * clamp( side - 0.01, 0.0, ${BEAM.rise.toFixed(3)} );
	float low = mix( ${BEAM.spill.toFixed(3)}, 1.0, smoothstep( edge + 0.011, edge - 0.011, up ) ), wide = exp( - side * side * 3.0 ) * smoothstep( 0.6, 0.8, along );
	float across = side - 0.035, high = up - edge + 0.03, spot = exp( - across * across * 60.0 - high * high * 420.0 );
	// (The glass of a lamp leaves faint stripes in its light, which run out from the car.)
	float beam = low * ( wide * ( 0.92 + 0.06 * sin( side * 41.0 + 2.0 * sin( side * 13.0 ) ) ) + 0.8 * spot );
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

/** Written out: some graphics drivers handle a loop that reads a picture badly. */
const times = (n: number, line: (i: number) => string): string => Array.from({ length: n }, (_, i) => line(i)).join('\n\t');
const searched = (i: number): string => i === 0 ? 'c.xy' : `c.xy + vogelDiskSample( ${i}, 5, phi ) * ( 0.42 * across )`;
/**
 * The sun's shadow on road and land, in place of three's own: sharp where a thing stands on the ground and softer the
 * higher what throws it is, as shadows are. The map only answers whether something stands above a height, so that is
 * asked for a few heights first. It fades out toward the edge of the map: no shadow appears all at once.
 */
const SUN_SHADOW = /* glsl */`
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF )
float kdSunShadow( sampler2DShadow map, vec2 size, float strength, float bias, float unused, vec4 coord ) {
	const float across = ${(1 / (2 * SUN_BOX.half)).toFixed(6)}, up = ${(1 / (SUN_BOX.far - SUN_BOX.near)).toFixed(6)};
	vec3 c = coord.xyz / coord.w;
	vec2 rim = min( c.xy, 1.0 - c.xy );
	float shown = c.z > 1.0 ? 0.0 : smoothstep( 0.0, ${SUN_RIM.toFixed(2)}, min( rim.x, rim.y ) ), beyond = 1.0;
	// (Beyond the rim of this map the far ones go on.)
	#if ! defined( KD_FAR )
	#elif defined( KD_ROAD )
	if ( shown < 1.0 ) beyond = kdFarSun( vKdWorld, vec3( 0.0, 1.0, 0.0 ), 0.05 );
	#else
	if ( shown < 1.0 ) beyond = kdFarSun( vKdWorld, inverseTransformDirection( normalize( vNormal ), viewMatrix ), 0.1 );
	#endif
	if ( shown * strength <= 0.0 ) return kdInSun = beyond;
	#ifdef KD_FAR
	if ( kdFarOn.x <= 0.0 )
	#endif
	if ( vKdWorld.y < kdRoadY - 14.0 ) return 1.0; // (the deck of a high bridge is in the maps only where there are far ones: without it the cars on it would throw their shadows into the valley)
	c.z += bias - 0.02 * up;
	float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2, found = 0.0, height = 0.0;
	vec2 at;
	// (Five looks for what stands there, the first at the place itself: round it alone an arm or a leg would be missed here and there, and its shadow would have holes.)
	${times(5, (i) => `found += 1.0 - textureLod( map, vec3( ${searched(i)}, c.z ), 0.0 );`)}
	if ( found <= 0.0 ) return kdInSun = mix( beyond, 1.0, shown ); // most of the road
	${times(5, (i) => `at = ${searched(i)};
	height += 0.9 * ( 1.0 - textureLod( map, vec3( at, c.z - 0.7 * up ), 0.0 ) ) + 4.0 * ( 1.0 - textureLod( map, vec3( at, c.z - 2.6 * up ), 0.0 ) );`)}
	height += 0.2 * found;
	float soft = min( 0.02 + 0.085 * height / found, 0.42 ), wide = max( soft * across, 1.2 / size.x ), lit = 0.0, far = 0.0, farLit = 1.0;
	#ifdef KD_FAR
	// (What stands high has so wide an edge that a dozen looks leave a grain in it. The far map, with its bigger pixels, has it smooth, where it is there and has all of it.)
	if ( kdFarOn.x > 0.0 && kdFarCars > 0.0 ) far = smoothstep( 0.2, 0.36, soft ) * min( kdFarOn.x / strength, 1.0 );
	if ( far > 0.0 ) {
		// (A low light draws its pixels long over the ground: so the looks lie along it, each a pixel from the next.)
		vec2 flat_ = kdSunDir.xz * inversesqrt( max( dot( kdSunDir.xz, kdSunDir.xz ), 0.0001 ) ) * ( 1.15 * kdFarOn.z );
		farLit = mix( 1.0, kdFarLooks( kdFarMap, ( kdFarAt * vec4( vKdWorld + kdThrown() * 0.1, 1.0 ) ).xyz, mat3( kdFarAt ) * vec3( flat_.x, 0.0, flat_.y ) / max( kdSunDir.y, 0.34 ), mat3( kdFarAt ) * vec3( - flat_.y, 0.0, flat_.x ) ), strength );
		if ( far >= 1.0 ) return kdInSun = mix( beyond, farLit, shown );
	}
	#endif
	// (Medium, with the smaller map, looks at half as many places: one of its pixels is twice as wide.)
	${times(6, (i) => `lit += textureLod( map, vec3( c.xy + vogelDiskSample( ${2 * i}, 12, phi ) * wide, c.z ), 0.0 );`)}
	if ( size.x < 1500.0 ) return kdInSun = mix( beyond, mix( mix( 1.0, lit / 6.0, strength ), farLit, far ), shown );
	${times(6, (i) => `lit += textureLod( map, vec3( c.xy + vogelDiskSample( ${2 * i + 1}, 12, phi ) * wide, c.z ), 0.0 );`)}
	return kdInSun = mix( beyond, mix( mix( 1.0, lit / 12.0, strength ), farLit, far ), shown );
}
#define getShadow kdSunShadow
#endif
`;

/** The edge of the shadow that a tree, a sign or a truck throws on a car, metres: as soft as beside it on the road. */
export const CAR_SOFT = 0.22;
/**
 * The same on a car: only what stands more than a metre before it, along the light, is asked for. What a car throws on itself from nearer is left out: it
 * throws its shadow with a simpler model than the one that is seen, some centimetres in or out of it, and that came out as stripes on its doors.
 */
const CAR_SHADOW = /* glsl */`
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF )
float kdCarShadow( sampler2DShadow map, vec2 size, float strength, float bias, float radius, vec4 coord ) {
	const float across = ${(1 / (2 * SUN_BOX.half)).toFixed(6)}, up = ${(1 / (SUN_BOX.far - SUN_BOX.near)).toFixed(6)};
	vec3 c = coord.xyz / coord.w;
	vec2 rim = min( c.xy, 1.0 - c.xy );
	float shown = c.z > 1.0 ? 0.0 : smoothstep( 0.0, ${SUN_RIM.toFixed(2)}, min( rim.x, rim.y ) ), beyond = 1.0, over_ = 1.0;
	float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2, high = c.z + bias - up, lit = 0.0;
	// (Above the roof, where the car itself is not in the way. Lorries are taller.)
	#ifdef KD_SPIN
	const float roof = 4.4;
	#else
	const float roof = 2.1;
	#endif
	vec4 over = vec4( vKdWorld.x, vKdWorld.y + max( roof - vViewPosition.y, 0.0 ), vKdWorld.z, 1.0 ), there = directionalShadowMatrix[ 0 ] * over;
	there.xyz /= there.w;
	rim = min( there.xy, 1.0 - there.xy );
	float above = min( shown, smoothstep( 0.0, ${SUN_RIM.toFixed(2)}, min( rim.x, rim.y ) ) ); // (at the rim of the map that place can lie outside)
	#ifdef KD_FAR
	if ( shown < 1.0 ) beyond = kdFarSun( vKdWorld, vec3( 0.0, 1.0, 0.0 ), 1.0 );
	if ( above < 1.0 ) over_ = kdFarSun( over.xyz, vec3( 0.0, 1.0, 0.0 ), 0.2 );
	#endif
	kdUnder = over_;
	if ( shown * strength <= 0.0 ) return kdInSun = beyond;
	vec2 aside = vogelDiskSample( 1, 2, phi ) * ( 0.4 * across );
	kdUnder = mix( over_, mix( 1.0, 0.5 * ( textureLod( map, vec3( there.xy + aside, there.z ), 0.0 ) + textureLod( map, vec3( there.xy - aside, there.z ), 0.0 ) ), strength ), above );
	${times(4, (i) => `lit += textureLod( map, vec3( c.xy + vogelDiskSample( ${2 * i + 1}, 8, phi ) * ( ${CAR_SOFT.toFixed(2)} * across ), high ), 0.0 );`)}
	if ( lit > 3.99 ) return kdInSun = mix( beyond, 1.0, shown ); // most of a car: nothing stands over it
	${times(4, (i) => `lit += textureLod( map, vec3( c.xy + vogelDiskSample( ${2 * i}, 8, phi ) * ( ${CAR_SOFT.toFixed(2)} * across ), high ), 0.0 );`)}
	return kdInSun = mix( beyond, mix( 1.0, lit * 0.125, strength ), shown );
}
#define getShadow kdCarShadow
#endif
`;

/** What else the shadows of the far maps fall on, and how far before it a thing has to stand to throw one there, metres: a tree is drawn in more detail than it throws its shadow with. */
const FAR_LIFT: Partial<Record<SurfaceKind, number>> = { prop: 0.2, plant: 0.8, leaf: 1.2, town: 0.4, works: 0.3 };
const farOn = (kind: SurfaceKind): string => FAR_LIFT[kind] === undefined ? '' : /* glsl */`
	#if defined( USE_SHADOWMAP ) && defined( KD_FAR )
	reflectedLight.directDiffuse *= kdInSun = kdFarSun( vKdWorld, inverseTransformDirection( normal, viewMatrix ), ${FAR_LIFT[kind].toFixed(2)} );
	#endif
`;

const VERTEX_PARS = /* glsl */`
#if ! defined( KD_DECOR ) && ! defined( KD_ROAD ) && ! defined( KD_WORKS )
${ROAD_LINE_GLSL}
#endif
varying vec3 vKdWorld;
#ifndef KD_PAINT
varying vec2 vKdLane;
varying float vKdSunny;
#endif
#ifdef KD_PROP
uniform float kdPixel;
#endif
uniform sampler2D kdNoise;
uniform vec2 kdDrift;
uniform float kdShade;
#if defined( KD_DECOR ) || defined( KD_ROAD ) || defined( KD_WORKS )
attribute float roadX;
#endif
#ifdef KD_DECOR
attribute float ground; // 0 grass, 1 rock, 2 snow, -1 sand, -2 a river (chunkGeometry.ts)
varying float vKdGround;
#endif
#ifdef KD_WORKS
attribute vec3 built; // metres along the section, above the road, and what it is made of (worksGeometry.ts)
varying vec3 vKdBuilt;
#endif
#ifdef KD_LEAF
attribute float leaf; // 0 wood, 1 leaves, 2 a frond
varying vec4 vKdLeaf;
#endif
#ifdef KD_TOWN
varying vec3 vKdWall;
flat varying vec3 vKdFace; // (the same all over a wall: a rounding edge would sparkle)
flat varying float vKdHouse;
#endif
#ifdef KD_PAINT
// Gloss, headlamp, tail lamp, share of the car's own colour (heroCars.ts). Without the attribute: all of it, no gloss.
attribute vec4 surface;
// Metal, roughness, how much of the sky is hidden (heroCars.ts); without the attribute: none.
attribute vec4 finish;
varying float vKdBeside, vKdBurn;
varying vec4 vKdMade;
#endif
#ifdef KD_SCREEN
attribute vec3 damage; // state, seconds since the hit, where along u
varying vec3 vKdDamage;
varying vec2 vKdPane;
#endif
#ifdef KD_SWAY
uniform float kdTime, kdRain;
#endif
#if defined( KD_SPIN ) || defined( KD_STILL )
attribute vec3 axle; // y, z, 1 / radius; 0: not a wheel; -1: on a wheel, but standing still
#endif
#ifdef KD_STILL
vec4 vKdPolice;
varying float vKdBadge;
#endif
#ifdef KD_SPIN
uniform float kdOriginZ;
#endif
`;

const VERTEX = /* glsl */`
	vec4 kdPlace = vec4( transformed, 1.0 );
	#ifdef USE_INSTANCING
	kdPlace = instanceMatrix * kdPlace;
	#endif
	vKdWorld = ( modelMatrix * kdPlace ).xyz;
	#ifdef KD_DECOR
	vKdGround = ground;
	#endif
	#ifdef KD_WORKS
	vKdBuilt = built;
	#endif
	#ifdef KD_SCREEN
	vKdDamage = damage; vKdPane = uv;
	#endif
	#ifdef KD_LEAF
	vKdLeaf = vec4( position * length( instanceMatrix[ 0 ].xyz ), leaf );
	#endif
	#ifdef KD_TOWN
	// Metres along the walls, and a number of its own for each house that stays when the origin moves.
	vKdWall = position * vec3( length( instanceMatrix[ 0 ].xyz ), length( instanceMatrix[ 1 ].xyz ), length( instanceMatrix[ 2 ].xyz ) );
	vKdFace = normal;
	vKdHouse = fract( instanceMatrix[ 3 ].x * 0.731 + mod( instanceMatrix[ 3 ].z, 1000.0 ) * 0.137 );
	if ( length( instanceMatrix[ 1 ].xyz ) < 4.0 ) vKdHouse = -1.0; // what stands on a roof has no windows
	#endif
	#if defined( KD_DECOR ) || defined( KD_ROAD ) || defined( KD_WORKS )
	vKdLane = vec2( roadX, vKdWorld.z );
	#elif defined( KD_PAINT )
	vKdBeside = vKdWorld.x - kdRoadX( vKdWorld.z );
	#else
	vKdLane = vec2( vKdWorld.x - kdRoadX( vKdWorld.z ), vKdWorld.z );
	#endif
	// The shadows of the clouds travel over the land.
	#ifdef KD_PAINT
	#define vKdSunny vColor.a
	#endif
	vKdSunny = 1.0 - kdShade * smoothstep( 0.5, 0.62, textureLod( kdNoise, vKdWorld.zx * ${G.clouds} + kdDrift * 8.0, 1.0 ).r );
`;

/**
 * What a broken windscreen looks like at a point: kdCrack on a crack, kdBroken where it is broken to pieces, kdPiece a
 * number for the piece. Pieces round the hit are gone after a crash. Shared with the inside view (cockpit.ts). The cracks
 * run outward from the hit.
 */
export const CRACKS = /* glsl */`
		vec4 kdWeb = texture2D( kdCracks, vec2( clamp( vKdPane.x - vKdDamage.z, 0.0, 1.0 ), vKdPane.y ) );
		float kdRun = smoothstep( 0.0, 0.12, vKdDamage.y * 7.0 - kdWeb.a );
		if ( vKdDamage.x > 1.5 ) {
			if ( kdWeb.a < 0.27 && vKdDamage.y > 0.03 ) discard;
			kdBroken = kdRun; kdCrack = kdWeb.g * kdRun;
		} else kdCrack = kdWeb.r * kdRun;
		kdPiece = kdWeb.b;
`;

/** Before the light is added up: water darkens the asphalt. */
const FRAGMENT_COLOR = /* glsl */`
	// In a tunnel: how much of sun and sky gets here (worksGlsl.ts). It is dry there: from here on kdWet is what is left of the water.
	if ( kdTubes > 0.0 ) kdEnter( vKdLane, KD_TUBE_HEIGHT );
	float kdRained = kdWet, kdDamp = kdWet * ( 1.0 - kdCover );
	#define kdWet kdDamp
	float kdOpenSky = 1.0; // how much of the sky lights this place: less in a corner. (The sun and the lamps are not asked.)
	${WORKS_COLOR}
	${POLICE_COLOR}
	#ifdef KD_SKIN
	if ( kdHole ) discard;
	#endif
	#ifdef KD_ROAD
	#ifdef USE_SHADOWMAP
	{
		// Beside the middle wall (0.8 m high) and under the rail outside.
		vec2 kdOff = max( vec2( abs( vKdLane.x ) - ${ASPHALT_INNER.toFixed(2)}, ${(ROAD.outerEdge + 0.2).toFixed(2)} - abs( vKdLane.x ) ), 0.0 );
		kdOff = max( 1.0 - kdOff * vec2( 0.62, 0.75 ), 0.0 );
		kdOpenSky -= ${CORNERS.toFixed(2)} * dot( vec2( 0.55, 0.3 ), kdOff * kdOff );
	}
	#endif
	vec4 kdSoft = vec4( 0.5 );
	if ( kdRained > 0.0 ) kdSoft = texture2D( kdNoise, vKdLane * vec2( 0.031, ${G.puddles} ) ); // (asked of the uniform: a picture may only be read behind what is the same for all pixels)
	float kdPuddle = kdWet > 0.0 ? smoothstep( 1.02 - 0.52 * kdWet, 1.16 - 0.52 * kdWet, kdSoft.r * 0.7 + kdSoft.g * 0.55 ) : 0.0;
	// Old and new asphalt: stretches and patches of another shade, so the road does not repeat every 12 m.
	vec2 kdPatch = vec2( floor( vKdLane.x / ${ROAD.laneWidth.toFixed(2)} + 0.5 ), mod( floor( vKdLane.y * ${G.patches} ), 25.0 ) );
	vec4 kdOld = texture2D( kdNoise, vKdLane.yx * vec2( ${G.asphalt}, 0.027 ) );
	diffuseColor.rgb *= ( 0.82 + 0.4 * kdOld.g ) * ( 0.94 + 0.12 * fract( sin( dot( kdPatch, vec2( 12.99, 78.23 ) ) ) * 437.58 ) );
	// Cracks filled with tar: thin lines where a slow noise passes its middle, on some stretches only, fading at their ends.
	float kdAlong = fract( vKdLane.y * ${G.patches} );
	diffuseColor.rgb *= 1.0 - 0.42 * smoothstep( 0.0052, 0.002, abs( kdOld.r - 0.5 ) ) * step( 0.6, fract( sin( kdPatch.y * 41.3 ) * 91.7 ) ) * smoothstep( 0.0, 0.15, kdAlong ) * smoothstep( 1.0, 0.85, kdAlong ) * smoothstep( 80.0, 30.0, length( cameraPosition - vKdWorld ) );
	diffuseColor.rgb *= 1.0 - kdWet * ( 0.55 + 0.17 * kdPuddle );
	// The tracks the wheels have polished; and near by the stones in the tar.
	float kdWorn = smoothstep( 0.6, 0.1, abs( abs( mod( ${(ROAD.outerEdge - ROAD.outerShoulder).toFixed(2)} - abs( vKdLane.x ), ${ROAD.laneWidth.toFixed(2)} ) - ${(ROAD.laneWidth / 2).toFixed(2)} ) - 0.85 ) );
	vec3 kdStone = vec3( 0.0 );
	if ( kdFine > 0.0 ) {
		// (Two layers, each turned its own way: one alone shows its tiles as a grid.)
		vec2 kdOne = texture2D( kdNoise, vec2( vKdLane.x * 1.3 + vKdLane.y * ${G.stonesA}, vKdLane.y * ${G.stonesB} - vKdLane.x * 0.6 ) ).ba, kdTwo = texture2D( kdNoise, vec2( vKdLane.x * 0.8 - vKdLane.y * ${G.stonesC}, vKdLane.y * ${G.stonesD} + vKdLane.x * 1.7 ) ).ba;
		kdStone = vec3( kdOne.x + kdTwo.y, kdOne.x + kdTwo.x, kdTwo.x + kdOne.y ) - 1.0;
		kdStone *= smoothstep( 20.0, 2.0, length( cameraPosition - vKdWorld ) );
		diffuseColor.rgb *= 1.0 + 0.55 * kdStone.y * ( 1.0 - 0.5 * kdWet );
	}
	${DECK_COLOR}
	#endif
	#ifdef KD_DECOR
	float kdRock = 0.0, kdSteel = 0.0, kdGrass = 0.0, kdRiver = 0.0;
	vec3 kdTilt = vec3( 0.0 );
	// (Outside the branches: every pixel has to work them out. Held in bounds: at the edge of a surface seen edge-on they grow without end.)
	vec3 kdDx = clamp( dFdx( vViewPosition ), -20.0, 20.0 ), kdDy = clamp( dFdy( vViewPosition ), -20.0, 20.0 );
	if ( abs( vKdLane.x ) > ${(ROAD.outerEdge + 0.5).toFixed(2)} ) {
		vec2 kdG = vKdLane;
		float kdFar = length( cameraPosition - vKdWorld ), kdSand = clamp( - vKdGround, 0.0, 1.0 ), kdBare = 1.0 - max( kdSand, clamp( vKdGround, 0.0, 1.0 ) );
		vec3 kdBig = texture2D( kdNoise, kdG * ${G.grassBig} ).rgb, kdMid = texture2D( kdNoise, kdG * ${G.grassMid} + 0.4 ).rgb, kdSmall = texture2D( kdNoise, kdG * ${G.grassFine} ).rgb;
		// Grass: dry and lush patches, tufts near by, and beyond the rail also shade in the hollows of the noise.
		float kdDry = smoothstep( 0.42, 0.68, kdBig.r * 0.7 + kdMid.g * 0.3 );
		diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 1.42, 1.08, 0.9 ), kdDry * kdBare );
		diffuseColor.rgb *= mix( 0.86 + 0.28 * kdMid.r, 0.72 + 0.56 * kdMid.r, kdBare );
		diffuseColor.rgb *= 1.0 + ( kdSmall.b - 0.5 ) * mix( 0.5, 1.1, kdBare ) * smoothstep( 110.0, 6.0, kdFar );
		// Fields away from the road: each its own green or straw, with a wavy edge, and the lines of the mower in some.
		float kdField = kdBare * smoothstep( 26.0, 48.0, abs( kdG.x ) );
		if ( kdField > 0.0 && kdFine > 0.0 ) {
			vec2 kdPlot = floor( vec2( kdG.x * 0.0125, kdG.y * ${G.fields} ) + ( kdBig.rg - 0.5 ) * 0.7 );
			float kdDie = fract( sin( dot( vec2( kdPlot.x, mod( kdPlot.y, 8.0 ) ), vec2( 12.99, 78.23 ) ) ) * 437.58 );
			vec3 kdCrop = kdDie < 0.3 ? vec3( 1.3, 1.08, 0.72 ) : kdDie < 0.6 ? vec3( 0.74, 0.86, 0.8 ) : kdDie < 0.8 ? vec3( 1.12, 1.16, 0.9 ) : vec3( 1.0 );
			float kdMown = kdDie < 0.45 ? 0.1 * sin( 6.2831853 * ( kdDie < 0.2 ? kdG.x * 0.16 : kdG.y * 0.16 ) ) * smoothstep( 170.0, 50.0, kdFar ) : 0.0;
			diffuseColor.rgb *= mix( vec3( 1.0 ), kdCrop * ( 1.0 + kdMown ), kdField );
		}
		kdGrass = kdBare;
		kdTilt = vec3( kdMid.g - 0.5, 0.0, kdMid.b - 0.5 ) * ( 0.9 * kdFine ) + vec3( kdSmall.g - 0.5, 0.0, kdSmall.b - 0.5 ) * ( 0.8 * kdFine * smoothstep( 60.0, 8.0, kdFar ) );
		// (Snow lies over the rock and hides it.)
		kdRock = clamp( vKdGround, 0.0, 1.0 );
		if ( vKdGround > 1.0 ) {
			// Snow: whole high up, in patches with bare rock between them where it ends.
			float kdHigh = clamp( vKdGround - 1.0, 0.0, 1.0 ), kdPatch = texture2D( kdNoise, kdG * ${G.grassMid} + 0.17 ).r * 0.65 + texture2D( kdNoise, kdG * ${G.grassFine} + 0.6 ).g * 0.35;
			float kdSnow = smoothstep( 0.0, 0.14, kdHigh - 0.86 * smoothstep( 0.22, 0.72, kdPatch ) );
			diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( 0.27, 0.265, 0.26 ), vec3( 0.83, 0.87, 0.93 ), kdSnow ), smoothstep( 0.0, 0.25, kdHigh ) );
			kdRock *= 1.0 - kdSnow;
		}
		kdRiver = clamp( - vKdGround - 1.0, 0.0, 1.0 );
		if ( kdRock > 0.01 ) {
			// Rock lies in layers, some harder and lighter, with a dark seam under each, and is split from top to bottom.
			vec3 kdFold = texture2D( kdNoise, vec2( kdG.y * 0.009 + kdG.x * 0.013, vKdWorld.y * 0.021 ) ).rgb, kdSplit = texture2D( kdNoise, vec2( kdG.y * 0.061, vKdWorld.y * 0.012 ) ).rgb, kdGrain = texture2D( kdNoise, vec2( ( kdG.y + kdG.x ) * 0.24, vKdWorld.y * 0.2 ) ).rgb;
			float kdStep = vKdWorld.y * 0.42 + kdFold.r * 4.0, kdIn = fract( kdStep ), kdTone = fract( sin( floor( kdStep ) * 12.9 ) * 437.6 );
			float kdLayer = ( 0.72 + 0.55 * kdTone ) * ( 0.62 + 0.38 * smoothstep( 0.0, 0.16, kdIn ) ) * ( 1.0 - 0.25 * smoothstep( 0.015, 0.0, abs( kdSplit.g - 0.5 ) ) ) * ( 0.76 + 0.48 * kdGrain.b );
			diffuseColor.rgb *= mix( 1.0, kdLayer, kdRock );
			diffuseColor.rgb *= mix( vec3( 1.0 ), mix( vec3( 1.06, 0.97, 0.9 ), vec3( 0.95, 1.05, 1.12 ), kdFold.g ), kdRock );
		}
		// The sea runs up the beach: wet sand, and a line of foam that comes and goes.
		float kdUp = vKdWorld.y - kdSea - 0.22 * sin( 6.2831853 * ( kdTime * 0.127 + kdG.y * 0.01 ) ) - 0.5 * ( kdMid.r - 0.5 );
		if ( kdUp < 1.6 && vKdWorld.z > kdShore.x && vKdWorld.z < kdShore.y && vKdLane.x * kdShore.z > 0.0 ) {
			diffuseColor.rgb *= mix( 0.62, 1.0, smoothstep( 0.15, 1.3, kdUp ) );
			diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.86, 0.9, 0.9 ), smoothstep( 0.3, 0.12, abs( kdUp - 0.1 ) ) * smoothstep( 0.35, 0.6, kdSmall.r + 0.2 ) );
		}
	} else if ( abs( vKdLane.x ) < 1.0 ) {
		// Concrete, cast in lengths of 6 m: a joint between them, streaks where the rain runs down, black where tyres rubbed.
		vec3 kdCast = texture2D( kdNoise, vec2( vKdLane.y * 0.11, vKdWorld.y * 0.03 ) ).rgb, kdWide = texture2D( kdNoise, vec2( vKdLane.y * 0.017, 0.37 ) ).rgb;
		float kdJoint = abs( mod( vKdLane.y, 6.25 ) - 3.125 );
		diffuseColor.rgb *= ( 0.74 + 0.42 * kdCast.r ) * ( 0.88 + 0.24 * kdWide.g ) * mix( 0.45, 1.0, smoothstep( 0.012, 0.03, kdJoint + 0.0004 * length( cameraPosition - vKdWorld ) ) );
	} else {
		// A steel beam: lengths of 4 m lapped over each other, dull zinc in the hollows, scraped here and there.
		vec3 kdZinc = texture2D( kdNoise, vec2( vKdLane.y * 0.19, vKdWorld.y * 0.4 ) ).rgb, kdRust = texture2D( kdNoise, vec2( vKdLane.y * 0.023, 0.71 ) ).rgb;
		float kdLap = mod( vKdLane.y, 4.0 );
		kdSteel = 1.0;
		diffuseColor.rgb *= ( 0.78 + 0.4 * kdZinc.g ) * mix( 0.55, 1.0, smoothstep( 0.0, 0.035, abs( kdLap - 0.2 ) ) );
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.3, 0.17, 0.1 ), 0.5 * smoothstep( 0.62, 0.75, kdRust.r * 0.6 + kdZinc.r * 0.4 ) );
	}
	diffuseColor.rgb *= 1.0 - kdWet * 0.22;
	#endif
	#ifdef KD_FADE
	{ // the usual 4 x 4 pattern
		ivec2 kdAt = ivec2( gl_FragCoord.xy ) & 3; int kdX = kdAt.x ^ kdAt.y, kdStep = ( ( kdX & 1 ) << 3 ) | ( ( kdAt.y & 1 ) << 2 ) | ( kdX & 2 ) | ( ( kdAt.y & 2 ) >> 1 );
		if ( float( kdStep ) + 0.5 > opacity * 16.0 ) discard;
	}
	#endif
	#ifdef KD_SCREEN
	float kdCrack = 0.0, kdBroken = 0.0, kdPiece = 0.0;
	if ( vKdDamage.x > 0.5 ) {
		${CRACKS}
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.55, 0.6, 0.62 ), 0.35 * kdBroken );
	}
	#endif
	#ifdef KD_LEAF
	float kdFlat = 1.0;
	if ( vKdLeaf.w > 0.5 ) {
		// Leaves: light and shade of many small ones, and holes between them, most at the edge of a clump.
		vec3 kdL = vKdLeaf.xyz, kdA = texture2D( kdNoise, vec2( kdL.x + kdL.z * 0.7, kdL.y * 1.1 ) * 0.42 ).rgb, kdB = texture2D( kdNoise, vec2( kdL.z - kdL.x * 0.6, kdL.y + kdL.x * 0.3 ) * 0.83 + 0.3 ).rgb;
		float kdLeaves = kdA.b * 0.55 + kdB.b * 0.45;
		vec3 kdEye = normalize( cameraPosition - vKdWorld );
		kdFlat = vKdLeaf.w > 1.5 ? 0.62 : abs( dot( normalize( cross( dFdx( vKdWorld ), dFdy( vKdWorld ) ) ), kdEye ) );
		if ( kdLeaves < 0.6 - 0.62 * kdFlat ) discard;
		diffuseColor.rgb *= 0.36 + 1.35 * smoothstep( 0.25, 0.75, kdLeaves );
	}
	#endif
	#ifdef KD_TOWN
	// A wall of windows: glass, frames, and the plaster between them. The ground floor is shops.
	vec3 kdLit = vec3( 0.0 );
	float kdPane = 0.0, kdDeep = 0.0;
	vec3 kdWide = fwidth( vKdWall ); // out here: inside the condition it is undefined where the wall ends
	kdOpenSky -= ${(0.4 * CORNERS).toFixed(2)} * smoothstep( 2.6, 1.0, vKdWall.y ) * step( abs( vKdFace.y ), 0.5 );
	if ( abs( vKdFace.y ) < 0.5 && vKdWall.y > 1.0 && vKdHouse >= 0.0 ) {
		float kdUpWall = vKdWall.y - 1.0, kdSide = abs( vKdFace.x ) > 0.5 ? vKdWall.z : vKdWall.x;
		bool kdShop = kdUpWall < 3.6;
		vec2 kdCell = kdShop ? vec2( 4.6, 3.6 ) : vec2( 2.1 + floor( vKdHouse * 3.0 ) * 0.65, 3.3 ), kdIn = vec2( kdSide, kdShop ? kdUpWall : kdUpWall - 3.6 ) / kdCell, kdId = floor( kdIn ), kdAt = fract( kdIn );
		vec2 kdBlur = max( vec2( abs( vKdFace.x ) > 0.5 ? kdWide.z : kdWide.x, kdWide.y ) / kdCell, vec2( 0.012 ) ), kdLo = kdShop ? vec2( 0.06, 0.08 ) : vec2( 0.2 - 0.14 * step( 0.6, fract( vKdHouse * 7.3 ) ), 0.24 ), kdHi = kdShop ? vec2( 0.94, 0.8 ) : vec2( 1.0 - kdLo.x, 0.84 );
		vec2 kdMask = smoothstep( kdLo - kdBlur, kdLo + kdBlur, kdAt ) * smoothstep( kdHi + kdBlur, kdHi - kdBlur, kdAt );
		kdPane = kdMask.x * kdMask.y * smoothstep( 1.2, 0.35, max( kdBlur.x, kdBlur.y ) ) + 0.35 * smoothstep( 0.35, 1.2, max( kdBlur.x, kdBlur.y ) );
		float kdDice = fract( sin( dot( kdId + floor( vKdHouse * 91.0 ) + ( abs( vKdFace.x ) > 0.5 ? vKdFace.x : 2.0 + vKdFace.z ) * 17.0, vec2( 12.99, 78.23 ) ) ) * 437.58 );
		float kdOn = kdShop ? step( 0.3, kdDice ) : step( 0.66, kdDice );
		vec3 kdLamp = mix( vec3( 1.0, 0.68, 0.34 ), vec3( 0.75, 0.88, 1.0 ), step( 0.86, fract( kdDice * 13.7 ) ) );
		if ( kdShop ) kdLamp = mix( kdLamp, 0.55 + 0.45 * cos( 6.28 * ( fract( kdDice * 5.1 ) + vec3( 0.0, 0.33, 0.67 ) ) ), 0.35 );
		kdLit = kdLamp * ( kdPane * kdOn * ( kdShop ? 1.5 : 0.95 ) * ( 0.45 + 0.55 * fract( kdDice * 31.0 ) ) );
		// Up close: frames and a bar in every window, a blind half down in some, a ledge under each floor, awnings over the shops.
		float kdNear = smoothstep( 0.09, 0.03, kdBlur.x );
		vec2 kdGlass = ( kdAt - kdLo ) / ( kdHi - kdLo );
		float kdFrame = kdPane * ( 1.0 - smoothstep( 0.03, 0.05, min( min( kdGlass.x, 1.0 - kdGlass.x ), min( kdGlass.y, 1.0 - kdGlass.y ) ) ) * smoothstep( 0.012, 0.03, abs( kdGlass.x - ( kdShop ? 0.72 : 0.5 ) ) ) ) * kdNear;
		float kdBlind = kdShop ? 0.0 : kdPane * step( 0.45, fract( kdDice * 7.9 ) ) * smoothstep( -0.01, 0.01, kdGlass.y - 1.0 + 0.75 * fract( kdDice * 23.0 ) );
		float kdLedge = ( smoothstep( 0.02, 0.05, kdAt.y ) - smoothstep( 0.1, 0.13, kdAt.y ) ) * kdNear;
		vec3 kdWall = diffuseColor.rgb * ( 0.92 + 0.22 * kdLedge ) * ( 0.94 + 0.12 * texture2D( kdNoise, vec2( kdSide, kdUpWall ) * 0.11 ).r );
		if ( kdShop ) kdWall = mix( kdWall, ( 0.3 + 0.3 * cos( 6.28 * ( kdDice * 3.0 + vec3( 0.0, 0.33, 0.67 ) ) ) ) * ( 0.6 + 0.4 * step( 0.5, fract( kdSide * 1.6 ) ) ), smoothstep( 0.8, 0.82, kdAt.y ) * smoothstep( 0.99, 0.97, kdAt.y ) );
		// Behind a shop window: a dark room with shelves of coloured things.
		vec3 kdRoom = kdShop ? vec3( 0.03, 0.035, 0.04 ) + ( 0.12 + 0.12 * cos( 6.28 * ( fract( floor( kdSide * 2.3 ) * 0.37 + kdDice ) + vec3( 0.0, 0.33, 0.67 ) ) ) ) * step( 0.35, fract( kdUpWall * 1.7 ) ) * smoothstep( 0.75, 0.6, kdGlass.y ) * kdNear : vec3( 0.035, 0.045, 0.055 );
		vec3 kdGlowing = vec3( 0.0 );
		if ( kdFine > 0.0 && kdPane * kdNear > 0.0 ) {
			// Up close a real room stands behind the glass: the look goes on until it meets a wall, the floor or the ceiling of a box.
			vec3 kdOutward = inverseTransformDirection( normalize( vNormal ), viewMatrix ), kdLook = normalize( vKdWorld - cameraPosition );
			vec3 kdAcross = abs( vKdFace.x ) > 0.5 ? cross( kdOutward * vKdFace.x, vec3( 0.0, 1.0, 0.0 ) ) : cross( vec3( 0.0, 1.0, 0.0 ), kdOutward * vKdFace.z );
			vec3 kdGo = vec3( dot( kdLook, kdAcross ), kdLook.y, max( - dot( kdLook, kdOutward ), 0.02 ) ), kdBox = vec3( kdCell, kdShop ? 5.0 : 3.4 ), kdFrom = vec3( kdAt * kdCell, 0.0 );
			kdGo.xy += vec2( 0.0001 );
			vec3 kdWays = ( kdBox * step( vec3( 0.0 ), kdGo ) - kdFrom ) / kdGo;
			float kdWay = min( min( kdWays.x, kdWays.y ), kdWays.z );
			vec3 kdHit = kdFrom + kdGo * kdWay, kdPaper = mix( vec3( 0.56, 0.5, 0.41 ), vec3( 0.36, 0.43, 0.47 ), fract( kdDice * 19.1 ) ), kdSpot = kdHit - kdBox * vec3( 0.5, 0.88, 0.5 );
			if ( kdWay == kdWays.y ) kdPaper = kdGo.y < 0.0 ? vec3( 0.3, 0.21, 0.14 ) : vec3( 0.62 );
			else if ( kdWay == kdWays.x ) kdPaper *= 0.78;
			else if ( kdShop ) kdPaper = mix( kdPaper * 0.5, 0.36 + 0.34 * cos( 6.28 * ( fract( floor( kdHit.x * 2.3 ) * 0.37 + floor( kdHit.y * 1.7 ) * 0.21 + kdDice ) + vec3( 0.0, 0.33, 0.67 ) ) ), step( 0.3, fract( kdHit.y * 1.7 ) ) * step( kdHit.y, 2.4 ) * step( 0.12, fract( kdHit.x * 2.3 ) ) );
			else kdPaper *= 1.0 - 0.6 * step( abs( kdHit.x / kdBox.x - 0.2 - 0.6 * fract( kdDice * 5.3 ) ), 0.17 ) * step( kdHit.y, 2.1 ); // a door or a cupboard
			kdDeep = kdNear;
			kdRoom = mix( kdRoom, kdPaper * ( 0.34 / ( 1.0 + 0.9 * kdHit.z ) ), kdDeep );
			kdGlowing = kdPaper * ( 2.6 / ( 1.0 + 0.35 * dot( kdSpot, kdSpot ) ) );
		}
		diffuseColor.rgb = mix( kdWall, mix( kdRoom, vec3( 0.42, 0.4, 0.36 ), kdBlind * 0.8 ), kdPane );
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.2, 0.2, 0.21 ), kdFrame );
		// At night the light in a room falls off toward the floor and the curtains; in a shop it stands on the shelves, under a bright sign.
		float kdSides = smoothstep( 0.0, 0.2, min( kdGlass.x, 1.0 - kdGlass.x ) );
		kdLit *= kdShop ? 0.22 + 0.5 * smoothstep( 0.1, 0.9, kdGlass.y ) + 0.9 * step( 0.9, kdGlass.y ) - 0.3 * step( 0.35, fract( kdUpWall * 1.7 ) ) * step( 0.3, fract( kdSide * 2.3 ) ) * step( kdGlass.y, 0.62 ) : ( 0.3 + 0.6 * smoothstep( 0.1, 1.0, kdGlass.y ) ) * ( 0.45 + 0.55 * kdSides ) * ( 1.0 - 0.7 * kdBlind );
		kdLit = mix( kdLit, kdLamp * kdGlowing * ( kdPane * kdOn * ( 0.5 + 0.5 * fract( kdDice * 31.0 ) ) * ( 1.0 - 0.8 * kdBlind ) ), kdDeep );
		kdLit *= 1.0 - kdFrame;
		kdPane *= 1.0 - max( kdFrame, kdBlind * 0.85 );
	} else diffuseColor.rgb *= 0.55;
	#endif
	#ifdef KD_PROP
	// A reflector throws the headlights straight back (its colour is stored four times too bright, chunks.ts).
	float kdReflect = step( 1.5, max( diffuseColor.r, diffuseColor.g ) );
	diffuseColor.rgb *= 1.0 - 0.75 * kdReflect;
	#endif
`;

/** How brightly the lamps of a car with pictures burn, by night and at least by day: they are to stand out (the owner, 2026-12-31). */
export const SKIN_LAMP = 3.6, SKIN_LAMP_DAY = 0.8;
/** When the light is added up: lamps, mirrors, paint. At the edge of a triangle the numbers of its corners run on beyond them, over 1 and under 0, so paint holds them in bounds (kdLook): else a pixel there can come out as no number at all, and the glow makes a white spark of it. */
const FRAGMENT_LIGHT = /* glsl */`
	vec3 kdN = inverseTransformDirection( normal, viewMatrix );
	#ifdef KD_PAINT
	kdInSun = mix( 1.0, kdInSun, smoothstep( 0.0, 0.3, dot( kdN, kdSunDir ) ) ); // (what looks away from the sun lies in the shadow of the car itself: its edge may shine all the same)
	#endif
	vec3 kdV = normalize( cameraPosition - vKdWorld );
	float kdHeight = KD_HEIGHT;
	vec3 kdSunHere = kdSun * ( vKdSunny * kdSunShare * kdInSun );
	vec3 kdLocal = vec3( 0.0 );
	// (By day none burns. From where each lamp shines is worked out for cars alone, which one sees move through its light.)
	#ifdef KD_PAINT
	if ( kdLampColor.g > 0.0 ) kdLocal = kdLampColor * kdLampOn( vKdLane, kdHeight, kdN );
	#else
	if ( kdLampColor.g > 0.0 ) kdLocal = kdLampColor * ( kdLampAt( vKdLane, kdHeight ) * ( 0.3 + 0.7 * max( kdN.y, 0.0 ) ) );
	#endif
	if ( kdCover > 0.0 ) kdLocal = mix( kdLocal, kdTubeLamps( kdN ), kdCover ); // (a tunnel has lamps of its own)
	if ( kdHead > 0.0 ) kdLocal += vec3( 1.0, 0.94, 0.82 ) * ( kdHead * kdHeadAt( vKdWorld, kdN ) );
	if ( kdBeacons > 0.0 ) kdLocal += kdBeaconLight( vKdWorld, kdN );
	#ifdef KD_STILL
	if ( kdFoil > 0.0 ) kdLocal += kdFoil * kdHead * 0.9 * smoothstep( 0.9, 0.995, dot( normalize( vKdWorld - kdHeadPos ), kdHeadDir ) ); // (police lettering is foil that throws light back)
	#endif
	#ifdef KD_PROP
	if ( kdReflect > 0.0 ) {
		float kdLeast = max( kdPixel * ${REFLECTOR.pixels.toFixed(1)} * distance( cameraPosition, vKdWorld ), 0.0001 );
		kdLocal += kdHead * 9.0 * smoothstep( 0.9, 0.995, dot( normalize( vKdWorld - kdHeadPos ), kdHeadDir ) ) * min( ${REFLECTOR.wide.toFixed(2)} / kdLeast, 1.0 ) * min( ${REFLECTOR.high.toFixed(2)} / kdLeast, 1.0 );
	}
	#endif
	#ifdef KD_ROAD
	outgoingLight += diffuseColor.rgb * kdLocal * ( 0.72 + ${AT_NIGHT.beads.toFixed(2)} * smoothstep( 0.17, 0.34, diffuseColor.g ) ); // (glass beads in the lines throw the light of lamps and headlights back)
	{
		// Dry asphalt is rough, yet at a flat angle it shines: the sky far ahead, and a long gleam toward a low sun.
		float kdFlatly = 1.0 - clamp( dot( kdN, kdV ), 0.0, 1.0 ); kdFlatly *= kdFlatly; kdFlatly *= kdFlatly;
		vec3 kdOff = reflect( - kdV, kdN ); // (what it shows is no brighter than a white sky: a burning one would drown the markings)
		// (Whatever stands in the sun cuts it: how much of the sun got here is in the light already added up.)
		float kdFull = max( dot( normal, ( viewMatrix * vec4( kdSunDir, 0.0 ) ).xyz ), 0.0 ) * kdSun.g * diffuseColor.g * RECIPROCAL_PI, kdSunlit = kdFull > 0.0001 ? clamp( reflectedLight.directDiffuse.g / kdFull, 0.0, 1.0 ) : 0.0;
		float kdGleam = max( dot( kdOff, kdSunDir ), 0.0 ); kdGleam *= kdGleam; kdGleam *= kdGleam * kdGleam * kdGleam;
		outgoingLight += ( ( 1.0 - kdWet ) * kdFlatly * ( 0.09 + 0.09 * kdWorn + 0.08 * kdStone.x ) ) * ( min( kdFine > 0.0 || kdCover > 0.0 ? kdSkyAt( kdOff ) : kdSkyLow, vec3( 0.9 ) ) * ( 1.0 - 0.5 * kdDisc * ( 1.0 - kdCover ) * min( kdSun.g, 1.0 ) * ( 1.0 - kdSunlit ) ) + kdSun * ( kdDisc * 1.5 * kdGleam * kdSunlit ) ); // (less of the sky in a shadow, too: what throws it hides some, and a shadow far off would be pale)
		// At night the street lamps ahead stand in it as long soft streaks, most in the tracks the wheels have polished.
		// (Half wet, the water below does it. Low goes without: from behind the car they are hardly seen.)
		if ( kdLampColor.g > 0.0 && kdFine > 0.0 && kdWet < 0.5 ) outgoingLight += kdLampColor * ( ${AT_NIGHT.streaks.toFixed(2)} * ( 1.0 - 2.0 * kdWet ) * ( 1.0 - kdCover ) * kdFlatly * ( 0.06 + 0.12 * kdWorn + 0.06 * kdStone.x ) * kdLampMirror( vKdLane, 0.0, kdOff, 1.6 ) );
	}
	#else
	outgoingLight += diffuseColor.rgb * kdLocal;
	#endif
	#ifdef KD_PERSON
	if ( kdFlesh * vKdFlesh.x > 0.0 ) outgoingLight += kdOnSkin( diffuseColor.rgb, kdN, kdV, kdSunHere, reflectedLight.indirectDiffuse, kdHeight );
	#endif
	#ifdef KD_WORKS
	outgoingLight += kdBurns > 0.0 ? vec3( 3.2, 2.75, 2.1 ) * kdBurns : vec3( 0.25, 1.0, 0.5 ) * - kdBurns;
	if ( vKdBuilt.z > 5.5 ) outgoingLight = kdTubeColor * 0.3; // (the end of the built road: as dark as what is far off in here)
	#endif
	#ifdef KD_DECOR
	if ( kdRiver > 0.0 ) {
		// The river under a bridge: it runs across, mirrors the sky at a flat angle and breaks white over stones.
		vec2 kdRun = vKdWorld.xz * vec2( 0.05, 0.06 );
		vec4 kdA = texture2D( kdNoise, kdRun + vec2( kdTime * 0.041, 0.0 ) ), kdB = texture2D( kdNoise, kdRun * 3.0 + vec2( kdTime * 0.097, 0.3 ) );
		vec3 kdUp = normalize( vec3( kdA.g + kdB.g - 1.0, 5.0, kdA.b + kdB.b - 1.0 ) );
		float kdFlat = 1.0 - clamp( dot( kdUp, kdV ), 0.0, 1.0 );
		vec3 kdOver = reflect( - kdV, kdUp );
		kdOver.y = abs( kdOver.y );
		outgoingLight = mix( outgoingLight, kdSkyAt( kdOver ), kdRiver * ( 0.1 + 0.8 * kdFlat * kdFlat * kdFlat * kdFlat ) );
		outgoingLight += ( kdSkyLow * 0.45 + kdSunHere * 0.1 ) * ( kdRiver * smoothstep( 0.6, 0.72, kdA.r * 0.5 + kdB.r * 0.5 ) );
	}
	if ( kdSteel > 0.5 ) {
		// Zinc has a soft shine: the sky in the upper wave of the beam, the road in the lower.
		vec3 kdRail = reflect( - kdV, kdN );
		outgoingLight += diffuseColor.rgb * kdSkyAt( normalize( kdRail + vec3( 0.0, 0.15, 0.0 ) ) ) * 0.55 + kdSunHere * ( 0.16 * kdDisc * pow( max( dot( kdRail, kdSunDir ), 0.0 ), 14.0 ) );
	}
	#endif
	#ifdef KD_DECOR
	// Grass glows when the sun stands behind it.
	if ( kdFine > 0.0 && kdGrass > 0.0 ) outgoingLight += diffuseColor.rgb * kdSunHere * ( 0.3 * kdGrass * kdDisc * pow( max( - dot( kdV, kdSunDir ), 0.0 ), 3.0 ) );
	#endif
	#ifdef KD_LEAF
	// The sun shines through leaves from behind.
	if ( vKdLeaf.w > 0.5 ) outgoingLight += diffuseColor.rgb * kdSunHere * ( vec3( 0.2, 0.2, 0.08 ) * ( kdDisc * pow( max( - dot( kdV, kdSunDir ), 0.0 ), 3.0 ) ) );
	#endif
	#ifdef KD_TOWN
	outgoingLight += kdLit * ( 1.25 * kdCarLights );
	if ( kdPane > 0.0 ) outgoingLight = mix( outgoingLight, kdSkyAt( reflect( - kdV, kdN ) ), kdPane * ( mix( 0.3, 0.16, kdDeep ) + 0.6 * pow( 1.0 - clamp( dot( kdN, kdV ), 0.0, 1.0 ), 3.0 ) ) );
	#endif
	#ifdef KD_ROAD
	if ( kdWet > 0.0 ) {
		float far = length( cameraPosition - vKdWorld );
		vec4 kdRip = texture2D( kdNoise, vKdLane * ${G.ripples} + vec2( kdTime * 0.31, -kdTime * 0.27 ) ) + texture2D( kdNoise, vKdLane * ${G.ripplesToo} - vec2( kdTime * 0.21, kdTime * 0.33 ) ) - 1.0;
		vec2 kdWave = kdRip.gb * ( 0.006 + 0.022 * kdRain * kdPuddle ) * smoothstep( 60.0, 4.0, far ) + ( kdSoft.ga - 0.5 ) * 0.008 * ( 1.0 - kdPuddle );
		vec3 kdNw = normalize( vec3( kdWave.x, 1.0, kdWave.y ) + kdN * 0.0001 );
		vec3 kdR = reflect( -kdV, kdNw );
		kdR.y = abs( kdR.y );
		float kdGloss = kdWet * mix( 0.42 + ${AT_NIGHT.damp.toFixed(2)} * min( kdLampColor.g, 1.0 ) * ( 1.0 - kdWet ) * ( 1.0 - kdWet ) * ( 1.0 - kdWet ), 1.0, kdPuddle ); // (at night a road that is only damp shines more than it is wet)
		float kdFresnel = 0.03 + 0.97 * pow( 1.0 - clamp( dot( kdNw, kdV ), 0.0, 1.0 ), 5.0 );
		vec3 kdSeen = kdSkyAt( kdR );
		if ( kdMirrorOn > 0.0 ) {
			// Asphalt is rough: the picture is smeared along the view, less where water stands on it.
			vec4 kdM = kdMirrorView * vec4( vKdWorld, 1.0 );
			vec2 kdUv = kdM.xy / kdM.w * 0.5 + 0.5 + kdWave * vec2( 0.8, 0.6 );
			// (Each look takes in the whole way to the next one, as the card does for a road seen at a flat angle: with single points a lamp stood there as a row of dots.)
			float kdLong = mix( 0.06, 0.018, kdPuddle ) * ( 0.7 + 0.6 * kdSoft.a );
			vec2 kdAcross = vec2( 0.0012, 0.0 ), kdDown = vec2( 0.0, kdLong ), kdWay = kdDown * kdSmear;
			vec3 kdPic = textureGrad( kdMirror, kdUv, kdAcross, kdWay ).rgb * 0.44 + ( textureGrad( kdMirror, kdUv + kdDown, kdAcross, kdWay ).rgb + textureGrad( kdMirror, kdUv - kdDown, kdAcross, kdWay ).rgb ) * 0.28;
			kdPic *= 1.0 + 1.2 * min( kdLampColor.g, 1.0 ) * smoothstep( 0.06, 0.5, max( kdPic.r, max( kdPic.g, kdPic.b ) ) ); // (at night: a lamp is far brighter than it is drawn, and drawn out this long little of it would be left)
			vec2 kdRim = smoothstep( vec2( 0.0 ), vec2( 0.04 ), kdUv ) * smoothstep( vec2( 1.0 ), vec2( 0.96 ), kdUv );
			kdSeen = mix( kdSeen, kdPic, kdRim.x * kdRim.y );
		}
		// The mirrored picture shows the lamps themselves; this adds the long gleam of each on the rough asphalt.
		if ( kdBeacons > 0.0 ) kdSeen += kdBeaconMirror( vKdWorld, kdR, 1.6, 14.0 ) * mix( 1.0, 0.3, kdMirrorOn );
		if ( kdLampColor.g > 0.0 ) kdSeen += kdLampColor * ( mix( 1.9, 1.4, kdMirrorOn ) * kdLampMirror( vKdLane, 0.0, normalize( reflect( -kdV, vec3( 0.0, 1.0, 0.0 ) ) + vec3( kdWave.x, 0.0, kdWave.y ) * 0.4 ), mix( 1.3, 0.6, kdPuddle ) ) );
		float kdShare = clamp( kdFresnel * kdGloss * 1.25, 0.0, 0.92 );
		outgoingLight = outgoingLight * ( 1.0 - kdShare ) + kdSeen * kdShare;
		outgoingLight += kdSunHere * kdDisc * kdGloss * 0.5 * pow( max( dot( kdR, kdSunDir ), 0.0 ), mix( 60.0, 400.0, kdPuddle ) );
	}
	#endif
	#ifdef KD_PAINT
	{
		vec3 kdR = reflect( -kdV, kdN );
		#ifdef KD_LIVE
		if ( kdLiveMid.w > 0.0 ) {
			kdLiveHere = kdLiveMid.w * smoothstep( ${LIVE.far.toFixed(1)}, ${LIVE.near.toFixed(1)}, distance( vKdWorld, kdLiveMid.xyz ) );
			// (A pixel of a bent sheet takes in a wide part of it. Where a pixel can have been left out before, nobody can say how wide.)
			#if defined( KD_SCREEN ) || defined( KD_FADE ) || defined( KD_PLATE )
			kdLiveBlur = 2.0;
			#elif ! defined( KD_GLOSS )
			vec3 kdTurnA = dFdx( kdR ), kdTurnB = dFdy( kdR );
			kdLiveBlur = 0.5 * log2( max( dot( kdTurnA, kdTurnA ), dot( kdTurnB, kdTurnB ) ) * ${((LIVE.size / 2) ** 2).toFixed(1)} + 1e-6 );
			#endif
		}
		#endif
		#ifdef KD_SCREEN
		// Every piece has come to lie a little askew.
		kdN = normalize( kdN + ( fract( kdPiece * vec3( 7.13, 13.7, 29.3 ) ) - 0.5 ) * ( 0.5 * kdBroken ) );
		#endif
		#ifdef KD_STILL
		float kdFlakes = kdFoil > 0.0 || vKdPolice.w > 0.5 ? 0.0 : 1.0; // (police paint is plain)
		#else
		const float kdFlakes = 1.0;
		#endif
		vec3 kdLook = clamp( vKdFinish.xyz, 0.0, 1.0 );
		float kdCoat = clamp( vKdSurface.x, 0.0, 1.0 ), kdMetal = kdLook.x * kdFlakes, kdRough = kdLook.y, kdOpen = 1.0 - kdLook.z;
		float kdFacing = clamp( dot( kdN, kdV ), 0.0, 1.0 ), kdSpec = max( dot( kdR, kdSunDir ), 0.0 );
		#ifdef KD_GLOSS
		// From here on kdN is the lacquer, a smooth sheet; the metal under it keeps the weave.
		vec3 kdUnderR = kdR;
		#ifdef KD_COAT
		// (A police car has none of this: its paint is plain.)
		float kdOwnPaint = clamp( vKdMade.x - 1.0, 0.0, 1.0 ) * kdFlakes;
		vec4 kdFlake = vec4( 0.0 );
		float kdFlakeSeen = 0.0;
		if ( kdFine > 0.0 && kdPaint.z * kdOwnPaint > 0.0 ) kdFlake = kdFlakesAt( vViewPosition, kdFlakeX, kdFlakeY, kdFlakeSeen );
		#endif
		kdOverRoad = max( abs( vViewPosition.z ) < 0.4 && abs( vViewPosition.x ) < 0.22 ? 0.34 : vViewPosition.y, 0.05 ); // (a wheel is a mesh around its own middle)
		float kdUnderFacing = kdFacing, kdUnderSpec = kdSpec;
		float kdTurns = min( dot( kdTurnX, kdTurnX ) + dot( kdTurnY, kdTurnY ), 0.6 ); // (an edge narrower than a pixel mirrors all that is round it at once: as if it were rough, else it is a row of dots)
		float kdWhole = 1.0 - smoothstep( 0.02, 0.2, kdTurns ); // (and it has no flat angle of its own at which it would be white)
		kdRough = min( 1.0, sqrt( kdRough * kdRough + kdTurns ) );
		kdN = inverseTransformDirection( kdSheet, viewMatrix ); kdR = reflect( - kdV, kdN );
		kdFacing = clamp( dot( kdN, kdV ), 0.0, 1.0 ); kdSpec = max( dot( kdR, kdSunDir ), 0.0 );
		if ( kdLiveHere > 0.0 ) kdLiveBlur = 0.5 * log2( kdTurns * ${(LIVE.size ** 2).toFixed(1)} + 1e-6 );
		#endif
		vec3 kdLampSeen = vec3( 0.0 ), kdBroad = vec3( 0.0 );
		if ( kdLampColor.g > 0.0 ) kdLampSeen = kdLampColor * ( 1.3 * ( 1.0 - kdCover ) * kdLampMirror( vKdLane, kdHeight, kdR, 0.12 ) );
		if ( kdBeacons > 0.0 ) kdLampSeen += kdBeaconMirror( vKdWorld, kdR, 5.0, 60.0 ) * 1.5;
${DROPS_BEND}		if ( kdBead > 0.0 ) kdLiveBlur = max( kdLiveBlur, 4.0 * kdBead ); // (a drop has all that is round it in a few pixels)
		// Metal flakes under the lacquer: a broad picture of the surroundings in the paint's own colour.
		#ifdef KD_GLOSS
		// (Chrome in a grille or a lamp sees little sky and shines all the same: it mirrors what is round it. At a flat angle every metal is white.)
		vec3 kdRound = vec3( 0.0 );
		if ( kdMetal > 0.0 ) kdRound = kdPolished( kdUnderR, kdRough );
		#ifdef KD_COAT
		if ( kdOwnPaint > 0.5 ) {
			// The car's own paint. Its flakes lie flat: straight on they are bright, from the side they are dark, and there the second colour comes through.
			float kdAside = 1.0 - kdFacing;
			vec3 kdBase = mix( diffuseColor.rgb, kdPaintEdge.rgb * ( 1.0 - 0.7 * kdLook.z ), kdPaintEdge.w * kdAside * kdAside );
			outgoingLight *= 1.0 - 0.94 * kdMetal;
			kdBase *= mix( 1.0, 0.15, kdAside ) * ( 1.0 + 0.5 * kdPaint.z * kdFlakeSeen * kdFlake.w );
			vec3 kdBack = kdRound * 2.4 + kdLampSeen * ( 1.0 - kdRough ) * 1.4 + kdLocal * 0.15 + kdLampColor * ( 0.04 * ( 1.0 - kdCover ) * ( 0.6 + 0.4 * kdN.y ) );
			if ( kdDisc > 0.0 ) kdBack += kdSunHere * ( kdDisc * 2.2 * ( ( 0.2 + 0.9 * ( 1.0 - kdRough ) ) * pow( kdSpec, mix( 320.0, 9.0, kdRough ) ) + 0.35 * ( 1.0 - kdRough ) * pow( kdSpec, 50.0 ) ) );
			if ( kdDisc * kdFlakeSeen > 0.0 ) kdBack += kdSunHere * ( kdDisc * 4.0 * kdPaint.z * kdFlakeSeen * ( 0.5 + 0.5 * kdFlake.w ) * pow( max( dot( reflect( - kdV, normalize( kdN + kdFlake.xyz * 0.45 ) ), kdSunDir ), 0.0 ), 100.0 ) );
			vec3 kdMuch = max( kdBack - 1.5, 0.0 );
			kdBack = min( kdBack, 1.5 ) + kdMuch / ( 1.0 + 1.2 * kdMuch ); // (in the evening the whole sky is as bright as a lamp: the paint would wash out)
			outgoingLight += kdBase * ( kdMetal * mix( 0.68, 1.0, kdOpen ) ) * kdBack;
		} else
		#endif
		if ( kdMetal > 0.0 ) {
			float kdFlat5 = 1.0 - kdUnderFacing; kdFlat5 *= kdFlat5 * kdFlat5 * kdFlat5 * kdFlat5;
			vec3 kdBase = diffuseColor.rgb * mix( mix( 0.5, 0.9, 1.0 - kdRough ), 1.0, kdUnderFacing );
			kdBase = max( mix( vec3( dot( kdBase, vec3( 0.3, 0.55, 0.15 ) ) ), kdBase, 1.0 + 0.9 * kdCoat ), 0.0 ); // (deep under the lacquer: a colour looks fuller through it)
			kdBase += ( max( vec3( 1.0 - kdRough ), kdBase ) - kdBase ) * ( kdWhole * kdFlat5 * 0.8 * ( 1.0 - kdCoat ) );
			outgoingLight *= ( 1.0 - 0.88 * kdMetal ) * mix( 1.0, 0.3, kdCoat );
			vec3 kdBack = kdRound * ( mix( 1.3, 1.0, kdDisc ) * mix( 1.3, 1.8, kdCoat ) ) + kdLampSeen * ( 1.0 - kdRough ) * 1.4 + kdLocal * ( 0.24 + 0.2 * kdCoat ) + kdLampColor * ( 0.05 * ( 1.0 - kdCover ) * ( 0.6 + 0.4 * kdN.y ) ); // (and the lamps' light lies on it)
			if ( kdDisc > 0.0 ) kdBack += kdSunHere * ( kdDisc * ( ( 0.2 + 0.9 * ( 1.0 - kdRough ) ) * pow( kdUnderSpec, mix( 320.0, 9.0, kdRough ) ) + 0.35 * ( 1.0 - kdRough ) * pow( kdUnderSpec, 24.0 ) ) );
			outgoingLight += kdBase * ( kdMetal * mix( 0.68, 1.0, kdOpen ) ) * kdBack;
		}
		#else
		if ( kdMetal > 0.0 ) {
			// The flakes lie flat: looked at from the side the colour is deeper.
			vec3 kdBase = diffuseColor.rgb * mix( 0.36, 1.0, kdFacing );
			outgoingLight *= 1.0 - 0.82 * kdMetal;
			kdBroad = kdAround( kdR, kdRough );
			vec3 kdBack = kdBroad * 1.5 + kdLampSeen * ( 1.0 - kdRough );
			if ( kdDisc > 0.0 ) kdBack += kdSunHere * ( kdDisc * ( 0.16 + 0.5 * ( 1.0 - kdRough ) ) * pow( kdSpec, mix( 180.0, 7.0, kdRough ) ) ); // (no disc by night and in rain)
			outgoingLight += kdBase * ( kdMetal * mix( 0.45, 1.0, kdOpen ) ) * kdBack;
		}
		#endif
${DROPS_LENS}		// The lacquer itself: a sharp mirror, weak from above and strong at a flat angle. Rubber and plastic have a dull one.
		float kdShare = ( 0.045 + 0.7 * pow( 1.0 - kdFacing, 5.0 ) ) * kdCoat * mix( 0.25, 1.0, kdOpen ), kdDull = kdMetal > 0.0 ? 0.0 : kdRough;
		#ifdef KD_GLOSS
		if ( kdMetal > 0.0 ) kdDull = sqrt( kdTurns );
		#endif
		#ifdef KD_GLOSS
		float kdLean = kdWhole * pow( 1.0 - kdFacing, 5.0 );
		kdShare = ( 0.05 + 0.8 * kdLean ) * kdCoat * mix( 0.55, 1.0, kdOpen );
		float kdLine = 1.0;
		#ifdef KD_COAT
		// (On a bright paint a little more of a mirror; but a bonnet under the open sky stays in its colour.)
		float kdTop = kdOwnPaint * smoothstep( 0.6, 0.95, kdN.y );
		kdShare *= 1.0 + 0.1 * kdOwnPaint - 0.45 * kdTop;
		kdLine = ( 1.0 + 0.6 * kdOwnPaint * ( 1.0 - min( kdLampColor.g, 1.0 ) ) ) * ( 1.0 - 0.6 * kdTop );
		#endif
		#endif
${DROPS_SHARE}
		#ifdef KD_GLOSS
		// Sharp from every side, and the sun in it as a hard spark with a soft one round it.
		// (What the lacquer shows of the sky is dark high up and brightest low over the hills, as in a photograph taken with a filter: so the paint keeps its colour on top, and a line of light runs along the shoulder.)
		vec3 kdSeen = kdPolished( kdR, kdDull ) * mix( 1.0, 0.5, smoothstep( 0.2, 0.75, kdR.y ) );
		outgoingLight = mix( outgoingLight, kdSeen + kdLampSeen * ( 1.3 - kdDull ), min( kdShare, kdBead > 0.0 ? 0.92 : 0.8 ) );
		outgoingLight += ( kdSkyLow * 0.8 + kdSkyTop * 0.2 + kdSun * ( 0.12 * kdDisc ) + kdLampColor * 0.25 ) * ( 2.2 * mix( kdDimmed(), 1.0, kdLiveHere ) * ( 1.0 - ${LIVE.shoulder.toFixed(2)} * kdLiveHid * ( 1.0 - kdLiveNight() ) ) * kdLine * ( 0.06 + 0.3 * kdLean ) * kdCoat * kdOpen * ( 1.0 - kdCover ) * ( 1.0 - kdDull ) * smoothstep( 0.1, 0.17, kdR.y ) * smoothstep( 0.42, 0.24, kdR.y ) );
		if ( kdDisc > 0.0 ) outgoingLight += kdSunHere * ( kdDisc * kdCoat * kdOpen * ( mix( 1.7, 0.06, kdDull ) * pow( kdSpec, mix( kdBead > 0.0 ? 180.0 : 1300.0, 10.0, kdDull ) ) + ( 1.0 - kdDull ) * ( 0.24 * pow( kdSpec, 150.0 ) + 0.05 * pow( kdSpec, 22.0 ) ) ) );
		#else
		// (Over metal flakes, where one looks straight at it, the lacquer mirrors so little that their broad picture does for it, too. So it does in a drop.)
		float kdSharp = kdMetal > 0.0 ? clamp( kdShare * 22.0 - 1.5, 0.0, 1.0 ) * ( 1.0 - kdBead ) : 1.0;
		if ( kdSharp > 0.0 ) kdBroad = mix( kdBroad, kdAround( kdR, kdDull ), kdSharp );
		outgoingLight = mix( outgoingLight, kdBroad + kdLampSeen * ( 1.0 - 0.8 * kdDull ), min( kdShare, kdBead > 0.0 ? 0.92 : 0.6 ) );
		if ( kdDisc > 0.0 ) outgoingLight += kdSunHere * ( kdDisc * kdCoat * kdOpen * ( mix( 0.9, 0.05, kdDull ) * pow( kdSpec, mix( kdBead > 0.0 ? 180.0 : 900.0, 10.0, kdDull ) ) + 0.1 * ( 1.0 - kdDull ) * pow( kdSpec, 90.0 ) ) );
		#endif
${dropsGlint(LAMP)}
		#ifndef KD_GLASS
		if ( kdEdgeOn > 0.0 ) {
			// The edge of light: as thin as where the body turns away from us. Most of it in the car's own colour, so that one still tells whose car it is; and less where a lamp shines on it.
			float kdEdge = 1.0 - kdFacing;
			kdEdge *= kdEdge; kdEdge *= kdEdge * kdOpen * kdCoat * ( 1.0 - kdCover ); // (what is inside has no lacquer)
			#ifdef KD_GLOSS
			kdEdge *= kdWhole;
			#endif
			float kdLate = clamp( kdLampColor.g * 0.66, 0.0, 1.0 );
			vec3 kdCool = ( kdSkyMid * 1.8 + kdSkyLow * 0.6 + kdSun * ( 0.4 * kdLate ) ) / ( 1.0 + 5.0 * kdLocal.g );
			vec3 kdTint = mix( vec3( 1.0 ), diffuseColor.rgb / max( max( diffuseColor.r, diffuseColor.g ), max( diffuseColor.b, 0.08 ) ), 0.8 );
			kdCool = mix( kdCool, kdTint * dot( kdCool, vec3( 0.3, 0.4, 0.3 ) ), 0.7 ); // (the night's light is blue: a red car would have no edge at all)
			outgoingLight += kdCool * ( kdEdge * ( 0.55 + 0.45 * kdN.y ) * mix( ${RIM.day.toFixed(2)}, ${RIM.night.toFixed(2)}, kdLate ) );
			if ( kdDisc > 0.0 ) outgoingLight += kdSunHere * kdTint * ( ${RIM.sun.toFixed(2)} * kdDisc * kdEdge * clamp( 1.2 - 2.5 * kdSunDir.y, 0.0, 1.0 ) * smoothstep( 0.1, 0.9, - dot( kdV, kdSunDir ) ) );
			if ( kdBehind.w > 0.0 ) {
				vec3 kdTo = kdBehind.xyz - vKdWorld;
				float kdFar = dot( kdTo, kdTo );
				kdTo *= inversesqrt( kdFar );
				outgoingLight += ( diffuseColor.rgb + 0.04 ) * vec3( 1.0, 0.94, 0.82 ) * ( ${RIM.behind.toFixed(2)} * kdBehind.w * max( dot( kdN, kdTo ), 0.0 ) * smoothstep( 0.6, 0.9, - dot( kdTo, kdHeadDir ) ) * 60.0 / ( 40.0 + kdFar ) * max( 1.0 - kdFar * 0.0011, 0.0 ) );
			}
		}
		#endif
		// Lamps burn by day too, as cars do now: bright enough to be seen, not to dazzle.
		#ifdef KD_GLOSS
		// (Glints are held down to about twice white: of a thin edge that is far brighter one sees every step.)
		vec3 kdOver = max( outgoingLight - 1.0, 0.0 );
		outgoingLight = min( outgoingLight, 1.0 ) + kdOver / ( 1.0 + 0.8 * kdOver );
		#endif
		#ifdef KD_SKIN
		// A lamp that burns has its own colour, not that of the light laid over its chrome: white or red, or what its picture says.
		float kdBurns_ = clamp( max( vKdSurface.y, vKdSurface.z ), 0.0, 1.0 );
		if ( kdBurns_ > 0.0 ) {
			float kdTop = max( max( diffuseColor.r, diffuseColor.g ), max( diffuseColor.b, 0.001 ) ), kdPure = smoothstep( 0.35, 0.8, 1.0 - min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) ) / kdTop );
			vec3 kdHue = mix( vKdSurface.y >= vKdSurface.z ? vec3( 1.0, 0.95, 0.87 ) : vec3( 1.0, 0.018, 0.024 ), diffuseColor.rgb / kdTop, kdPure );
			outgoingLight = mix( outgoingLight, kdHue * ( ${SKIN_LAMP.toFixed(1)} * max( kdCarLights, ${SKIN_LAMP_DAY.toFixed(2)} ) ), kdBurns_ );
		}
		#else
		outgoingLight += vec3( 2.4, 2.25, 2.0 ) * ( vKdSurface.y * max( kdCarLights, 0.42 ) ) + vec3( 2.6, 0.05, 0.06 ) * ( vKdSurface.z * max( kdCarLights, 0.22 ) );
		#endif
		outgoingLight = max( outgoingLight, vec3( 0.0 ) );
		#ifdef KD_STILL
		if ( vKdPolice.w < - 0.5 ) outgoingLight += vKdPolice.rgb;
		#endif
		#ifdef KD_GLASS
		// Window glass: dark, and the more of a mirror the flatter one looks at it.
		diffuseColor.a = opacity + kdShare * 1.25 + kdBead * ( 0.12 + 0.5 * kdRim );
		if ( kdDisc > 0.0 ) diffuseColor.a += 0.6 * pow( kdSpec, 300.0 ) * kdDisc;
		diffuseColor.a = clamp( diffuseColor.a, 0.0, 1.0 );
		#ifdef KD_SCREEN
		// A crack catches the light; broken glass is milky.
		vec3 kdGlint = kdSkyLow * 0.55 + kdSkyTop * 0.25 + kdSunHere * ( 0.12 * kdDisc ) + kdLocal * 0.5;
		outgoingLight = mix( outgoingLight, outgoingLight * 0.6 + kdGlint * ( 0.25 + 0.35 * fract( kdPiece * 17.3 ) ), kdBroken * 0.8 );
		outgoingLight = mix( outgoingLight, kdGlint * 1.5, kdCrack );
		diffuseColor.a = max( diffuseColor.a, max( kdCrack * 0.95, kdBroken * 0.62 ) );
		#endif
		#endif
	}
	#endif
`;

/** Rock shows its faces, not smooth hills: each triangle its own direction, roughened by the noise. */
const FRAGMENT_NORMAL = /* glsl */`
	#ifdef KD_DECOR
	normal = normalize( normal + ( viewMatrix * vec4( kdTilt * ( 1.0 - kdRock ), 0.0 ) ).xyz );
	if ( kdRock > 0.01 ) {
		vec3 kdFace = normalize( cross( kdDx, kdDy ) + normal * 1e-7 );
		kdFace *= sign( dot( kdFace, normal ) + 0.0001 );
		vec3 kdRough = texture2D( kdNoise, vec2( ( vKdLane.y + vKdLane.x ) * 0.11, vKdWorld.y * 0.13 ) ).gbr - 0.5;
		normal = normalize( mix( normal, kdFace, 0.8 * kdRock ) + kdRough * ( 0.75 * kdRock ) );
	}
	#endif
	#ifdef KD_ROAD
	normal = normalize( normal + ( viewMatrix * vec4( kdStone.x, 0.0, kdStone.z, 0.0 ) ).xyz * 0.22 );
	#endif
`;

/** The lacquer lies over a weave as a smooth sheet: only the metal under it follows the relief. */
const GLOSS_NORMAL = /* glsl */`
	vec3 kdSheet = normal, kdTurnX = dFdx( kdSheet ), kdTurnY = dFdy( kdSheet ); // (before a pixel of a faded car or a net can be left out: after that they are not known)
`;
const SKIN_PLACE = /* glsl */`
	vec3 kdSeenAt = ( viewMatrix * vec4( vKdWorld, 1.0 ) ).xyz, kdSeenX = dFdx( kdSeenAt ), kdSeenY = dFdy( kdSeenAt );
`;
/** The relief of a picture, seen from the camera as `normal` is. (Low has none, and nothing to ask for.) */
const SKIN_NORMAL = /* glsl */`
	if ( kdFine > 0.0 ) normal = kdRelief( normal, kdSeenX, kdSeenY );
`;

/** Cars: only the paint takes the car's own colour; and wheels turn by the way their car has come along the road. */
/**
 * How far a car's front or rear is pushed in travels with its colour, so no car needs a shape of its own: `red` plus this.
 * `front` and `rear` 0..1.
 */
export function dented(red: number, front: number, rear = 0): number {
  const step = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 7);
  return red + 2 * (step(front) + 8 * step(rear));
}

/** While a car indicates, the white of its headlamps burns only so much, as on real cars: at night an orange light beside or in it would not be seen. That travels with its colour, too: `blue` plus this. */
export const dimmed = (blue: number, on: boolean): number => (on ? blue + 2 : blue);
const DIMMED = 0.12;

/** The sheet metal gives way: a function of the place alone, so the pieces of the body stay together. */
export const DENT = /* glsl */`
	#ifdef USE_INSTANCING_COLOR
	float kdDent = floor( mod( instanceColor.r, 128.0 ) * 0.5 );
	if ( kdDent > 0.5 ) {
		float kdRear = floor( kdDent / 8.0 ), kdFront = kdDent - 8.0 * kdRear, kdEnd = transformed.z > 0.0 ? kdFront / 7.0 : kdRear / 7.0;
		float kdIn = kdEnd * smoothstep( 0.95, 2.15, abs( transformed.z ) );
		vec3 kdMetalAt = transformed;
		#ifdef KD_STILL
		if ( kdBadge > - 0.5 ) kdMetalAt.y += 0.57 * mod( ${BADGE_SETS}, 2.0 ); // (the wreck of a police car is drawn from its middle, what is mounted on it from the road: both have to give way alike)
		#endif
		vec3 kdWave = sin( kdMetalAt.yxz * vec3( 7.3, 9.1, 11.7 ) + kdMetalAt.xyx * vec3( 3.1, 2.3, 4.9 ) + vec3( 0.4, 1.9, 3.3 ) );
		float kdFold = kdEnd * smoothstep( 0.8, 1.25, abs( transformed.z ) ) * ( 1.0 - smoothstep( 1.45, 2.0, abs( transformed.z ) ) );
		transformed += vec3( 0.07 * kdWave.z * kdIn, kdFold * ( 0.075 + 0.05 * kdWave.y ) + 0.05 * kdIn * kdWave.x, - sign( transformed.z ) * kdIn * ( 0.4 + 0.15 * kdWave.x + 0.09 * kdWave.y ) );
		#ifdef KD_STILL
		if ( axle.x > 8.5 ) transformed.y += 0.035 * kdEnd * smoothstep( 0.8, 1.5, abs( transformed.z ) ); // (a word on a sheet stays over the folds)
		#endif
		#ifndef FLAT_SHADED
		vNormal = normalize( vNormal + normalMatrix * mat3( instanceMatrix ) * ( kdWave.zxy * ( 0.75 * kdIn + 0.4 * kdFold ) ) );
		#endif
	}
	#endif
`;
const PAINT_COLOR = /* glsl */`
	#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
	vColor = vec4( 1.0 );
	#endif
	#ifdef USE_COLOR
	vColor.rgb *= color;
	#endif
	#ifdef USE_INSTANCING_COLOR
	vColor.rgb *= mix( vec3( 1.0 ), mod( instanceColor, 2.0 ), surface.w );
	#endif
	${POLICE_VERTEX}	vKdMade = vec4( surface.x, finish.xyz );
	${PAINT_MADE}	vKdBurn = surface.y - surface.z;
	#if defined( KD_STILL ) && defined( USE_INSTANCING_COLOR )
	if ( instanceColor.b > 1.9 ) vKdBurn = surface.y * ${DIMMED.toFixed(2)} - surface.z; // (dimmed)
	#endif
	#ifdef KD_STILL
	vKdBadge = vKdPolice.w;
	#endif
`;
/**
 * What the corners of a car tell its pixels, in as few numbers as it goes: a car has up to 200,000 of them, and each number more costs
 * about 1 % of the pictures a second on High. A lamp is a headlamp or a tail lamp, over 0 or under it. The place along the road is the
 * world's z; how much sun the clouds let through goes with the colour; the place on the car, or in the picture of the police paint, goes
 * in three's vViewPosition, which nothing here reads (onCar, paintDrops.ts); how far off it is, and where in the map of the sun's shadows,
 * follows from the place in the world. The names stay what they were. Two traps, both measured or seen: the word flat (on Windows the
 * browser then puts a geometry shader behind every triangle, and the picture takes half as long again), and several values packed into
 * one number (some triangles of the simple cars join two materials: what lies between two packed numbers is noise).
 */
const SHADOW_AT = 'varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];';
if (!THREE.ShaderChunk.shadowmap_pars_fragment.includes(SHADOW_AT)) throw new Error('three.js changed its shadow chunk');
/**
 * Where a triangle faces, when three shades flat: it does so by itself for a shape without normals, and the shaders made ahead at load are
 * made with empty shapes; our own windscreen then keeps such a shader. three asks vViewPosition for it, which is the place on the car here:
 * for these lines the word means again what three means by it. (The include itself stays: plates.ts looks for it.)
 */
const PAINT_NORMAL = /* glsl */`#define vViewPosition ( - ( viewMatrix * vec4( vKdWorld, 1.0 ) ).xyz )
#include <normal_fragment_begin>
#undef vViewPosition`;
const PAINT_SHADOW = /* glsl */`
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	vDirectionalShadowCoord[ 0 ] = directionalShadowMatrix[ 0 ] * vec4( vKdWorld, 1.0 );
	#endif
`;
const PAINT_PARS = /* glsl */`
varying float vKdBeside, vKdBurn;
varying vec4 vKdMade;
#define vKdLane vec2( vKdBeside, vKdWorld.z )
#define vKdSunny vColor.a
#ifdef KD_SKIN
#define vKdSurface vec3( vKdMade.x, kdSkinLit * vec2( max( vKdBurn, 0.0 ), max( - vKdBurn, 0.0 ) ) )
#else
#define vKdSurface vec3( vKdMade.x, max( vKdBurn, 0.0 ), max( - vKdBurn, 0.0 ) )
#endif
#define vKdFinish vKdMade.yzw
#ifdef KD_STILL
varying float vKdBadge;
#define vKdPolice vec4( vViewPosition, vKdBadge )
#endif
#ifdef USE_FOG
uniform vec3 fogColor;
uniform float fogNear, fogFar;
#define vFogDepth dot( cameraPosition - vKdWorld, vec3( viewMatrix[ 0 ].z, viewMatrix[ 1 ].z, viewMatrix[ 2 ].z ) )
#endif
`;
const SPIN_NORMAL = /* glsl */`
	#ifdef KD_SPIN
	float kdC = 1.0, kdS = 0.0;
	if ( axle.z > 0.0 ) {
		// (Two parts: far down the road one number would be too coarse, and the wheels would jerk.)
		float kdTurn = mod( instanceMatrix[ 3 ].z * axle.z + mod( kdOriginZ * axle.z, 6.2831853 ), 6.2831853 ) * sign( instanceMatrix[ 2 ].z );
		kdC = cos( kdTurn ); kdS = sin( kdTurn );
		objectNormal.yz = vec2( kdC * objectNormal.y - kdS * objectNormal.z, kdS * objectNormal.y + kdC * objectNormal.z );
	}
	#endif
	// The wheel of a player's car turns as a whole; what does not turn goes back by as much (playerCarView.ts).
	#if defined( KD_STILL ) && defined( USE_INSTANCING_COLOR )
	float kdC = 1.0, kdS = 0.0;
	if ( axle.z < 0.0 ) {
		kdC = cos( instanceColor.g ); kdS = sin( instanceColor.g );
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
	#if defined( KD_STILL ) && defined( USE_INSTANCING_COLOR )
	if ( axle.z < 0.0 ) transformed.yz = vec2( kdC * transformed.y - kdS * transformed.z, kdS * transformed.y + kdC * transformed.z );
	#endif
`;

/** Far away it would be smaller than a pixel, and so bright that it blinked as it falls on one or between two. There it is drawn as large as a pixel, and as much weaker (FRAGMENT_LIGHT). */
const REFLECT = /* glsl */`
	#if defined( USE_COLOR ) && defined( USE_INSTANCING )
	if ( color.r > 1.5 ) {
		float kdLeast = kdPixel * ${REFLECTOR.pixels.toFixed(1)} * distance( cameraPosition, ( modelMatrix * instanceMatrix[ 3 ] ).xyz );
		transformed.x *= max( kdLeast * ${(1 / REFLECTOR.wide).toFixed(4)}, 1.0 );
		transformed.y = ${REFLECTOR.y.toFixed(2)} + ( transformed.y - ${REFLECTOR.y.toFixed(2)} ) * max( kdLeast * ${(1 / REFLECTOR.high).toFixed(4)}, 1.0 );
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

/** 'traffic': paint, with wheels the shader turns. 'glass': paint one can look through; 'screen': the same, and it can break; 'faded': a car one can drive through, drawn with a share of its pixels left out, so that
 * only its outside shows. 'person': a prop with skin (flesh.ts). 'plant': a prop that sways; 'leaf': one near by, with its leaves cut out. 'town': houses. 'works': what is built in a tunnel or on a high bridge. */
export type SurfaceKind = 'road' | 'decor' | 'works' | 'prop' | 'person' | 'plant' | 'leaf' | 'town' | 'paint' | 'traffic' | 'glass' | 'screen' | 'faded';

/** A pixel at the edge of a triangle takes its direction from a place inside it. From outside, where the numbers run on, narrow edges of a mirror came out as rows of white dots. */
const INNER_NORMAL = (chunk: string): string => { if (!chunk.includes('varying vec3 vNormal;')) throw new Error('three.js changed its normals'); return chunk.replace('varying vec3 vNormal;', 'centroid varying vec3 vNormal;'); };

/** Give a Lambert material the world's lamps, headlights and water. `skin`: the pictures of a car that has any (skins/); `coat`: the paint of one that has its own (paints.ts); without either nothing of a shader changes. */
export function patchSurface<T extends THREE.MeshLambertMaterial>(material: T, kind: SurfaceKind, skin?: SkinUniforms | null, coat?: PaintUniforms | null): T {
  const defines: Record<string, string> = {};
  const paint = kind === 'paint' || kind === 'traffic' || kind === 'glass' || kind === 'screen' || kind === 'faded';
  if (paint) defines.KD_PAINT = '';
  else if (kind === 'prop' || kind === 'person' || kind === 'plant' || kind === 'leaf' || kind === 'town') defines.KD_PROP = '';
  else defines[`KD_${kind.toUpperCase()}`] = '';
  if (kind === 'traffic') defines.KD_SPIN = '';
  if (kind === 'paint' || kind === 'faded') defines.KD_STILL = '';
  if (kind === 'faded') defines.KD_FADE = '';
  if (kind === 'glass' || kind === 'screen') defines.KD_GLASS = '';
  if (kind === 'screen') defines.KD_SCREEN = '';
  if (kind === 'plant' || kind === 'leaf') defines.KD_SWAY = '';
  if (kind === 'leaf') defines.KD_LEAF = '';
  if (kind === 'town') defines.KD_TOWN = '';
  if (kind === 'person') defines.KD_PERSON = '';
  defines.KD_AIR = '';
  // Height over the road, for the distance to the lamps: exact enough for cars and rails, zero on the road itself.
  defines.KD_HEIGHT = kind === 'road' ? '0.0' : paint ? '1.0' : kind === 'works' ? 'clamp( vKdBuilt.y, 0.0, 8.0 )' : 'clamp( vKdWorld.y - kdRoadY, 0.0, 8.0 )';
  // The same for a tunnel's lamps, which hang low: the height of the road at the camera is not good enough there.
  defines.KD_TUBE_HEIGHT = kind === 'road' ? '0.0' : kind === 'works' ? 'vKdBuilt.y' : '1.0';
  // (KD_GLOSS: the polished finish of a show car. KD_SKIN: that, and pictures. KD_COAT: that, and a paint of its own.)
  if (skin) defines.KD_GLOSS = defines.KD_SKIN = '';
  if (coat) defines.KD_GLOSS = defines.KD_COAT = '';
  material.userData.kind = kind;
  material.defines = { ...(material.defines ?? {}), ...defines };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, WORLD, skin, coat);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX}`);
    if (kind === 'person') {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${FLESH_VERTEX_PARS}`)
        .replace('#include <project_vertex>', `#include <project_vertex>\n#ifdef USE_INSTANCING${fleshVertex('mat3( instanceMatrix )')}#elif defined( USE_SKINNING )${fleshVertex('mat3( skinMatrix )')}#else\n\tvKdFlesh = flesh.xyy;\n#endif`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_pars_begin>', `${FLESH_PARS}\n#include <lights_pars_begin>`);
    }
    if (kind === 'prop') shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${REFLECT}`);
    if (kind === 'plant' || kind === 'leaf') shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAY}`);
    if (paint) {
      shader.vertexShader = onCar(shader.vertexShader)
        .replace('#include <shadowmap_pars_vertex>', '').replace('#include <shadowmap_vertex>', '')
        .replace('#include <color_vertex>', PAINT_COLOR)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${SPIN_NORMAL}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SPIN_POSITION}${DENT}`);
    }
    if (skin || coat) shader.vertexShader = shader.vertexShader.replace('#include <normal_pars_vertex>', INNER_NORMAL(THREE.ShaderChunk.normal_pars_vertex));
    if (coat) shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${PAINT_UNIFORMS}`);
    if (skin) shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${SKIN_VERTEX_PARS}`).replace('#include <project_vertex>', `#include <project_vertex>\n${SKIN_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', paint ? `#include <common>\n${PAINT_PARS}${skin ? SKIN_PARS : ''}${coat ? FLAKE_PARS : ''}${PARS.replace('varying vec2 vKdLane;', '')}${DROPS_PARS}` : `#include <common>\nvarying float vKdSunny;\n${PARS}`)
      .replace('#include <color_fragment>', paint ? (skin ? `${SKIN_STEPS}\tdiffuseColor.rgb *= kdPictured( vColor.rgb, 1.0 - 0.7 * vKdFinish.z );` : `${coat ? FLAKE_STEPS : ''}diffuseColor.rgb *= vColor.rgb;`) : '#include <color_fragment>')
      .replace('#include <fog_pars_fragment>', paint ? '' : '#include <fog_pars_fragment>')
      .replace('#include <shadowmap_pars_fragment>', paint ? THREE.ShaderChunk.shadowmap_pars_fragment.replace(SHADOW_AT, `uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];\n\t\t${SHADOW_AT.slice('varying '.length)}`) + CAR_SHADOW : '#include <shadowmap_pars_fragment>')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${farOn(kind)}\treflectedLight.directDiffuse *= vKdSunny * kdSunShare;\n\treflectedLight.indirectDiffuse *= ( 1.0 - 0.97 * kdCover ) * kdOpenSky;`)
      .replace('#include <normal_fragment_begin>', paint ? `${DROPS_STEPS}${PAINT_SHADOW}${PAINT_NORMAL}\n${skin || coat ? GLOSS_NORMAL : ''}${skin ? SKIN_PLACE : ''}${FRAGMENT_COLOR}` : `${FRAGMENT_COLOR}\n#include <normal_fragment_begin>`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAGMENT_NORMAL}${skin ? SKIN_NORMAL : ''}`)
      .replace('#include <opaque_fragment>', `${FRAGMENT_LIGHT}\n#include <opaque_fragment>`);
    if (skin || coat) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_pars_fragment>', INNER_NORMAL(THREE.ShaderChunk.normal_pars_fragment));
    if (kind === 'road' || kind === 'decor') shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${SUN_SHADOW}`);
  };
  material.customProgramCacheKey = () => `kd-${kind}${skin ? '-skin' : coat ? '-coat' : ''}`;
  return richly(material, paint && kind !== 'traffic'); // (players' cars mirror what stands round them: liveMirror.ts)
}

let lineFrom = Number.NaN;
let lineOf = Number.NaN;
let darkFrom = Number.NaN, darkAt = Number.NaN, darkOf = Number.NaN;

/** Update the shared uniforms for this frame. `clock`: seconds that stop in a pause, for what moves; `runSeconds`: the run's, so everyone has the same clouds. `z`: the camera's distance along the road, `originZ`: the floating origin. */
export function updateWorld(l: Readonly<Light>, wet: number, rain: number, clock: number, runSeconds: number, road: Road, z: number, originZ: number): void {
  const w = WORLD;
  w.kdSkyTop.value.fromArray(l.skyTop);
  w.kdSkyMid.value.fromArray(l.skyMid);
  w.kdSkyLow.value.fromArray(l.skyLow);
  w.kdFire.value.fromArray(l.fire);
  w.kdPale.value = 1 - l.colour;
  w.kdFog.value.fromArray(l.fog);
  w.kdHaze.value.fromArray(l.haze);
  w.kdSun.value.fromArray(l.sun).multiplyScalar(Math.max(l.sunPower, 0.25 * l.disc));
  w.kdSunDir.value.set(l.dirX, l.dirY, l.dirZ);
  w.kdFireDir.value.set(l.fireX, l.fireY, l.fireZ);
  w.kdCloudDir.value.set(l.cloudX, l.cloudZ);
  w.kdBelow.value.fromArray(l.below).multiplyScalar(0.35 * l.ambient);
  w.kdFlesh.value = w.kdFine.value;
  w.kdLampColor.value.fromArray(l.lamp).multiplyScalar(LAMP.light * l.lamps);
  w.kdDisc.value = l.disc;
  w.kdWet.value = wet < 0.02 ? 0 : wet;
  w.kdRain.value = rain;
  w.kdTime.value = clock % 1000;
  w.kdDrift.value.set(runSeconds * 0.00035, runSeconds * 0.0009);
  w.kdShade.value = l.shade;
  w.kdRoadY.value = road.elevation(z);
  w.kdMist.value.set(w.kdFine.value > 0 ? l.mist : 0, 0.12, w.kdRoadY.value - 2);
  w.kdOriginZ.value = originZ;
  w.kdCarLights.value = l.carLights;
  w.kdNoise.value ??= noiseTexture();
  const from = roadLineFrom(z);
  w.kdRoadFrom.value = from - originZ;
  if (from !== lineFrom || road.seed !== lineOf) {
    lineFrom = from;
    lineOf = road.seed;
    for (let i = 0; i < ROAD_LINE.points; i++) w.kdRoadAt.value[i] = road.lateral(from + i * ROAD_LINE.step);
  }
  // Which lamps are off, for the 16 posts before us and behind us (800 m; nothing is drawn further off than 700): one bit each, by their number counted from the origin.
  const post = Math.floor(z / LAMP.spacing);
  if (post !== darkAt || originZ !== darkFrom || road.seed !== darkOf) {
    darkAt = post;
    darkFrom = originZ;
    darkOf = road.seed;
    let bits = 0;
    for (let n = post - 16; n < post + 16; n++) if (lampOff(road.seed, n)) bits |= 1 << ((n - Math.round(originZ / LAMP.spacing)) & 31);
    w.kdDark.value = bits >>> 0;
  }
}

/** Ends of the nearest tunnels or bridges, from works.ts. */
const spans = new Float64Array(NEAR_WORKS * 2);
function nearWorks(road: Road, kind: number, z: number, originZ: number, reach: number, out: readonly THREE.Vector4[]): number {
  const n = worksAround(road.seed, kind, z, reach, spans);
  for (let i = 0; i < NEAR_WORKS; i++) {
    if (i >= n) { out[i].set(1e6, -1e6, 0, 0); continue; } // (nothing lies in it)
    const from = spans[i * 2], to = spans[i * 2 + 1], a = road.lateralSlope(from), b = road.lateralSlope(to);
    out[i].set(from - originZ, to - originZ, a / Math.sqrt(1 + a * a), b / Math.sqrt(1 + b * b));
  }
  return n;
}

/** Tell the shaders which tunnels and high bridges are near (after updateWorld). `far`: how far is drawn; `lamps` 0..1: how much of a night it is. By day a tunnel is lit less than the world outside, and the eyes have to get used to it (game.ts). */
export function updateWorks(road: Road, z: number, originZ: number, far: number, lamps: number): void {
  const w = WORLD;
  w.kdTubes.value = nearWorks(road, TUNNEL, z, originZ, far + 100, w.kdTube.value) > 0 ? far : 0;
  w.kdDecks.value = nearWorks(road, BRIDGE, z, originZ, far + 100, w.kdDeck.value) > 0 ? 1 : 0;
  w.kdTubeColor.value.set(1, 0.86, 0.64).multiplyScalar(0.17 + 0.17 * lamps);
}
