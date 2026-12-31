// Police cars in the shaders (worldShading.ts): their paint, the lamps on them, and the light those throw on everything around.
// - The paint of a car (two tones, lettering, stripes) is one picture for all cars (policePaint.ts), laid on from the side
//   each place of the body faces. That a car wears it travels with its colour, as its dents do: no other mesh, no other shader,
//   and a runner turns into police between two pictures without anything being made.
// - A picture of distances to the edges, not of the edges: sharp up close, soft and still from far away, on every quality level.
// - The nearest light bars are lights worked out per pixel, like the headlights. With none about it is one question to a number.
import { CAR_IDS } from '../vehicle/cars';

/** Rows of cars in the picture, and how high each is, metres. */
const ROWS = Math.ceil(CAR_IDS.length / 4), ROW = 7.62;
/**
 * The picture, metres: a field `column` wide and `height` high for each car, four in a row (no graphics card has to take a picture
 * wider or higher than 2048 pixels, and three rows of four fit); in it both sides, the top, front and rear. Under all of them one line with the numbers 1 to 8 and a word.
 */
export const LIVERY = { perMetre: 86, column: 5, across: 4, rows: ROWS, height: ROW, /** From here on along the car, and from here across it. */ z0: 2.45, x0: 1.05, long: 4.9, wide: 2.1, tall: 1.78, left: 0, right: 1.8, top: 3.6, ends: 5.76, rear: 2.16, digits: ROWS * ROW + 0.04, digit: 0.52, /** The word for places that need a sheet of their own: middle, height. */ wordAt: [6.2, ROWS * ROW + 0.3], wordHigh: 0.36, /** The picture holds distances up to this far from an edge. */ ramp: 0.02 } as const;
/** Its size, pixels. */
export const LIVERY_WIDE = Math.round(LIVERY.column * LIVERY.across * LIVERY.perMetre), LIVERY_HIGH = Math.round((LIVERY.height * LIVERY.rows + 0.64) * LIVERY.perMetre);
/** Physics has a car's middle this far above the road; wrecks are drawn from there (ghostWreck.ts). */
const LOW = 0.57;
/** Light bars worked out per pixel: the nearest. */
export const BEACONS = 4;
/** Codes in `axle.x` of what is mounted on a police car (policeKit.ts): 1 to 6 a lamp, by its group; then plain in the car's own colour; the number of the car; a word. The last two say in y and z where in the picture. */
export const KIT = { own: 7, number: 8, word: 9 } as const;

const f = (x: number, digits = 4): string => x.toFixed(digits);
const times = (line: (i: number) => string): string => Array.from({ length: BEACONS }, (_, i) => line(i)).join('\n\t');

/**
 * What says that a car is a police car, on top of its red (after dented()): which car's paint (its place in CAR_IDS), whose number,
 * and whether it is drawn from physics' middle instead of from the road. (Room for POLICE_CARS cars; a float still holds the red to 1/500:
 * with 16 it would be half as fine.)
 */
export const policed = (red: number, car: number, slot: number, fromMiddle = false): number => red + 128 * (1 + car + (fromMiddle ? POLICE_CARS : 0) + 2 * POLICE_CARS * slot);
export const POLICE_CARS = 12;
/**
 * The same taken apart again: how many times POLICE_CARS are in it (from the middle or not, then the number); then which car. The half is needed: a
 * graphics card divides by 12 by multiplying with a twelfth, and 24 of those may be a hair less than 2.
 */
export const BADGE_SETS = `floor( ( kdBadge + 0.5 ) / ${POLICE_CARS.toFixed(1)} )`;
/** `vKdPolice.w` of the Ferrari: its nose has shelves one over the other, and its wings stand far over the bonnet. */
const LIPPED = 1 + CAR_IDS.indexOf('ferrari');
/** And of the AMG GT, whose sills and lip lie flat on the ground, too. */
const FLAT = 1 + CAR_IDS.indexOf('amg');
/** `vKdPolice.w` is 1 + the place of the car up to this; one more: a place in the picture itself. */
const LAST = POLICE_CARS + 0.5, IN_PICTURE = POLICE_CARS + 1;
/** Three lamps, 0..1 each, on top of a green or blue. Eight steps of brightness. */
export function lamps(colour: number, a: number, b: number, c: number): number {
  const s = (x: number): number => Math.round(Math.min(1, Math.max(0, x)) * 7);
  return colour + 2 * (s(a) + 8 * s(b) + 64 * s(c));
}

/** Vertex: after the colour is worked out. xyz and w: place on the car and 1 + its field; or in the picture and IN_PICTURE; or light and -1; 0: nothing of it. */
export const POLICE_VERTEX = /* glsl */`
	#ifdef KD_STILL
	vKdPolice = vec4( 0.0 );
	#ifdef USE_INSTANCING_COLOR
	float kdBadge = floor( instanceColor.r / 128.0 ) - 1.0;
	if ( kdBadge > - 0.5 ) {
		float kdSets = ${BADGE_SETS};
		if ( axle.x > 7.5 ) vKdPolice = vec4( axle.y + ( axle.x < 8.5 ? ${f(LIVERY.digit)} * floor( kdSets * 0.5 ) : 0.0 ), axle.z, 0.0, ${f(IN_PICTURE, 1)} );
		else if ( axle.x > 0.5 && axle.x < 6.5 ) {
			float kdBits = floor( ( axle.x < 3.5 ? instanceColor.g : instanceColor.b ) * 0.5 ), kdWhich = mod( axle.x - 1.0, 3.0 );
			vKdPolice = vec4( vColor.rgb * ( 26.0 / 7.0 * mod( floor( kdBits / ( kdWhich < 0.5 ? 1.0 : kdWhich < 1.5 ? 8.0 : 64.0 ) ), 8.0 ) ), - 1.0 );
		} else if ( axle.x < 0.5 && surface.w > 0.5 ) {
			vKdPolice = vec4( position.x, position.y + ${f(LOW)} * mod( kdSets, 2.0 ), position.z, 1.0 + kdBadge - ${f(POLICE_CARS, 1)} * kdSets );
			#ifdef KD_SKIN
			vColor.rgb = mod( instanceColor, 2.0 ); // (the band is the driver's colour, not that seen through the paint the car wears otherwise: over the M4's dark red it was black)
			#endif
		}
		if ( vKdPolice.w > 0.5 && vKdPolice.w < ${f(LAST, 1)} && normal.x * position.x < - 0.3 * abs( position.x ) && abs( position.x ) > 0.5 && abs( position.z ) < 1.35 && ( normal.y < 0.2 || abs( vKdPolice.w - ${f(LIPPED, 1)} ) > 0.5 ) ) vKdPolice.xyz = vec3( 0.0, 0.0, 2.3 ); // (the inside of the doors, seen through the glass: dark. Not at the ends: the edge of a bumper would run through the whole picture; nor the wings of the Ferrari, whose inner sides look up and to the middle)
	}
	#endif
	#endif
`;

/** Fragment, before the light: the colour. (The ways the picture runs on are worked out for every pixel: inside the question they would not hold at its edge.) */
export const POLICE_COLOR = /* glsl */`
	#ifdef KD_STILL
	float kdFoil = 0.0;
	vec3 kdPoliceX = dFdx( vKdPolice.xyz ), kdPoliceY = dFdy( vKdPolice.xyz );
	if ( vKdPolice.w > 0.5 ) {
		vec3 kdOn = vKdPolice.xyz, kdFaces = abs( cross( kdPoliceX, kdPoliceY ) );
		vec2 kdSpot = kdOn.xy, kdStepX = kdPoliceX.xy, kdStepY = kdPoliceY.xy;
		if ( vKdPolice.w < ${f(LAST, 1)} ) {
			// (What faces up low under the nose of these two is not seen from above: the lip, the blades beside the mouth and the sills would wear what is over them.)
			if ( ( kdOn.y > 0.52 || min( abs( vKdPolice.w - ${f(LIPPED, 1)} ), abs( vKdPolice.w - ${f(FLAT, 1)} ) ) > 0.5 ) && kdFaces.y > 1.15 * max( kdFaces.x, kdFaces.z ) ) { kdSpot = vec2( kdOn.z + ${f(LIVERY.z0)}, kdOn.x + ${f(LIVERY.x0 + LIVERY.top)} ); kdStepX = kdPoliceX.zx; kdStepY = kdPoliceY.zx; }
			else if ( kdFaces.x > 0.8 * kdFaces.z ) { kdSpot = vec2( kdOn.z + ${f(LIVERY.z0)}, kdOn.y + ( kdOn.x > 0.0 ? ${f(LIVERY.left)} : ${f(LIVERY.right)} ) ); kdStepX = kdPoliceX.zy; kdStepY = kdPoliceY.zy; }
			else kdSpot = vec2( kdOn.x + ( kdOn.z > 0.0 ? ${f(LIVERY.x0)} : ${f(LIVERY.x0 + LIVERY.rear)} ), kdOn.y + ${f(LIVERY.ends)} );
			float kdField = floor( vKdPolice.w - 0.5 ), kdRow = floor( ( kdField + 0.5 ) / ${f(LIVERY.across, 1)} );
			kdSpot += vec2( ${f(LIVERY.column)}, ${f(LIVERY.height)} ) * vec2( kdField - ${f(LIVERY.across, 1)} * kdRow, kdRow );
		}
		const vec2 kdWhole = vec2( ${f(LIVERY.perMetre / LIVERY_WIDE, 7)}, ${f(LIVERY.perMetre / LIVERY_HIGH, 7)} );
		float kdSoft = clamp( ${f(0.35 / LIVERY.ramp, 2)} * ( length( kdStepX ) + length( kdStepY ) ), 0.04, 0.5 );
		vec2 kdInk = smoothstep( 0.5 - kdSoft, 0.5 + kdSoft, textureGrad( kdLivery, kdSpot * kdWhole, kdStepX * kdWhole, kdStepY * kdWhole ).rg );
		#ifdef KD_SKIN
		vec3 kdOwn = vColor.rgb; // (the driver's colour alone, not the picture of the car's own paint)
		#else
		vec3 kdOwn = diffuseColor.rgb;
		#endif
		diffuseColor.rgb = mix( mix( vec3( 0.0075, 0.0095, 0.016 ), vec3( 0.74, 0.76, 0.78 ), kdInk.r ) * ( 1.0 - 0.7 * vKdFinish.z ), kdOwn, kdInk.g );
		kdFoil = max( kdInk.r * 0.6, kdInk.g );
	}
	#endif
`;

/** The light bars near by: kdBeaconLight on a place, kdBeaconAir in rain and fog. */
export const BEACON_LIGHT = /* glsl */`
uniform float kdBeacons;
uniform vec4 kdBeaconAt[ ${BEACONS} ];
uniform vec3 kdBeaconLit[ ${BEACONS} ];
vec3 kdBeaconPart( vec4 at, vec3 lit, vec3 p, vec3 n ) {
	vec3 v = at.xyz - p;
	float d = dot( v, v ), out_ = max( 1.0 - d * at.w, 0.0 );
	return lit * ( ( 0.2 + 0.8 * max( dot( n, v ) * inversesqrt( d + 0.01 ), 0.0 ) ) * out_ * out_ / ( 1.0 + 0.035 * d ) );
}
vec3 kdBeaconLight( vec3 p, vec3 n ) {
	vec3 sum = vec3( 0.0 );
	${times((i) => `if ( kdBeacons > ${f(i + 0.5, 1)} ) sum += kdBeaconPart( kdBeaconAt[ ${i} ], kdBeaconLit[ ${i} ], p, n );`)}
	return sum;
}
/** Seen in something smooth: from p along r, drawn out up and down by \`tall\` (a small number: long). */
vec3 kdBeaconMirror( vec3 p, vec3 r, float narrow, float tall ) {
	vec3 sum = vec3( 0.0 ), v;
	vec2 way = normalize( r.xz + vec2( 1e-5 ) );
	float far, side, up;
	${times((i) => `if ( kdBeacons > ${f(i + 0.5, 1)} ) {
		v = kdBeaconAt[ ${i} ].xyz - p; far = max( length( v ), 0.01 ); v /= far; side = way.x * v.z - way.y * v.x; up = r.y - v.y;
		if ( dot( way, v.xz ) > 0.0 ) sum += kdBeaconLit[ ${i} ] * ( exp( - side * side * narrow * min( far, 40.0 ) - up * up * tall ) * max( 1.0 - far * far * kdBeaconAt[ ${i} ].w, 0.0 ) );
	}`)}
	return sum;
}
vec3 kdBeaconAir( vec3 r, float t ) {
	vec3 sum = vec3( 0.0 ), q;
	float m, h;
	${times((i) => `if ( kdBeacons > ${f(i + 0.5, 1)} ) { q = kdBeaconAt[ ${i} ].xyz - cameraPosition; m = dot( q, r ); h = sqrt( max( dot( q, q ) - m * m, 0.0 ) + 0.5 ); sum += kdBeaconLit[ ${i} ] * ( ( atan( ( t - m ) / h ) + atan( m / h ) ) / h ); }`)}
	return sum;
}
`;
