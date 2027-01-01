// Number plates with the players' names, front and rear of every player's car: one mesh drawn in one go, one picture with a row for
// each of the eight places in a room (platePicture.ts). A file of its own that comes behind the menu.
// - Where they sit on each car is measured on the models, at every level of detail (PLACES); tests/render/plates.test.ts holds
//   them against the bodywork.
// - When the front is pushed in, the plate leans on its folds, a little bent (plateFolds.ts); after a crash it hangs from one of
//   its screws.
// - From further off a plate shows its name alone, as big as it goes, and is a little bigger itself (FAR): friends follow each other
//   at 30 m, where a name in its usual size is two pixels high.
// - It is paint like the rest of the car (sun, lamps, wet, fog), and more: letters that stand out a little and have their own
//   light and shade, foil that throws the headlights back, two small lamps of its own over the rear one.
import * as THREE from 'three';
import { MAX_PLAYERS } from '../net/protocol';
import { CAR_IDS, type CarId } from '../vehicle/cars';
import { ORIGIN } from '../vehicle/shapes';
import { GHOST_OPACITY } from './ghostWreck';
import { PLATE, PlatePicture, ROWS } from './platePicture';
import { onBar, onFolds, type Lie } from './plateFolds';
import type { PlayerCarView } from './playerCarView';
import { playerCar, type Level } from './playerModels';
import { moving, sendFirst, showInstances } from './uploads';
import { patchSurface } from './worldShading';

/**
 * Where a plate sits: the height of its middle above the road; how far it leans back, rad (its face turned up); its width, metres
 * (the height goes with it); and how far from the car's middle its face is, at each level of detail: right before the bodywork
 * there, which is not the same at all of them.
 */
export interface PlatePlace { y: number; lean: number; wide: number; z: readonly [number, number, number, number] }
const same = (z: number): readonly [number, number, number, number] => [z, z, z, z];
/** `police`: the one in front of a police car, on the bar before its nose (policeKit.ts). */
export const PLACES: Readonly<Record<CarId, { front: PlatePlace; rear: PlatePlace; police: PlatePlace }>> = {
  swift: {
    front: { y: 0.478, lean: 0, wide: 0.5, z: [1.93, 1.93, 1.929, 1.93] }, rear: { y: 0.438, lean: 0.135, wide: 0.52, z: [1.873, 1.874, 1.876, 1.932] }, police: { y: 0.47, lean: 0, wide: 0.42, z: same(1.997) },
  },
  fortuner: {
    front: { y: 0.505, lean: -0.2, wide: 0.52, z: [2.359, 2.355, 2.355, 2.348] }, rear: { y: 1.055, lean: 0.06, wide: 0.52, z: [2.278, 2.277, 2.283, 2.274] }, police: { y: 0.47, lean: 0, wide: 0.42, z: same(2.43) },
  },
  brz: {
    front: { y: 0.425, lean: 0, wide: 0.5, z: [2.136, 2.132, 2.128, 2.12] }, rear: { y: 0.495, lean: 0.245, wide: 0.52, z: [2.109, 2.108, 2.112, 2.108] }, police: { y: 0.42, lean: 0, wide: 0.42, z: same(2.192) },
  },
  porsche: {
    front: { y: 0.367, lean: 0, wide: 0.5, z: [2.337, 2.335, 2.335, 2.328] }, rear: { y: 0.545, lean: 0.05, wide: 0.5, z: [2.289, 2.287, 2.281, 2.262] }, police: { y: 0.42, lean: 0, wide: 0.42, z: same(2.402) },
  },
  m8: {
    front: { y: 0.44, lean: 0, wide: 0.52, z: [2.435, 2.432, 2.432, 2.422] }, rear: { y: 0.652, lean: 0.245, wide: 0.52, z: [2.308, 2.307, 2.307, 2.31] }, police: { y: 0.42, lean: 0, wide: 0.42, z: same(2.495) },
  },
  scorpio: {
    front: { y: 0.532, lean: -0.12, wide: 0.5, z: [2.321, 2.309, 2.267, 2.267] }, rear: { y: 0.906, lean: 0.09, wide: 0.52, z: [2.221, 2.224, 2.23, 2.25] }, police: { y: 0.47, lean: 0, wide: 0.42, z: same(2.391) },
  },
  alto: {
    front: { y: 0.573, lean: 0, wide: 0.46, z: [1.718, 1.718, 1.718, 1.708] }, rear: { y: 0.413, lean: 0.28, wide: 0.46, z: [1.688, 1.689, 1.688, 1.689] }, police: { y: 0.45, lean: 0, wide: 0.42, z: same(1.783) },
  },
  // (The rear one sits on the cover of the spare wheel: under it nobody would see it.)
  wrangler: {
    front: { y: 0.462, lean: 0, wide: 0.42, z: same(1.989) }, rear: { y: 1.015, lean: 0, wide: 0.46, z: same(2.113) }, police: { y: 0.462, lean: 0, wide: 0.42, z: same(2.143) },
  },
  nano: {
    front: { y: 0.487, lean: 0, wide: 0.46, z: [1.541, 1.541, 1.541, 1.54] }, rear: { y: 0.5, lean: 0, wide: 0.46, z: [1.535, 1.535, 1.535, 1.529] }, police: { y: 0.45, lean: 0, wide: 0.42, z: same(1.608) },
  },
  // (In front low down, before the edge of the lip, as the model has none and its grille is to be seen; the rear one on the black holder it has.)
  m4: {
    front: { y: 0.245, lean: -0.12, wide: 0.42, z: [2.363, 2.362, 2.362, 2.359] }, rear: { y: 0.748, lean: 0.19, wide: 0.42, z: [2.22, 2.219, 2.218, 2.213] }, police: { y: 0.42, lean: 0, wide: 0.42, z: same(2.461) },
  },
  // (In front under the star. Behind on the edge of the diffuser, on a board of its own: every place higher up has lettering on it.)
  amg: {
    front: { y: 0.22, lean: 0, wide: 0.42, z: [2.2087, 2.2088, 2.2085, 2.175] }, rear: { y: 0.362, lean: 0, wide: 0.42, z: [2.2927, 2.2925, 2.2875, 2.2875] }, police: { y: 0.42, lean: 0, wide: 0.42, z: same(2.33) },
  },
  ferrari: {
    front: { y: 0.285, lean: 0, wide: 0.46, z: same(2.239) }, rear: { y: 0.4, lean: 0.13, wide: 0.46, z: [2.277, 2.275, 2.27, 2.258] }, police: { y: 0.42, lean: 0, wide: 0.42, z: same(2.356) },
  },
};

/** The holder round a plate, metres: how much wider it is on every side, how far it stands out before the face, and how far it goes back into the bodywork. */
export const FRAME = { wide: 0.009, out: 0.0035, deep: 0.06 } as const;
/** The two small lamps over the rear plate: how far from its middle, and size. */
const LAMP = { x: 0.128, wide: 0.046, high: 0.011, out: 0.03 } as const;
/** What a point belongs to, in `uv.x` where it is not on the face itself: the holder, the lamps' housing, their glass. */
const HOLDER = -2, HOUSING = -4, LENS = -6;

/** A plate at (0, 0, 0) looking along +Z, up is +Y, in its real size (PLATE). Its face in columns, so that it can bend. */
export function plateGeometry(): THREE.BufferGeometry {
  const p: number[] = [], n: number[] = [], uv: number[] = [], c: number[] = [], t: number[] = [], w = PLATE.wide / 2, h = PLATE.high / 2, r = 0.008;
  const point = (at: readonly number[], normal: readonly number[], u: number, v: number, shade: number): number => { const l = Math.hypot(normal[0], normal[1], normal[2]); p.push(...at); n.push(...normal.map((x) => x / l)); uv.push(u, v); c.push(shade, shade, shade * 1.06); return p.length / 3 - 1; };
  const quad = (a: number, b: number, d: number, e: number): void => { t.push(a, b, d, a, d, e); };
  // The outline, from the lower left round against the clock: each corner in three steps, each long side in eight.
  const line: { x: number; y: number; nx: number; ny: number }[] = [], corner = (cx: number, cy: number, from: number): void => { for (let i = 0; i <= 3; i++) { const a = from + (i / 3) * (Math.PI / 2); line.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, nx: Math.cos(a), ny: Math.sin(a) }); } };
  const side = (y: number, dir: 1 | -1): void => { for (let i = 1; i < 8; i++) line.push({ x: dir * (i / 4 - 1) * (w - r), y, nx: 0, ny: -dir }); };
  corner(-w + r, -h + r, Math.PI); side(-h, 1); corner(w - r, -h + r, 1.5 * Math.PI); corner(w - r, h - r, 0); side(h, -1); corner(-w + r, h - r, Math.PI / 2);
  // The face: strips between the lower and the upper half of the outline.
  const half = line.length / 2, face = line.map(({ x, y }) => point([x, y, 0], [0, 0, 1], 0.5 + x / PLATE.wide, 0.5 + y / PLATE.high, 1));
  for (let i = 0; i + 1 < half; i++) quad(face[i], face[i + 1], face[line.length - 2 - i], face[line.length - 1 - i]);
  // The holder: up from the plate, across, round its outer edge, and back into the car.
  const { wide, out, deep } = FRAME, steps = [[0, 0, -1, 0.4], [0.0015, out, -0.6, 1], [wide - 0.003, out, 0.35, 1], [wide, out - 0.003, 1, 0.35], [wide, -deep, 1, 0]] as const;
  const rings = steps.map(([o, z, outward, ahead]) => line.map((q) => point([q.x + q.nx * o, q.y + q.ny * o, z], [q.nx * outward, q.ny * outward, ahead], HOLDER, 0, 0.012)));
  for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < line.length; i++) { const j = (i + 1) % line.length; quad(rings[k][i], rings[k + 1][i], rings[k + 1][j], rings[k][j]); }
  // The lamps, on the upper edge of the holder: a housing that is open below, where the glass is.
  for (const s of [1, -1]) {
    const x0 = s * LAMP.x - LAMP.wide / 2, x1 = x0 + LAMP.wide, y0 = h + wide - 0.002, y1 = y0 + LAMP.high, z0 = -0.01, z1 = LAMP.out;
    const flat = (a: readonly number[], b: readonly number[], d: readonly number[], e: readonly number[], normal: readonly number[], part: number, shade: number): void => { quad(point(a, normal, part, 0, shade), point(b, normal, part, 0, shade), point(d, normal, part, 0, shade), point(e, normal, part, 0, shade)); };
    flat([x0, y0, z1], [x1, y0, z1], [x1, y1, z1 - 0.006], [x0, y1, z1 - 0.006], [0, 0.4, 1], HOUSING, 0.015); flat([x0, y1, z1 - 0.006], [x1, y1, z1 - 0.006], [x1, y1, z0], [x0, y1, z0], [0, 1, 0.1], HOUSING, 0.015);
    flat([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1 - 0.006], [1, 0, 0], HOUSING, 0.015); flat([x0, y0, z0], [x0, y0, z1], [x0, y1, z1 - 0.006], [x0, y1, z0], [-1, 0, 0], HOUSING, 0.015);
    flat([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], LENS, 0.7);
  }
  const g = new THREE.BufferGeometry(), points = p.length / 3, surface = new Float32Array(points * 4), finish = new Float32Array(points * 4);
  for (let i = 0; i < points; i++) { const onFace = uv[i * 2] > -1; surface[i * 4] = onFace ? 0.55 : 0.35; finish[i * 4 + 1] = onFace ? 0.25 : 0.6; }
  for (const [name, v, size] of [['position', p, 3], ['normal', n, 3], ['uv', uv, 2], ['color', c, 3]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(v, size));
  g.setAttribute('surface', new THREE.BufferAttribute(surface, 4)); g.setAttribute('finish', new THREE.BufferAttribute(finish, 4)); // (as heroCars.ts has them: lacquer, no lamp, not in the car's colour)
  g.setIndex(t);
  return g;
}

// ------------------------------------------------------------------ the shader: what is added to the paint of the cars

const f = (x: number): string => x.toFixed(5);
const VERTEX_PARS = /* glsl */`
attribute vec4 plateState; // row in the picture, share of its pixels, how much it is bent, brake lights (-1: it is the one in front)
attribute vec4 plateView; // which part of its row is shown: middle, size
varying vec4 vKdPlate; // where on the plate (metres; as one reads it), share of its pixels, brake lights
varying float vKdPart; // 1: the plate itself, 0: what holds it, -1: the glass of its lamps
varying vec3 vKdAcross;
`;
const VERTEX_NORMAL = /* glsl */`
	objectNormal.x -= plateState.z * ( 0.13 * cos( position.x * 13.0 + 2.0 ) + 0.12 * cos( position.x * 29.0 ) ) * objectNormal.z;
	vKdAcross = normalMatrix * mat3( instanceMatrix ) * vec3( 1.0, 0.0, 0.0 );
`;
const VERTEX_PLACE = /* glsl */`
	vKdPart = uv.x > -1.0 ? 1.0 : uv.x < -5.0 ? -1.0 : 0.0;
	vKdPlate = vec4( position.xy, plateState.yw );
	vMapUv = plateView.xy + ( uv - 0.5 ) * plateView.zw;
	vMapUv.y = 1.0 - ( plateState.x + 1.0 - vMapUv.y ) / ${ROWS.toFixed(1)};
	if ( uv.x < -3.0 && plateState.w < 0.0 ) transformed = vec3( 0.0, 0.0, -0.01 ); // (no lamps in front)
	transformed.z += plateState.z * ( 0.0142 + 0.01 * sin( position.x * 13.0 + 2.0 ) + 0.0042 * sin( position.x * 29.0 ) );
`;
const FRAGMENT_PARS = /* glsl */`
varying vec4 vKdPlate;
varying float vKdPart;
varying vec3 vKdAcross;
`;
const FRAGMENT_PICTURE = /* glsl */`
	// (Out here, and before any pixel is left out: elsewhere the steps from pixel to pixel would not hold in every browser.)
	vec2 kdDx = dFdx( vMapUv ), kdDy = dFdy( vMapUv ), kdSlope = vec2( 0.0 );
	if ( vKdPlate.z < 1.0 ) { // the same pixels are left out as of the car it is on (worldShading.ts, KD_FADE)
		ivec2 kdAt = ivec2( gl_FragCoord.xy ) & 3; int kdX = kdAt.x ^ kdAt.y, kdStep = ( ( kdX & 1 ) << 3 ) | ( ( kdAt.y & 1 ) << 2 ) | ( kdX & 2 ) | ( ( kdAt.y & 2 ) >> 1 );
		if ( float( kdStep ) + 0.5 > vKdPlate.z * 16.0 ) discard;
	}
	if ( vKdPart > 0.5 ) {
		// Four places in every pixel, each in a picture twice as fine as usual: sharp, and still when it moves. (Where a letter is a pixel or two: as usual, or it would flicker.)
		vec2 kdSize = vec2( ${PLATE.pixels[0].toFixed(1)}, ${(PLATE.pixels[1] * ROWS).toFixed(1)} );
		float kdSmall = max( length( kdDx * kdSize ), length( kdDy * kdSize ) );
		vec2 kdFineX = kdDx * mix( 0.5, 1.0, smoothstep( 4.0, 11.0, kdSmall ) ), kdFineY = kdDy * mix( 0.5, 1.0, smoothstep( 4.0, 11.0, kdSmall ) );
		vec3 kdRead = 0.25 * ( textureGrad( map, vMapUv + 0.125 * kdDx + 0.375 * kdDy, kdFineX, kdFineY ).rgb + textureGrad( map, vMapUv - 0.125 * kdDx - 0.375 * kdDy, kdFineX, kdFineY ).rgb
			+ textureGrad( map, vMapUv + 0.375 * kdDx - 0.125 * kdDy, kdFineX, kdFineY ).rgb + textureGrad( map, vMapUv - 0.375 * kdDx + 0.125 * kdDy, kdFineX, kdFineY ).rgb );
		// Far off a thin stroke is a pale grey: there the ink counts for more, and a name can be read from further away.
		float kdInk = 1.0 - dot( kdRead, vec3( 0.3, 0.6, 0.1 ) ), kdMost = max( kdRead.r, max( kdRead.g, kdRead.b ) );
		// (Ink, not dirt; and what has a colour, the sign or a picture in the name, keeps it.)
		float kdMore = 0.65 * smoothstep( 1.5, 9.0, kdSmall ) * smoothstep( 0.12, 0.45, kdInk ) * smoothstep( 0.55, 0.2, ( kdMost - min( kdRead.r, min( kdRead.g, kdRead.b ) ) ) / max( kdMost, 0.01 ) );
		kdRead *= max( 1.0 - kdInk * ( 1.0 + kdMore ), 0.0 ) / max( 1.0 - kdInk, 0.001 );
		if ( kdSmall < 3.5 ) {
			// What is dark stands out from the plate: how steep it is there, and the light from above that its edges catch.
			vec2 kdOne = 1.3 / kdSize;
			kdSlope = vec2( textureGrad( map, vMapUv + vec2( kdOne.x, 0.0 ), kdDx, kdDy ).g - textureGrad( map, vMapUv - vec2( kdOne.x, 0.0 ), kdDx, kdDy ).g, textureGrad( map, vMapUv + vec2( 0.0, kdOne.y ), kdDx, kdDy ).g - textureGrad( map, vMapUv - vec2( 0.0, kdOne.y ), kdDx, kdDy ).g ) * smoothstep( 3.5, 1.2, kdSmall );
			float kdRim = kdSlope.y - 0.35 * kdSlope.x;
			kdRead = kdRead * ( 1.0 + 0.55 * min( kdRim, 0.0 ) ) + 0.24 * max( kdRim, 0.0 );
		}
		diffuseColor.rgb *= kdRead * 0.78;
	}
`;
const FRAGMENT_RELIEF = /* glsl */`
	if ( vKdPart > 0.5 ) { vec3 kdSide = normalize( vKdAcross ); normal = normalize( normal + kdSide * kdSlope.x + cross( normal, kdSide ) * kdSlope.y ); }
`;
const FRAGMENT_GLOW = /* glsl */`
	if ( vKdPart > 0.5 ) {
		// Foil: it throws the headlights straight back. Most of that comes with little light already, so a name is bright in a weak beam and does not drown in a strong one.
		vec3 kdFrom = vKdWorld - kdHeadPos;
		float kdFar = length( kdFrom );
		kdFrom /= max( kdFar, 0.01 );
		float kdBeam = kdHead * smoothstep( 0.86, 0.99, dot( kdFrom, kdHeadDir ) ) * sqrt( max( - dot( inverseTransformDirection( normal, viewMatrix ), kdFrom ), 0.0 ) ) * smoothstep( 0.3, 3.0, kdFar ) / ( 1.0 + 0.0015 * kdFar * kdFar );
		outgoingLight += diffuseColor.rgb * ( 1.5 * kdBeam / ( kdBeam + 0.7 ) );
		if ( vKdPlate.w >= 0.0 && kdCarLights + vKdPlate.w > 0.0 ) {
			// Behind: its own two lamps, close above it; and the red of the tail lamps, which stand further out on both sides.
			vec3 kdLit = normalize( vec3( kdSlope, 1.0 ) ), kdA = vec3( vec2( ${f(LAMP.x)}, ${f(PLATE.high / 2 + 0.01)} ) - vKdPlate.xy, 0.045 ), kdB = vec3( vec2( ${f(-LAMP.x)}, ${f(PLATE.high / 2 + 0.01)} ) - vKdPlate.xy, 0.045 );
			float kdNearA = dot( kdA, kdA ) + 0.0045, kdNearB = dot( kdB, kdB ) + 0.0045;
			float kdOwn = max( dot( kdLit, kdA ), 0.0 ) * inversesqrt( kdNearA ) / kdNearA + max( dot( kdLit, kdB ), 0.0 ) * inversesqrt( kdNearB ) / kdNearB;
			outgoingLight += diffuseColor.rgb * ( vec3( 1.0, 0.95, 0.85 ) * ( 0.012 * kdCarLights * kdOwn ) + vec3( 1.0, 0.05, 0.025 ) * ( ( 0.1 * kdCarLights + 0.32 * vKdPlate.w ) * ( 0.35 + 0.65 * smoothstep( 0.05, 0.27, abs( vKdPlate.x ) ) ) ) );
		}
		// However much light there is on it, white paper is never more than white: a glaring plate swallows its letters. (kdPaper: how bright the paper is here, whatever is written on it.)
		float kdPaper = 0.78 * max( outgoingLight.r, max( outgoingLight.g, outgoingLight.b ) ) / max( max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ), 0.02 );
		if ( kdPaper > 0.6 ) outgoingLight *= ( 1.05 - 0.45 * exp( ( 0.6 - kdPaper ) / 0.45 ) ) / kdPaper;
	} else if ( vKdPart < -0.5 ) outgoingLight += vec3( 1.8, 1.64, 1.35 ) * kdCarLights;
`;

/** The paint of the cars, with all that above put into it at places that three.js itself names. */
export function plateMaterial(map: THREE.Texture | null): THREE.MeshLambertMaterial {
  const material = patchSurface(new THREE.MeshLambertMaterial({ map, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), 'paint');
  delete material.defines!.KD_STILL; // (no wheel, and nothing of a police car's paint)
  material.defines!.KD_PLATE = '';
  const paint = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    paint.call(material, shader, renderer);
    const after = (text: string, name: string, more: string): string => text.replace(`#include <${name}>`, `#include <${name}>\n${more}`), before = (text: string, name: string, more: string): string => text.replace(`#include <${name}>`, `${more}\n#include <${name}>`);
    shader.vertexShader = after(after(after(shader.vertexShader, 'common', VERTEX_PARS), 'beginnormal_vertex', VERTEX_NORMAL), 'begin_vertex', VERTEX_PLACE);
    shader.fragmentShader = before(after(after(shader.fragmentShader.replace('#include <map_fragment>', FRAGMENT_PICTURE), 'common', FRAGMENT_PARS), 'normal_fragment_begin', FRAGMENT_RELIEF), 'opaque_fragment', FRAGMENT_GLOW);
  };
  material.customProgramCacheKey = () => `${key.call(material)}-plate`;
  return material;
}

// ------------------------------------------------------------------ the plates of a picture

/** From this dent on the one in front has lost a screw. */
const HANGS_FROM = 0.8;
/** How far it hangs in the end, by the place in the room: some to the left, some to the right. */
const HANGS = [0.27, -0.33, 0.38, -0.24, -0.4, 0.3, -0.29, 0.35] as const;
/** From here to there, metres, the name grows over the whole plate, and the plate by so much; it no longer fits into its hollow then, so it stands that far off the car. */
export const FAR = { name: [5, 13], plate: [6, 26], bigger: 0.35, off: 0.07 } as const;
const between = (x: number, [from, to]: readonly [number, number]): number => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t); };
/** How many times as big a plate is drawn from `far` metres, and how far it stands off then: all of it early, before its edge meets that of the hollow. */
export const biggerFrom = (far: number): number => 1 + between(far, FAR.plate) * FAR.bigger;
export const offFrom = (far: number): number => Math.min(1, 4 * between(far, FAR.plate)) * FAR.off;

/** How far a plate hangs, rad, `seconds` after it lost a screw: it falls, swings, and comes to rest. */
export function hanging(slot: number, seconds: number): number {
  const t = Math.max(0, seconds);
  return HANGS[slot % HANGS.length] * (1 - Math.exp(-2.6 * t) * Math.cos(10 * t)) || 1e-4;
}

interface Named { readonly players: readonly { readonly id: number; readonly nickname: string }[] }

export class Plates {
  readonly mesh: THREE.InstancedMesh;
  private readonly picture = new PlatePicture();
  private readonly state: THREE.InstancedBufferAttribute;
  private readonly view: THREE.InstancedBufferAttribute;
  /** How the front ones lie on pushed-in fronts, each worked out once. */
  private readonly lies = new Map<number, Lie>();
  /** Whose names we have painted in this room, a bit for each place. */
  private named = 0;
  private n = 0;
  private readonly pose = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly s = new THREE.Vector3(1, 1, 1);

  constructor(scene: THREE.Object3D) {
    const most = MAX_PLAYERS * 2, g = plateGeometry();
    g.setAttribute('plateState', (this.state = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4)));
    g.setAttribute('plateView', (this.view = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4)));
    const im = (this.mesh = moving(new THREE.InstancedMesh(g, plateMaterial(this.picture.texture), most)));
    im.count = 0; im.visible = im.frustumCulled = im.castShadow = false; im.receiveShadow = true;
    im.renderOrder = -2; // with the cars (playerCarView.ts)
    for (const a of [this.state, this.view]) a.setUsage(THREE.DynamicDrawUsage);
    scene.add(im);
  }

  /**
   * Who drives: everyone in the room, or we alone (`own`: our name). A wreck (`wrecked`, by place in the room) keeps the name it
   * had: its driver may have left, and somebody else have come into that place.
   */
  names(room: Named | null, own: string, wrecked: readonly boolean[]): void {
    if (!room) { this.named = 0; this.picture.name(0, own); return; }
    for (const { id, nickname } of room.players) {
      if (wrecked[id] && this.named >> id & 1) continue;
      this.named |= 1 << id;
      this.picture.name(id, nickname);
    }
  }

  begin(): void { this.n = 0; }

  /** Both plates of a car as it is drawn. `brake` 0..1: its brake lights; `since`: seconds since its windscreen broke; `far`: metres to the camera. */
  car(slot: number, v: PlayerCarView, brake: number, since: number, far = v.distance): void {
    this.put(slot, v.carId, v.bodyPos, v.bodyRot, v.level, v.isPolice, v.dentIn, v.isFaded ? GHOST_OPACITY : 1, brake, since, 0, far);
  }

  /** The same for a car of the ghost view: its front is in as far as it goes. An ordinary one is folded as seen from physics' middle (GhostWreckView, lowered), a police car from the road. */
  wreck(slot: number, id: CarId, pos: THREE.Vector3, rot: THREE.Quaternion, level: Level, police: boolean, since: number, far: number): void {
    this.put(slot, id, pos, rot, level, police, 1, GHOST_OPACITY, 0, since, police ? 0 : ORIGIN, far);
  }

  end(): void {
    showInstances(this.mesh, this.n);
    if (this.n > 0) { sendFirst(this.state, this.n * 4); sendFirst(this.view, this.n * 4); }
  }

  private put(slot: number, id: CarId, pos: THREE.Vector3, rot: THREE.Quaternion, level: Level, police: boolean, dent: number, share: number, brake: number, since: number, low: number, far: number): void {
    const at = PLACES[id], im = this.mesh, name = this.picture.nameAt(slot), t = between(far, FAR.name), grown = biggerFrom(far), off = offFrom(far);
    if (this.n + 2 > im.instanceMatrix.count) return;
    this.pose.compose(this.p.set(0, -ORIGIN, 0).applyQuaternion(rot).add(pos), rot, this.s.set(1, 1, 1));
    for (let end = 0; end < 2; end++) {
      const front = end === 0, o = front ? (police ? at.police : at.front) : at.rear, i = this.n++, size = (o.wide / PLATE.wide) * grown;
      const lie = front && dent > 0 ? this.lie(slot, id, o, level, police, dent, low) : null, hang = front && dent >= HANGS_FROM ? hanging(slot, since) : 0;
      this.e.set(-(lie ? lie.lean : o.lean), (lie ? lie.turn : 0) + (front ? 0 : Math.PI), hang);
      if (lie) this.p.set(lie.x, lie.y, lie.z); else this.p.set(0, o.y, front ? o.z[level] : -o.z[level]);
      this.p.z += front ? off : -off;
      this.m.compose(this.p, this.q.setFromEuler(this.e), this.s.set(size, size, size));
      if (hang !== 0) {
        // It turns round its screw, not round its middle: that moves by as much as the screw would have.
        const s = PLATE.screw * Math.sign(hang), c = this.m.elements, x = Math.cos(hang) * s, y = -Math.sin(hang) * s; // (x, y: where the screw was, in the axes of the plate as it hangs)
        for (let k = 0; k < 3; k++) c[12 + k] += c[k] * (x - s) + c[4 + k] * y;
      }
      im.setMatrixAt(i, this.m.premultiply(this.pose));
      this.state.setXYZW(i, slot, share, front ? Math.min(1, dent) : 0, front ? -1 : brake);
      this.view.setXYZW(i, 0.5 + (name[0] - 0.5) * t, 0.5 + (name[1] - 0.5) * t, 1 + (name[2] - 1) * t, 1 + (name[3] - 1) * t);
    }
  }

  /** Where the front plate lies on the folds. */
  private lie(slot: number, id: CarId, o: PlatePlace, level: Level, police: boolean, dent: number, low: number): Lie {
    const loose = dent >= HANGS_FROM, key = (((CAR_IDS.indexOf(id) * 4 + level) * 8 + Math.round(dent * 7)) * 3 + (police ? 2 : low > 0 ? 1 : 0)) * 9 + (loose ? 1 + (slot % HANGS.length) : 0);
    let lie = this.lies.get(key);
    if (!lie) {
      const hang = loose ? HANGS[slot % HANGS.length] : 0, k = o.wide / PLATE.wide, from = { x: 0, y: o.y, z: o.z[level] };
      this.lies.set(key, (lie = police ? onBar(from, dent, hang) : onFolds(playerCar(id, level).body, from, (PLATE.wide / 2 + FRAME.wide) * k, (PLATE.high / 2 + FRAME.wide) * k, dent, low, hang, PLATE.screw * k)));
    }
    return lie;
  }
}
