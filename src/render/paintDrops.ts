// Rain on the cars themselves: beads that sit on paint and windows, runs that find their way down doors and boot and leave
// a trail, and water that is blown back over bonnet and roof at speed and gathers at the rear edges. Part of the paint
// shader (worldShading.ts); all of it lies behind one question to a number, so dry weather and Low pay nothing.
//
// - The beads are one small tiling picture, made once: how the water leans at each place, how high it stands, and a number
//   for each bead. A bead is there while more water has come than its number says, so it grows and dries where it sits.
// - The place on the car is that of the mesh as it was made: dents and wrecks take their beads along, wheels carry none.
//   Which way the picture lies follows from where the sheet metal faces: from above, from the side, or from the ends.
// - Runs go by the clock while the car stands, and by the way the car itself has come when it drives: no car's water
//   depends on another one's speed, and nothing jumps when a speed changes.
// - Everything fades out by the size it has in the picture: what is smaller than a pixel would only shimmer.
import * as THREE from 'three';
import { Rng } from '../core/prng';

/** Seconds until the water has gathered in rain, and until the last of it has dried off. */
const GATHER = 1.6, DRY = 10;
/** Speeds of the car, m/s, from which the wind begins to push the water back, and where it has it all. */
const WIND = [5, 24] as const;
/** The picture of the beads: pixels, and metres it covers; High lays it on a second time for the big ones, which are still there to see from behind the car; Medium once, in a size between them. */
export const BEADS = { size: 512, tile: 0.52, wide: 1.13, one: 0.86 } as const;

/** kdBeads: water on the cars 0..1, how much of it runs, how far the wind blows it back, and how fine it is drawn (1: High). kdDrops: the picture. kdDay: where most of the daylight comes from, for a drop. */
export const DROPS = { kdBeads: { value: new THREE.Vector4() }, kdDrops: { value: null as THREE.Texture | null }, kdDay: { value: new THREE.Vector3(0, 1, 0) } };

/** How much water is on the cars; one for all of them, as the rain is. */
export class PaintWater {
  /** 0..1: beads; and runs, which begin and end sooner. */
  water = 0;
  runs = 0;
  wind = 0;
  private known = false;

  /** `rain` where the car is (none in a tunnel), its speed in m/s. The first call after a reset finds the cars as wet as the weather has them. */
  update(dt: number, rain: number, speed: number): void {
    const want = Math.min(1, rain * 1.7), run = Math.min(1, rain * 1.5), wind = Math.min(1, Math.max(0, (Math.abs(speed) - WIND[0]) / (WIND[1] - WIND[0])));
    if (!this.known) { this.known = true; this.water = want; this.runs = run; this.wind = wind; return; }
    this.water = want > this.water ? Math.min(want, this.water + dt / GATHER) : Math.max(want, this.water - (dt / DRY) * (1 + this.wind)); // (at speed it is blown off, too)
    this.runs += (run - this.runs) * Math.min(1, dt / 1.2);
    if (run === 0 && this.runs < 0.01) this.runs = 0;
    this.wind += (wind - this.wind) * Math.min(1, dt / 0.7);
  }

  reset(): void { this.known = false; }

  /** Tell the shaders. `fine`: 0 none is drawn (Low), 1 a simpler one (Medium), 2 all of it. `sun`: the way to it, and how much of its disc is seen: behind clouds more of the light comes from above. */
  show(fine: number, sun: { dirX: number; dirY: number; dirZ: number; disc: number }): void {
    const k = 0.35 + 0.65 * sun.disc;
    DROPS.kdDay.value.set(sun.dirX * k, sun.dirY * k + 0.55, sun.dirZ * k).normalize();
    DROPS.kdBeads.value.set(fine > 0 ? this.water : 0, this.runs, this.wind, fine > 1 ? 1 : 0);
    if (fine > 0) DROPS.kdDrops.value ??= dropTexture();
  }
}

/** The beads: R and G how the water leans (0.5: not), B how high it stands (0: none), A the number of the bead, a little beyond its edge too. */
export function dropPixels(seed: number): Uint8Array {
  const n = BEADS.size, px = new Uint8Array(n * n * 4).fill(128), rng = new Rng(seed);
  for (let i = 0; i < n * n; i++) px[i * 4 + 2] = px[i * 4 + 3] = 0;
  // Big ones first, then smaller ones into the room between them. The big ones come last and dry last.
  for (const [count, r0, r1, first, last] of [[60, 6.5, 10, 0.4, 0.95], [650, 3.4, 6, 0.15, 0.9], [4200, 1.7, 3, 0.02, 0.75]] as const) {
    for (let k = 0; k < count; k++) {
      const u = rng.next(), r = r0 + (r1 - r0) * u * u, cx = rng.next() * n, cy = rng.next() * n, bend = rng.next() * 6.283, c2 = 0.13 * Math.cos(bend), s2 = 0.13 * Math.sin(bend), id = Math.max(1, Math.round(255 * (first + (last - first) * rng.next())));
      const x0 = Math.floor(cx), y0 = Math.floor(cy), reach = Math.ceil(r * 1.13 + 2), wide = r * 1.13 + 1.6;
      if (px[(y0 * n + x0) * 4 + 3] > 0) continue;
      // First: is there room? Then it is drawn: a round one, a little longer one way than the other.
      for (let pass = 0; pass < 2; pass++) for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
        const dx = x0 + x + 0.5 - cx, dy = y0 + y + 0.5 - cy, d2 = dx * dx + dy * dy;
        if (d2 > wide * wide) continue;
        const at = (((y0 + y + n) % n) * n + ((x0 + x + n) % n)) * 4;
        if (pass === 0) { if (px[at + 3] === 0) continue; pass = 2; y = x = reach; continue; }
        const edge = r * (1 + (c2 * (dx * dx - dy * dy) + s2 * 2 * dx * dy) / (d2 + 1e-6)), far = Math.sqrt(d2);
        if (far > edge + 1.6) continue;
        px[at + 3] = id;
        const s = far / edge;
        if (s >= 1) continue;
        px[at] = Math.round(127.5 + 112.2 * (dx / edge)); px[at + 1] = Math.round(127.5 + 112.2 * (dy / edge)); px[at + 2] = Math.round(255 * (1 - s * s));
      }
    }
  }
  return px;
}
function dropTexture(): THREE.DataTexture {
  const t = new THREE.DataTexture(dropPixels(20261224), BEADS.size, BEADS.size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const f = (x: number): string => x.toFixed(4), SMALL = f(1 / BEADS.tile), WIDE = f(1 / BEADS.wide), ONE = f(1 / BEADS.one);
/** Level of the picture for a pixel of 2^kdFar metres: a little sharper than it should be. */
const level = (tile: number): string => (Math.log2(BEADS.size / tile) - 0.6).toFixed(3);

/**
 * Fragment: the numbers and the runs. vKdGone: how far the car has come, in turns of 1000 m; how near a lamp of its own is; which
 * way the car points (x and z). vKdSoak: how much water this place takes (DROPS_VERTEX).
 * kdRunning: water on its way over the sheet metal. q: across its way and along it, metres; way: turns of the clock or of the
 * road, and how many lengths of a lane it goes in one. xy: how the water leans, z: how much of it is here, w: how much it has
 * wiped off. A lane winds the same for every drop that takes it; the drop is ahead, its trail thins out behind it.
 */
export const DROPS_PARS = /* glsl */`
uniform vec4 kdBeads;
uniform vec3 kdDay;
uniform sampler2D kdDrops;
varying vec4 vKdGone;
varying float vKdSoak;
#ifdef KD_STILL
#define KD_ON_CAR vKdPolice.xyz
#else
varying vec3 vKdOnCar;
#define KD_ON_CAR vKdOnCar
#endif
vec4 kdRunning( vec2 q, float way, float lengths, float share ) {
	float lane = floor( q.x * 21.7 );
	vec3 h = fract( lane * vec3( 0.618, 0.7549, 0.5698 ) + 0.5 );
	float y = q.y * 1.92 - way * lengths * ( 2.0 + floor( 4.0 * h.x ) ) + h.y * 9.0, row = floor( y );
	if ( fract( lane * 0.7245 + row * 0.5497 ) > share ) return vec4( 0.0 );
	float bend = abs( fract( q.y * 3.1 + h.z ) * 2.0 - 1.0 ), x = q.x - ( lane + 0.5 ) * 0.04608 - 0.017 * ( bend * bend * ( 3.0 - 2.0 * bend ) - 0.5 );
	float r = 0.0052 + 0.0034 * h.z, back = ( 0.86 - y + row ) * 0.52, old = clamp( back * 3.1, 0.0, 1.0 ), behind = back > 0.0 ? 1.0 - old : 0.0;
	vec2 d = vec2( x, back * ( back > 0.0 ? 0.62 : 1.0 ) ) / r;
	float head = clamp( ( 1.0 - length( d ) ) * 3.3, 0.0, 1.0 ), over = d.x / ( 0.72 - 0.36 * old );
	return vec4( mix( vec2( over, 0.0 ), vec2( d.x, - d.y ), head ) * 0.88, max( head, behind * clamp( 2.0 - 2.0 * abs( over ), 0.0, 1.0 ) ), behind * clamp( 2.5 - 1.7 * abs( d.x ), 0.0, 1.0 ) );
}
`;

/**
 * Vertex: where on the car this is, how far it has come, and how much water stays here. What holds water is smooth and open to the
 * sky: paint, glass, glossy trim. No tyres, no rims, no lamp that is lit, no lettering of the police. Most of it lies on what faces up,
 * less on the sides, none underneath; in the wind it gathers where a surface bends down to the rear (kdRearward).
 */
export const DROPS_VERTEX = /* glsl */`
	#ifdef USE_INSTANCING
	vec4 kdCarAt = modelMatrix * instanceMatrix[ 3 ], kdCarTo = modelMatrix * instanceMatrix[ 2 ];
	#else
	vec4 kdCarAt = modelMatrix[ 3 ], kdCarTo = modelMatrix[ 2 ];
	#endif
	vKdGone = vec4( fract( kdCarAt.z * ( kdCarTo.z < 0.0 ? - 0.001 : 0.001 ) ), finish.w, kdCarTo.xz );
	vKdSoak = 0.0;
	if ( kdBeads.x > 0.0 ) {
		float kdOver = clamp( normal.y * 2.0 - 0.4, 0.0, 1.0 ), kdRearward = position.z < 0.0 ? kdBeads.z : 0.0;
		vKdSoak = clamp( normal.y * 1.6 + 0.85, 0.0, 1.0 ) * ( 0.62 + 0.38 * kdOver ) - 0.22 * ( kdBeads.z - kdRearward );
		if ( normal.x * normal.x < 0.36 ) vKdSoak += kdRearward * kdOver * clamp( 7.5 - 7.7 * normal.y, 0.0, 0.4 );
		vKdSoak *= kdBeads.x * clamp( surface.x * 7.0 - 5.0, 0.0, 1.0 ) * clamp( 2.7 - 2.85 * finish.z, 0.0, 1.0 ) * clamp( 1.7 - 3.4 * max( surface.y, surface.z ), 0.0, 1.0 );
	}
	#ifdef KD_STILL
	if ( vKdPolice.w < - 0.5 || vKdPolice.w > 8.5 ) vKdSoak = 0.0;
	if ( vKdPolice.w == 0.0 ) vKdPolice.xyz = position;
	#else
	vKdOnCar = position;
	#endif
`;

/**
 * Fragment, before the paint is lit: kdN bends with the water, and with it kdR, kdFacing and kdSpec: what the paint mirrors is worked
 * out once, for the drop or for the paint. kdFlat: the paint under it; kdBead: how much water is here; kdRim: how near the edge of a drop. In this order (written here, not in the text: that is sent to the players):
 * - kdFar: how many metres a pixel is, as a power of 2: it says what is still to be seen, and which level of the picture to read.
 * - kdQ: the place in the plane this part faces: from above, from the side, from the ends; the second number grows the way water goes.
 *   kdLay: in the wind the beads on top are drawn out to the rear, from the nose on.
 * - High has two sizes of the same picture, turned against each other: small beads between big ones up close; further off only the
 *   big ones, and more of them. Medium has one size between the two.
 * - Runs: down the sides and the ends; in the wind back over the top and along the sides (kdBack: 1 back, -1 down). They wipe off
 *   the beads in their way.
 * - While it rains, High and close by only: where a drop strikes, a ring runs outward for a moment.
 * - kdA and kdB: where the two axes of the plane point in the world, as if the car stood upright. kdLean: how the water leans along
 *   them, and how high it stands.
 * - kdCalm: a glint fills a small part of its drop; where the drop itself is hardly more than a pixel, that pixel has only so much of
 *   it. Without this the car glitters like snow as it moves.
 * - kdOwn: the edge of a drop that is turned to a lamp of the car itself (kdTo: near enough) has its light.
 * (Nothing here may come out as no number: the share of a lamp is held under 1 at the edge of a triangle, and no way has length 0.)
 */
export const DROPS_BEND = /* glsl */`
		vec3 kdFlat = kdN;
		float kdBead = 0.0, kdRim = 0.0, kdOwn = 0.0, kdCalm = 0.0;
		if ( kdBeads.x > 0.0 ) {
			vec3 kdSeeX = dFdx( vViewPosition ), kdSeeY = dFdy( vViewPosition );
			float kdFar = 0.25 * log2( dot( kdSeeX, kdSeeX ) * dot( kdSeeY, kdSeeY ) + 1e-20 ), kdHold = clamp( - 7.7 - 1.19 * kdFar, 0.0, 1.0 );
			if ( vKdSoak * kdHold > 0.004 ) {
				float kdTop = vKdSurface.w * abs( vKdSurface.w ), kdEnd = vKdFinish.w * vKdFinish.w, kdSide = 1.0 - abs( kdTop ) - kdEnd, kdBlown = kdBeads.z;
				bool kdOnTop = kdTop > max( kdSide, kdEnd ), kdBeside = ! kdOnTop && kdSide > kdEnd;
				vec3 kdP = KD_ON_CAR;
				vec2 kdQ = kdOnTop ? vec2( kdP.x, - kdP.z ) : vec2( kdBeside ? kdP.z : kdP.x, - kdP.y ), kdLay = vec2( kdQ.x, kdQ.y + 2.7 );
				if ( kdOnTop ) kdLay.y *= 1.0 - 0.38 * kdBlown;
				float kdSmall = clamp( - 7.77 - 1.11 * kdFar, 0.0, 1.0 ), kdHere;
				vec4 kdDrop;
				if ( kdBeads.w > 0.0 ) {
					kdDrop = textureLod( kdDrops, ( kdLay.yx + 0.31 ) * ${WIDE}, kdFar + ${level(BEADS.wide)} ).yxzw;
					kdHere = clamp( ( kdDrop.z - 1.0 + min( ( vKdSoak * ( 1.18 - 0.42 * kdSmall ) - kdDrop.w ) * 5.0, 1.0 ) ) * 3.6, 0.0, 1.0 );
					if ( kdSmall > 0.0 ) {
						vec4 kdTiny = textureLod( kdDrops, kdLay * ${SMALL}, kdFar + ${level(BEADS.tile)} );
						float kdToo = kdSmall * clamp( ( kdTiny.z - 1.0 + min( ( vKdSoak * 1.12 - kdTiny.w ) * 5.0, 1.0 ) ) * 3.6, 0.0, 1.0 );
						if ( kdToo > kdHere ) { kdHere = kdToo; kdDrop = kdTiny; }
					}
				} else {
					kdDrop = textureLod( kdDrops, kdLay * ${ONE}, kdFar + ${level(BEADS.one)} );
					kdHere = clamp( ( kdDrop.z - 1.0 + min( ( vKdSoak * 1.14 - kdDrop.w ) * 5.0, 1.0 ) ) * 3.6, 0.0, 1.0 );
				}
				vec3 kdLean = vec3( kdDrop.xy * 2.0 - 1.0, kdDrop.z );
				float kdBack = kdOnTop ? kdBlown : kdBeside ? 2.0 * kdBlown - 1.0 : -1.0;
				if ( kdBeads.y * abs( kdBack ) > 0.02 ) {
					bool kdAlong = kdBeside && kdBack > 0.0;
					vec4 kdRun = kdRunning( kdAlong ? vec2( kdQ.y, - kdQ.x ) : kdBeside ? vec2( kdQ.x + 0.7 * kdBlown * kdQ.y, kdQ.y ) : kdQ, kdBack > 0.0 ? vKdGone.x : kdTime * 0.001, kdBack > 0.0 ? 22.0 : 55.0, ( kdBack > 0.0 ? 0.95 : 0.62 ) * kdBeads.y * abs( kdBack ) );
					kdHere *= 1.0 - kdRun.w;
					if ( kdRun.z > kdHere ) { kdHere = kdRun.z; kdLean = vec3( kdAlong ? vec2( - kdRun.y, kdRun.x ) : kdRun.xy, 1.0 - dot( kdRun.xy, kdRun.xy ) ); }
				}
				#ifndef KD_GLASS
				if ( kdOnTop && kdSmall * kdBeads.w * kdBeads.y > 0.55 ) {
					vec2 kdCell = floor( kdQ * 11.0 ); vec3 kdH = fract( dot( kdCell, vec2( 0.7549, 0.5698 ) ) * vec3( 1.0, 7.31, 13.7 ) );
					float kdLife = kdTime * ( 1.0 + floor( 3.0 * kdH.z ) ) + kdH.x * 7.0, kdAge = fract( kdLife ) * 7.0;
					if ( kdAge < 1.0 ) {
						vec2 kdOut = kdQ - ( kdCell + 0.25 + 0.5 * fract( kdH.xy + mod( floor( kdLife ), 97.0 ) * vec2( 0.618, 0.7245 ) ) ) / 11.0;
						float kdWide = length( kdOut ) + 1e-5, kdRing = kdWide - 0.004 - 0.017 * kdAge, kdHit = ( 1.0 - kdAge ) * clamp( 1.7 - 480.0 * abs( kdRing ), 0.0, 1.0 );
						if ( kdHit > kdHere ) { kdHere = kdHit; kdLean = vec3( kdOut * ( ( kdRing > 0.0 ? 0.75 : - 0.75 ) / kdWide ), 0.45 ); }
					}
				}
				#endif
				kdBead = kdHere * kdHold;
				if ( kdBead > 0.004 ) {
					kdRim = 1.0 - kdLean.z;
					kdCalm = clamp( - 2.2 - 0.36 * kdFar, 0.12, 1.0 );
					vec3 kdA = vec3( vKdGone.w, 0.0, - vKdGone.z ), kdB = vec3( 0.0, - 1.0, 0.0 );
					if ( kdOnTop ) kdB = vec3( - vKdGone.z, 0.0, - vKdGone.w ); else if ( kdBeside ) kdA = vec3( vKdGone.z, 0.0, vKdGone.w );
					if ( vKdGone.y > 0.02 ) {
						vec3 kdLamp = vec3( kdP.x > 0.0 ? 0.66 : - 0.66, 0.88, kdP.z > 0.0 ? 2.1 : - 2.1 ) - kdP;
						vec2 kdTo = kdOnTop ? vec2( kdLamp.x, - kdLamp.z ) : vec2( kdBeside ? kdLamp.z : kdLamp.x, - kdLamp.y );
						kdOwn = min( vKdGone.y, 1.0 ) * clamp( 2.0 * dot( kdLean.xy, kdTo ) * inversesqrt( dot( kdTo, kdTo ) + 1e-6 ) - 0.2, 0.0, 1.0 );
					}
					kdN = normalize( kdFlat + ( kdA * kdLean.x + kdB * kdLean.y ) * ( 1.45 * kdBead ) );
					kdR = reflect( - kdV, kdN );
					kdFacing = clamp( dot( kdN, kdV ), 0.0, 1.0 );
					kdSpec = max( dot( kdR, kdSunDir ), 0.0 );
				}
			}
		}
`;

/** Fragment, when the paint under the water has its light: a drop is a lens. Light that comes in on the side toward it gathers on the other. */
export const DROPS_LENS = /* glsl */`
		if ( kdBead > 0.0 ) outgoingLight *= mix( 1.0, clamp( 0.96 - 1.5 * dot( kdN - kdFlat, kdDay ), 0.25, 2.2 ) * ( 1.0 - 0.45 * clamp( kdRim * 2.2 - 1.2, 0.0, 1.0 ) ), kdBead );
`;

/** Fragment, before the lacquer: in one spot of every drop, where it mirrors the light of the day, it mirrors all of it. */
export const DROPS_SHARE = /* glsl */`
		if ( kdBead > 0.0 ) { float kdSpot = max( dot( kdR, kdDay ), 0.0 ); kdSpot *= kdSpot; kdSpot *= kdSpot; kdSpot *= kdSpot; kdShare += kdSpot * kdSpot * kdBead * kdCalm; }
`;

/**
 * Fragment, on top of the paint: what else shines in every drop. The light that is here anyway (kdLocal: street lamps, headlights),
 * in the places where a drop mirrors the nearest street lamp, which runs through it as the car passes, and the lights of whoever
 * looks; police lights; and the car's own lamps beside it.
 */
export const dropsGlint = (lamp: { spacing: number; height: number; arm: number }): string => /* glsl */`
		if ( kdBead > 0.0 ) {
			float kdSpot = kdFacing * kdFacing; kdSpot *= kdSpot; kdSpot *= kdSpot; kdSpot *= kdSpot; kdSpot *= 0.8 * kdSpot * min( kdHead, 1.0 );
			if ( kdLampColor.g > 0.0 && kdCover < 1.0 ) {
				vec3 kdPost = vec3( ( vKdLane.x > 0.0 ? ${lamp.arm.toFixed(1)} : - ${lamp.arm.toFixed(1)} ) - vKdLane.x, ${lamp.height.toFixed(1)} - kdHeight, ${(lamp.spacing / 2).toFixed(1)} - mod( vKdLane.y, ${lamp.spacing.toFixed(1)} ) );
				float kdLit = max( dot( kdR, kdPost ), 0.0 ) * inversesqrt( dot( kdPost, kdPost ) ); kdLit *= kdLit; kdLit *= kdLit; kdLit *= kdLit;
				kdSpot += 1.5 * ( 1.0 - kdCover ) * kdLit * kdLit;
			}
			vec3 kdShine = kdLocal * ( kdSpot * kdCalm );
			if ( kdBeacons > 0.0 ) kdShine += kdBeaconMirror( vKdWorld, kdR, 1.2, 9.0 ) * 1.5;
			if ( kdOwn > 0.0 ) kdShine += ( KD_ON_CAR.z > 0.0 ? vec3( 1.9, 1.8, 1.6 ) : vec3( 2.4, 0.12, 0.06 ) ) * ( kdOwn * kdCalm * max( kdCarLights, 0.2 ) );
			outgoingLight += kdShine * kdBead;
		}
`;
