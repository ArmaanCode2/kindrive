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
/** The picture of the beads: pixels, and metres it covers; the second time it is laid on for the big ones, which are still there to see from behind the car. */
export const BEADS = { size: 512, tile: 0.52, wide: 1.13 } as const;

/** kdBeads: water on the cars 0..1, how much of it runs, how far the wind blows it back, and how fine it is drawn (1: High). kdDrops: the picture. */
export const DROPS = { kdBeads: { value: new THREE.Vector4() }, kdDrops: { value: null as THREE.Texture | null } };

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

  /** Tell the shaders. `fine`: 0 none is drawn (Low), 1 a simpler one (Medium), 2 all of it. */
  show(fine: number): void {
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

const PER_METRE = (1 / BEADS.tile).toFixed(4), WIDE = (1 / BEADS.wide).toFixed(4);

/**
 * Fragment: the numbers and the runs. vKdGone: how far the car has come, in turns of 1000 m, and how near a lamp of its own is.
 * kdRunning: water on its way over the sheet metal. q: across its way and along it, metres; way: turns of the clock or of the
 * road, and how many lengths of a lane it goes in one. xy: how the water leans, z: how much of it is here, w: how much it has
 * wiped off. A lane winds the same for every drop that takes it; the drop is ahead, its trail thins out behind it and breaks up
 * into small beads.
 */
export const DROPS_PARS = /* glsl */`
uniform vec4 kdBeads;
uniform sampler2D kdDrops;
varying vec2 vKdGone;
#ifdef KD_STILL
#define KD_ON_CAR vKdPolice.xyz
#else
varying vec3 vKdOnCar;
#define KD_ON_CAR vKdOnCar
#endif
vec3 kdDie( vec2 p ) {
	vec3 q = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) );
	q += dot( q, q.yxz + 33.33 );
	return fract( ( q.xxy + q.yzz ) * q.zyx );
}
vec4 kdRunning( vec2 q, float way, float lengths, float share ) {
	float lane = floor( q.x / 0.046 );
	vec3 h = kdDie( vec2( lane, 7.0 ) );
	float y = q.y / 0.52 - way * lengths * ( 2.0 + floor( 4.0 * h.x ) ) + h.y * 9.0, row = floor( y ), t = y - row;
	vec3 g = kdDie( vec2( lane + 31.0, row ) );
	if ( g.x > share ) return vec4( 0.0 );
	float x = q.x - ( lane + 0.5 ) * 0.046 - 0.0085 * sin( q.y * 19.0 + h.z * 6.3 ) - 0.0035 * sin( q.y * 53.0 + h.y * 6.3 );
	float r = 0.0052 + 0.0034 * g.y, back = ( 0.86 - t ) * 0.52, old = clamp( back / 0.4, 0.0, 1.0 );
	vec2 d = vec2( x, back * ( back > 0.0 ? 0.62 : 1.0 ) ) / r;
	float head = smoothstep( 1.0, 0.7, length( d ) );
	float w = r * mix( 0.7, 0.36, old ), broken = smoothstep( -0.2, 0.5, sin( q.y * 420.0 + 5.0 * sin( q.y * 91.0 + h.z * 40.0 ) ) + 1.1 - 2.2 * old );
	float trail = back > 0.0 ? smoothstep( 1.0, 0.5, abs( x ) / w ) * broken * smoothstep( 1.0, 0.75, old ) : 0.0;
	float wiped = back > 0.0 ? smoothstep( 1.5 * r, 0.9 * r, abs( x ) ) * smoothstep( 1.0, 0.3, old ) : 0.0;
	return vec4( mix( vec2( x / w, 0.0 ), vec2( d.x, - d.y ), head ) * 0.88, max( head, trail ), wiped );
}
`;

/**
 * Fragment, at the start of the paint: kdN bends with the water. kdFlat: the paint under it; kdBead: how much water is here;
 * kdRim: how near the edge of a drop. In this order (written here, not in the text: that is sent to the players):
 * - kdHold: what holds water is smooth and open to the sky: paint, glass, glossy trim. No tyres, no rims, no lamp that is lit, no lettering of the police.
 * - kdQ: the place in the plane this part faces: from above, from the side, from the ends; the second number grows the way water goes.
 * - kdMuch: most of it lies on what faces up, less on the sides, none underneath. In the wind it gathers where a surface bends down
 *   to the rear, and the beads on top are drawn out (kdLong), from the nose on.
 * - Two sizes of the same picture, turned against each other: small beads between big ones up close; further off only the big ones,
 *   and more of them.
 * - Runs: down the sides and the ends; in the wind back over the top and along the sides (kdBack: 1 back, -1 down). They wipe off
 *   the beads in their way.
 * - While it rains (High): where a drop strikes, a ring runs outward for a moment.
 * - The bend itself, as a bump map does it: from how the place runs on over the picture. kdOwn: the edge of a drop that is turned
 *   to a lamp of the car itself has its light. (Nothing here may come out as no number: a normal of length 0, a share over 1 at the edge of a triangle.)
 */
export const DROPS_BEND = /* glsl */`
		vec3 kdFlat = kdN, kdDay = vec3( 0.0 );
		float kdBead = 0.0, kdRim = 0.0, kdOwn = 0.0;
		if ( kdBeads.x > 0.0 ) {
			vec3 kdAtX = dFdx( KD_ON_CAR ), kdAtY = dFdy( KD_ON_CAR ), kdSeeX = dFdx( - vViewPosition ), kdSeeY = dFdy( - vViewPosition );
			vec2 kdNearer = vec2( dFdx( vKdGone.y ), dFdy( vKdGone.y ) );
			float kdPixel = sqrt( length( cross( kdSeeX, kdSeeY ) ) );
			float kdHold = smoothstep( 0.72, 0.86, vKdSurface.x ) * smoothstep( 0.95, 0.6, vKdFinish.z ) * smoothstep( 0.5, 0.2, max( vKdSurface.y, vKdSurface.z ) ) * smoothstep( 0.017, 0.0095, kdPixel );
			#ifdef KD_STILL
			if ( vKdPolice.w < - 0.5 || vKdPolice.w > 8.5 ) kdHold = 0.0;
			#endif
			if ( kdHold > 0.004 ) {
				float kdUp = vKdSurface.w, kdEnd = abs( vKdFinish.w ), kdSide = sqrt( max( 1.0 - kdUp * kdUp - kdEnd * kdEnd, 0.0 ) );
				bool kdOnTop = kdUp > max( kdSide, kdEnd ), kdBeside = ! kdOnTop && kdSide > kdEnd;
				vec3 kdP = KD_ON_CAR;
				vec2 kdQ, kdQx, kdQy;
				if ( kdOnTop ) { kdQ = vec2( kdP.x, - kdP.z ); kdQx = vec2( kdAtX.x, - kdAtX.z ); kdQy = vec2( kdAtY.x, - kdAtY.z ); }
				else if ( kdBeside ) { kdQ = vec2( kdP.z, - kdP.y ); kdQx = vec2( kdAtX.z, - kdAtX.y ); kdQy = vec2( kdAtY.z, - kdAtY.y ); }
				else { kdQ = vec2( kdP.x, - kdP.y ); kdQx = vec2( kdAtX.x, - kdAtX.y ); kdQy = vec2( kdAtY.x, - kdAtY.y ); }
				float kdBlown = kdBeads.z, kdRear = kdP.z < 0.0 ? 1.0 : 0.0;
				float kdEdge = kdRear * kdBlown * smoothstep( 0.15, 0.4, kdUp ) * smoothstep( 0.98, 0.85, kdUp ) * step( kdSide, 0.6 );
				float kdMuch = kdBeads.x * ( smoothstep( -0.55, 0.1, kdUp ) * ( 0.62 + 0.38 * smoothstep( 0.2, 0.7, kdUp ) ) + 0.4 * kdEdge - 0.22 * kdBlown * ( 1.0 - kdRear ) );
				float kdLong = kdOnTop ? 1.0 - 0.38 * kdBlown : 1.0; vec2 kdLay = vec2( kdQ.x, ( kdQ.y + 2.7 ) * kdLong );
				float kdSmall = smoothstep( 0.0078, 0.0042, kdPixel ), kdBig = kdMuch * mix( 1.35, 0.76, kdSmall );
				vec4 kdDrop = textureLod( kdDrops, ( kdLay.yx + 0.31 ) * ${WIDE}, max( log2( kdPixel * ${(BEADS.size / BEADS.wide).toFixed(1)} ) - 0.6, 0.0 ) );
				vec2 kdSlope = ( kdDrop.yx * 2.0 - 1.0 );
				float kdGrown = clamp( ( kdBig - kdDrop.a ) * 5.0, 0.0, 1.0 ), kdHere = smoothstep( 0.0, 0.3, kdDrop.z - 1.0 + kdGrown ) * step( 0.004, kdGrown );
				if ( kdSmall > 0.0 && kdHere < 0.9 ) {
					vec4 kdTiny = textureLod( kdDrops, kdLay * ${PER_METRE}, max( log2( kdPixel * ${(BEADS.size / BEADS.tile).toFixed(1)} ) - 0.6, 0.0 ) );
					kdGrown = clamp( ( kdMuch * 1.12 - kdTiny.a ) * 5.0, 0.0, 1.0 );
					float kdToo = smoothstep( 0.0, 0.3, kdTiny.z - 1.0 + kdGrown ) * step( 0.004, kdGrown ) * kdSmall;
					if ( kdToo > kdHere ) { kdHere = kdToo; kdDrop = kdTiny; kdSlope = kdTiny.xy * 2.0 - 1.0; }
				}
				kdSlope.y *= kdLong;
				float kdBack = kdOnTop ? kdBlown : kdBeside ? 2.0 * kdBlown - 1.0 : -1.0;
				if ( kdBeads.y > 0.0 && abs( kdBack ) > 0.02 && ( kdBack < 0.0 || kdOnTop || kdBeside ) ) {
					vec2 kdR = kdBeside ? ( kdBack > 0.0 ? vec2( - kdP.y, - kdP.z ) : vec2( kdP.z - 0.7 * kdBlown * kdP.y, - kdP.y ) ) : kdQ;
					vec4 kdRun = kdRunning( kdR, kdBack > 0.0 ? vKdGone.x : kdTime * 0.001, kdBack > 0.0 ? 22.0 : 55.0, ( kdBack > 0.0 ? 0.95 : 0.62 ) * kdBeads.y * abs( kdBack ) );
					kdHere *= 1.0 - kdRun.w;
					if ( kdRun.z > kdHere ) {
						kdSlope = kdBeside && kdBack > 0.0 ? vec2( - kdRun.y, kdRun.x ) : kdRun.xy;
						kdHere = kdRun.z;
						kdDrop.z = 1.0 - dot( kdSlope, kdSlope );
					}
				}
				#ifndef KD_GLASS
				if ( kdOnTop && kdBeads.w > 0.0 && kdBeads.y > 0.0 && kdSmall > 0.0 ) {
					vec2 kdCell = floor( kdQ * 11.0 ); vec3 kdH = kdDie( kdCell + 63.0 );
					float kdLife = kdTime * ( 1.0 + floor( 3.0 * kdH.z ) ) + kdH.x * 7.0; kdH = kdDie( kdCell + mod( floor( kdLife ), 97.0 ) );
					vec2 kdOut = ( kdQ - ( kdCell + 0.25 + 0.5 * kdH.xy ) / 11.0 ); float kdAge = fract( kdLife ) * 7.0, kdWide = length( kdOut ), kdRing = kdWide - 0.004 - 0.017 * kdAge;
					if ( kdAge < 1.0 && kdH.z < kdBeads.y && abs( kdRing ) < 0.0036 ) {
						float kdHit = ( 1.0 - kdAge ) * kdSmall * smoothstep( 0.0036, 0.0015, abs( kdRing ) );
						if ( kdHit > kdHere ) { kdHere = kdHit; kdSlope = kdOut / max( kdWide, 0.0001 ) * ( kdRing > 0.0 ? 0.75 : - 0.75 ); kdDrop.z = 0.45; }
					}
				}
				#endif
				kdBead = kdHere * kdHold;
				if ( kdBead > 0.004 ) {
					kdRim = 1.0 - kdDrop.z;
					kdSlope *= kdBead / sqrt( max( 1.0 - dot( kdSlope, kdSlope ), 0.2 ) );
					vec3 kdA = cross( kdSeeY, normal ), kdB = cross( normal, kdSeeX );
					float kdDet = dot( kdSeeX, kdA );
					vec3 kdBent = normalize( ( abs( kdDet ) + 1e-10 ) * normal + sign( kdDet ) * ( dot( kdSlope, kdQx ) * kdA + dot( kdSlope, kdQy ) * kdB ) );
					if ( vKdGone.y > 0.02 ) kdOwn = min( vKdGone.y, 1.0 ) * smoothstep( 0.08, 0.6, dot( kdBent - normal, normalize( sign( kdDet ) * ( kdNearer.x * kdA + kdNearer.y * kdB ) + normal * 1e-9 ) ) );
					kdN = inverseTransformDirection( kdBent, viewMatrix );
				}
			}
		}
`;

/** Fragment, when the paint under the water has its light: a drop is a lens. Light that comes in on the side toward it gathers on the other. From here on kdR and the sun's spot are those of the drop (the spot wide enough to be seen and to stay in the picture). */
export const DROPS_LENS = /* glsl */`
		if ( kdBead > 0.0 ) {
			kdDay = normalize( kdSunDir * ( 0.35 + 0.65 * kdDisc ) + vec3( 0.0, 0.55, 0.0 ) );
			outgoingLight *= mix( 1.0, clamp( 0.96 - 1.5 * dot( kdN - kdFlat, kdDay ), 0.25, 2.2 ) * ( 1.0 - 0.45 * smoothstep( 0.55, 1.0, kdRim ) ), kdBead );
			kdR = reflect( - kdV, kdN );
			kdFacing = clamp( dot( kdN, kdV ), 0.0, 1.0 );
			kdSpec = max( dot( kdR, kdSunDir ), 0.0 );
			kdSpec = mix( kdSpec, pow( kdSpec, 0.2 ), kdBead );
		}
`;

/**
 * Fragment, on top of the paint: what shines in every drop. The sky; the street lamps, which run through it as the car passes
 * them (kdPost: the one ahead or behind, kdNext: the one after it); the headlights behind; police lights; the car's own lamps beside it. How bright each is comes from the world's own functions.
 */
export const dropsGlint = (lamp: { spacing: number; height: number; arm: number }): string => /* glsl */`
		if ( kdBead > 0.0 ) {
			vec3 kdShine = ( kdSkyAt( kdDay ) * 1.25 + kdSunHere * ( 0.4 * kdDisc ) ) * ( ( 1.0 - kdCover ) * pow( max( dot( kdN, normalize( kdDay + kdV ) ), 0.0 ), 70.0 ) );
			if ( kdLampColor.r > 0.0 && kdCover < 1.0 ) {
				vec3 kdPost = vec3( sign( vKdLane.x ) * ${lamp.arm.toFixed(1)} - vKdLane.x, ${lamp.height.toFixed(1)} - kdHeight, ${(lamp.spacing / 2).toFixed(1)} - mod( vKdLane.y, ${lamp.spacing.toFixed(1)} ) ), kdNext = kdPost + vec3( 0.0, 0.0, kdPost.z > 0.0 ? - ${lamp.spacing.toFixed(1)} : ${lamp.spacing.toFixed(1)} );
				kdShine += kdLampColor * ( ( 1.0 - kdCover ) * ( kdLampPart( kdPost.y, kdPost.x, kdPost.z ) * pow( max( dot( kdN, normalize( normalize( kdPost ) + kdV ) ), 0.0 ), 80.0 ) + kdLampPart( kdNext.y, kdNext.x, kdNext.z ) * pow( max( dot( kdN, normalize( normalize( kdNext ) + kdV ) ), 0.0 ), 80.0 ) ) );
			}
			if ( kdHead > 0.0 ) kdShine += vec3( 1.0, 0.94, 0.82 ) * ( 0.5 * kdHead * kdHeadAt( vKdWorld, kdFlat ) * pow( max( dot( kdN, normalize( normalize( kdHeadPos - vKdWorld ) + kdV ) ), 0.0 ), 60.0 ) );
			if ( kdBeacons > 0.0 ) kdShine += kdBeaconMirror( vKdWorld, kdR, 1.2, 9.0 ) * 1.5;
			if ( kdOwn > 0.0 ) kdShine += ( KD_ON_CAR.z > 0.0 ? vec3( 1.9, 1.8, 1.6 ) : vec3( 2.4, 0.12, 0.06 ) ) * ( kdOwn * max( kdCarLights, 0.2 ) );
			outgoingLight += kdShine * kdBead;
		}
`;
