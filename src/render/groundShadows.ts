// The shadow under every car: how much of each light a car keeps from the road beside and below it. Nothing is baked: a
// flat sheet lies round each car, and its shader works out from the car's size and the places of its wheels
//   - the sky's light that body and tyres hide: darkest where the tyres stand, soft all round (every tier, any light);
//   - the soft shadows of the two street lamps next to it, which swing round the car as it passes them;
//   - the sun's (the moon's) where there is no shadow map for it.
// Each only takes away its own light, so nothing gets darker twice. One draw for all cars; allocates nothing per frame.
import * as THREE from 'three';
import type { Road } from '../world/road';
import type { Light } from './atmosphere';
import { thrownFrom } from './scene';
import { sendPart } from './uploads';
import { asksFar, LAMP, PARS, ROAD_LINE_GLSL, SUN_RIM, WORLD } from './worldShading';

/** How a car stands on the road, metres. Its middle is the origin, +Z ahead. */
export interface Stand {
  length: number; width: number;
  /** Lower edge of the body and top of the roof. */
  low: number; tall: number;
  /** Length of the cabin as a share of the car's: more than half, it reaches to the back (vans); 0: as high all along (trucks, buses). */
  cabin: number;
  /** Middle of the tyres to the side, and the axles ahead and behind; half the length two rear axles take. */
  track: number; front: number; rear: number; rearHalf: number;
}

const FLOATS = 16;
/** Higher than this over the road a car keeps no light from it that one would see. */
const GONE = 5;

const VERTEX = /* glsl */`
attribute vec4 place; // on the road under the car's middle; how the road climbs along z
attribute vec4 turn; // the car's way ahead (x, z), its lower edge and its top over the road
attribute vec4 size; // half width, half length, share of the cabin, how firmly it stands on its wheels
attribute vec4 feet; // wheels: to the side, front axle, rear axle, half length of the rear ones
uniform vec3 uSun; // toward it, metres for each metre up; 1: there is one
uniform float uLamps;
${ROAD_LINE_GLSL}
varying vec2 vAt;
varying vec3 vKdWorld;
varying vec2 vKdLane;
varying vec4 vBody, vSize, vFeet;
varying vec4 vLamp; // both lamps from the car's middle, in its own directions
varying vec2 vLampZ; // where they stand along the road
varying vec2 vSunWay;
varying float vFar;
varying vec4 vEdge; // metres to the four edges of the sheet

vec2 own( vec2 v ) { return vec2( v.x * turn.y - v.y * turn.x, v.x * turn.x + v.y * turn.y ); }

void main() {
	float mid = kdRoadX( place.z ), side = place.x < mid ? -${LAMP.arm.toFixed(1)} : ${LAMP.arm.toFixed(1)};
	float z1 = ( floor( place.z / ${LAMP.spacing.toFixed(1)} ) + 0.5 ) * ${LAMP.spacing.toFixed(1)}, z2 = z1 + ( place.z > z1 ? ${LAMP.spacing.toFixed(1)} : -${LAMP.spacing.toFixed(1)} );
	vec2 a = own( vec2( kdRoadX( z1 ) + side, z1 ) - place.xz ), b = own( vec2( kdRoadX( z2 ) + side, z2 ) - place.xz );
	vLamp = vec4( a, b );
	vLampZ = vec2( z1, z2 );
	vSunWay = own( uSun.xy );
	vBody = turn; vSize = size; vFeet = feet;
	// The sheet reaches as far as the shadows do.
	float top = min( turn.w, 4.0 ), reach = 1.45, over = top / ( ${LAMP.height.toFixed(1)} - top );
	vec2 sa = - a * over * uLamps, sb = - b * over * uLamps, ss = - vSunWay * top * uSun.z;
	vec2 lo = - size.xy - reach + max( vec2( -8.0 ), min( vec2( 0.0 ), min( ss, min( sa, sb ) ) ) ), hi = size.xy + reach + min( vec2( 8.0 ), max( vec2( 0.0 ), max( ss, max( sa, sb ) ) ) );
	vAt = mix( lo, hi, position.xz );
	vEdge = vec4( vAt - lo, hi - vAt );
	vec3 w = vec3( place.x + vAt.x * turn.y + vAt.y * turn.x, 0.0, place.z - vAt.x * turn.x + vAt.y * turn.y );
	w.y = place.y + place.w * ( w.z - place.z );
	vKdWorld = w;
	vKdLane = vec2( w.x - kdRoadX( w.z ), w.z );
	w.y += 0.02;
	vec4 mv = viewMatrix * vec4( w, 1.0 );
	vFar = - mv.z;
	gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = /* glsl */`
${PARS}
uniform vec3 uSky, uSunlight; // light of the sky and of the sun on the road
uniform float uMapped; // the share of the sun's shadow that the shadow map draws, where it reaches
uniform mat4 uMap; // from the world to the shadow map
uniform float uLamps, uScreen;
uniform float fogNear, fogFar;
varying vec2 vAt;
varying vec4 vBody, vSize, vFeet;
varying vec4 vLamp;
varying vec2 vLampZ;
varying vec2 vSunWay;
varying float vFar;
varying vec4 vEdge;

/** Metres from a rectangle with round corners; less than 0 inside. */
float box( vec2 p, vec2 h, float r ) { vec2 q = abs( p ) - h + r; return min( max( q.x, q.y ), 0.0 ) + length( max( q, 0.0 ) ) - r; }
float flat_( float d, float h ) { return d * inversesqrt( d * d + h * h + 1e-5 ); }

/**
 * How much of a light a block hides that stands from y0 to y1 over the road: seen from the ground the way to the light
 * passes over the block's floor plan from a to b, and what counts is how far that line stays from it.
 */
float hides( vec2 toward, vec2 at, vec2 h, float y0, float y1, float soft ) {
	vec2 a = at + toward * y0, b = at + toward * y1, d = b - a, k = max( h - 0.16, 0.05 );
	vec2 s = max( min( a, b ) - k, - k - max( a, b ) );
	float l = length( d ), n = l > 0.001 ? ( abs( a.x * d.y - a.y * d.x ) - k.x * abs( d.y ) - k.y * abs( d.x ) ) / l : -9.0;
	float away = max( n, min( max( s.x, s.y ), 0.0 ) + length( max( s, 0.0 ) ) ) - 0.16;
	return 1.0 - smoothstep( - soft, soft, away );
}
/** The same for a whole car: body, and cabin on top. */
float shadow( vec2 toward, float soft ) {
	bool cabin = vSize.z > 0.0;
	float belt = cabin ? mix( vBody.z, vBody.w, 0.56 ) : vBody.w;
	float k = hides( toward, vAt, vSize.xy * vec2( 0.95, 0.98 ), vBody.z, belt, soft );
	if ( cabin ) {
		bool van = vSize.z > 0.5;
		k = max( k, hides( toward, vAt + vec2( 0.0, vSize.y * ( van ? 1.0 - vSize.z : 0.08 ) ), vec2( vSize.x * ( van ? 0.9 : 0.74 ), vSize.y * vSize.z ), belt, vBody.w, soft ) );
	}
	return k;
}
float lampFrom( float z ) {
	float dx = max( abs( vKdLane.x ) - ${LAMP.arm.toFixed(1)}, 0.0 );
	return kdBurns( floor( z * ${(1 / LAMP.spacing).toFixed(4)} ) ) * kdLampReach( ${LAMP.height.toFixed(1)}, dx, abs( vKdWorld.z - z ) );
}

void main() {
	float low = vBody.z, top = vBody.w, d = box( vAt, vSize.xy * vec2( 0.95, 0.98 ), 0.3 ), out_ = max( d, 0.0 ), in_ = max( - d, 0.0 ), wide = vSize.x * 2.0;
	// What the body hides of the sky, seen from beside it and from under it.
	float body = d > 0.0 ? 0.5 * ( flat_( out_ + wide, low ) - flat_( out_, mix( low, top, 0.5 ) ) ) : 0.5 * ( flat_( in_, low ) + flat_( max( wide - in_, 0.1 ), low ) );
	body *= 1.0 - smoothstep( 0.6, 1.4, out_ );
	// And the tyres, black where they touch the road.
	vec2 w = vec2( abs( vAt.x ) - vFeet.x, vAt.y );
	float tyre = max( min( box( w - vec2( 0.0, vFeet.y ), vec2( 0.13, 0.1 ), 0.05 ), box( w - vec2( 0.0, vFeet.z ), vec2( 0.13, 0.1 + vFeet.w ), 0.05 ) ), 0.0 );
	float touch = exp( - tyre * tyre * 260.0 ) * vSize.w, round_ = 0.5 * ( 1.0 - flat_( tyre, 0.26 ) ) * vSize.w;
	float hidden = 1.0 - ( 1.0 - clamp( body, 0.0, 1.0 ) ) * ( 1.0 - round_ ) * ( 1.0 - 0.8 * touch );

	float softer = 0.05 + 0.15 * out_;
	// A shadow longer than the sheet (a bus under a low sun) runs out before its edge; the others end before that anyway.
	float ends = smoothstep( 0.0, 1.4, min( min( vEdge.x, vEdge.y ), min( vEdge.z, vEdge.w ) ) );
	// Colour by colour: what is left in a shadow has the colour of the lights that still reach it.
	// (In a tunnel its lamps are the sky, and no other light gets in.)
	if ( kdTubes > 0.0 ) kdEnter( vKdLane, 0.0 );
	float open_ = 1.0 - kdCover;
	vec3 sky = uSky * open_ + kdTubeColor * ( 1.5 * kdCover ), sunlight = uSunlight * kdSunShare;
	vec3 all_ = sky, left = sky * ( 1.0 - hidden );
	if ( uLamps > 0.0 ) {
		vec3 pa = kdLampColor * ( open_ * lampFrom( vLampZ.x ) ), pb = kdLampColor * ( open_ * lampFrom( vLampZ.y ) );
		all_ += pa + pb;
		left += pa + pb - ends * pa * shadow( ( vLamp.xy - vAt ) * ${(1 / LAMP.height).toFixed(5)}, softer ) - ends * pb * shadow( ( vLamp.zw - vAt ) * ${(1 / LAMP.height).toFixed(5)}, softer );
	}
	if ( kdHead > 0.0 ) { // the beam of the car the camera is with: little of it gets below another car
		vec3 beam = vec3( 1.0, 0.94, 0.82 ) * kdHead * kdHeadAt( vKdWorld, vec3( 0.0, 1.0, 0.0 ) );
		all_ += beam;
		left += beam * ( 1.0 - hidden );
	}
	if ( sunlight.g > 0.0 ) {
		float hid = ends * shadow( vSunWay, 0.03 + 0.09 * out_ ), drawn = 0.0;
		if ( uMapped > 0.0 ) { // the map lies round our own car only: beyond its rim (kdSunShadow fades out there) this one takes over
			vec2 at = ( uMap * vec4( vKdWorld, 1.0 ) ).xy, rim = min( at, 1.0 - at );
			drawn = uMapped * smoothstep( 0.0, ${SUN_RIM.toFixed(2)}, min( rim.x, rim.y ) );
		}
		#if defined( USE_SHADOWMAP ) && defined( KD_FAR )
		// (Far off one sees mostly the sky in the road, and a shadow is pale on it. A share of the sheet stays below the car, or it would seem to float.)
		if ( kdFarCars > 0.0 ) drawn = max( drawn, 0.8 * kdMapped( vKdWorld, true ) );
		#endif
		float lit = 1.0 - hid * drawn, rest = ( 1.0 - hid ) / max( lit, 0.001 );
		#if defined( USE_SHADOWMAP ) && defined( KD_FAR )
		lit = min( lit, kdFarSun( vKdWorld, vec3( 0.0, 1.0, 0.0 ), 0.05 ) ); // (in the shadow of a house there is no sun for the car to keep off)
		#endif
		all_ += sunlight * lit;
		left += sunlight * lit * rest;
	}
	left *= 1.0 - 0.75 * touch;
	vec3 keep = clamp( left / max( all_, vec3( 1e-5 ) ), 0.0, 1.0 );
	// Drawn on screen values (Low) a share of light is another number than in the picture that is toned later.
	keep = mix( keep, pow( keep, vec3( 0.4545 ) ), uScreen );
	// (Multiplies what is there, see the blending. A wet road mirrors; that light is not in the shadow.)
	gl_FragColor = vec4( mix( vec3( 1.0 ), keep, ( 1.0 - 0.3 * kdWet ) * ( 1.0 - smoothstep( fogNear, fogFar, vFar ) ) ), 1.0 );
}`;

/** How far a direction points away from a road that climbs by `climb` along z. */
const over = (v: THREE.Vector3, climb: number): number => v.y - climb * v.z;

export class GroundShadows {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly data: THREE.InstancedInterleavedBuffer;
  readonly uniforms = {
    ...WORLD, uSun: { value: new THREE.Vector3() }, uSky: { value: new THREE.Vector3(1, 1, 1) }, uSunlight: { value: new THREE.Vector3() }, uMapped: { value: 0 }, uMap: { value: new THREE.Matrix4() }, uLamps: { value: 0 }, uScreen: { value: 0 }, fogNear: { value: 1 }, fogFar: { value: 100 },
  };
  private n = 0;
  private road: Road | null = null;
  private originZ = 0;
  private readonly from = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();

  constructor(scene: THREE.Scene, private readonly capacity: number) {
    this.data = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * FLOATS), FLOATS);
    this.data.setUsage(THREE.DynamicDrawUsage);
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1]), 3));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    (['place', 'turn', 'size', 'feet'] as const).forEach((name, i) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.data, 4, i * 4)));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, asksFar(new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: this.uniforms, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
    this.mesh.userData.warm = true;
    scene.add(this.mesh);
  }

  /** The light of this frame. `mapped`: how much of the sun's shadows its shadow map draws round our own car, 0..1; `far`: how much of the far maps there is; `hdr`: the picture is toned later. */
  light(l: Readonly<Light>, sun: THREE.DirectionalLight, mapped: number, hdr: boolean, fog: THREE.Fog, far = 0): void {
    const u = this.uniforms, up = Math.max(l.dirY, 0.02), from = thrownFrom(l, far, this.from);
    // (A Lambert surface sends a share of 1/pi of these to the eye, and of the lamps' all.)
    u.uSky.value.fromArray(l.above).multiplyScalar(l.ambient / Math.PI);
    u.uMapped.value = mapped;
    const low = Math.min(1, Math.max(0, (from.y - 0.05) / 0.13)); // too low: longer than the sheet
    u.uSunlight.value.fromArray(l.sun).multiplyScalar((l.sunPower * up * low) / Math.PI);
    u.uSun.value.set(from.x / Math.max(from.y, 0.02), from.z / Math.max(from.y, 0.02), low > 0 && l.sunPower > 0 ? 1 : 0);
    u.uMap.value = sun.shadow.matrix; // (three.js brings it up to date just before it draws the map)
    u.uLamps.value = l.lamps > 0.01 ? 1 : 0;
    u.uScreen.value = hdr ? 0 : 1;
    u.fogNear.value = fog.near;
    u.fogFar.value = fog.far;
  }

  begin(road: Road, originZ: number): void {
    this.n = 0;
    this.road = road;
    this.originZ = originZ;
  }

  /** `pos`: the middle of the car at the height of its tyres' lower edge. `onRoad`: that is the road's height for certain (scheduled traffic). */
  add(s: Stand, pos: THREE.Vector3, rot: THREE.Quaternion, onRoad = false): void {
    if (this.n >= this.capacity || !this.road) return;
    const { right, up, ahead, road } = this, z = pos.z + this.originZ;
    right.set(1, 0, 0).applyQuaternion(rot);
    up.set(0, 1, 0).applyQuaternion(rot);
    ahead.set(0, 0, 1).applyQuaternion(rot);
    const climb = road.elevationSlope(z), ground = onRoad ? pos.y : road.elevation(z + road.offsetAt(pos.x, z) * road.lateralSlope(z));
    // The way it points over the road; one that stands on its nose, the way its roof does.
    let fx = ahead.x, fz = ahead.z, l = Math.hypot(fx, fz);
    if (l < 0.35) { fx = -up.x; fz = -up.z; l = Math.hypot(fx, fz) || 1; }
    fx /= l; fz /= l;
    const hw = s.width / 2, hl = s.length / 2, ht = (s.tall - s.low) / 2, mid = (s.tall + s.low) / 2;
    // Its box as it lies now: half its height, width and length.
    const high = Math.abs(over(right, climb)) * hw + Math.abs(over(up, climb)) * ht + Math.abs(over(ahead, climb)) * hl;
    const wide = Math.abs(right.x * fz - right.z * fx) * hw + Math.abs(up.x * fz - up.z * fx) * ht + Math.abs(ahead.x * fz - ahead.z * fx) * hl;
    const long = Math.abs(right.x * fx + right.z * fz) * hw + Math.abs(up.x * fx + up.z * fz) * ht + Math.abs(ahead.x * fx + ahead.z * fz) * hl;
    const x = pos.x + up.x * mid, y = pos.y + up.y * mid, zc = pos.z + up.z * mid, height = y - ground - climb * (zc - pos.z), low = Math.max(0.03, height - high);
    if (low > GONE || height < -1) return;
    const lift = pos.y - ground, stands = Math.min(1, Math.max(0, (over(up, climb) - 0.93) / 0.06)) * Math.min(1, Math.max(0, 1 - (lift - 0.05) / 0.2));
    const a = this.data.array as Float32Array, o = this.n++ * FLOATS;
    a[o] = x; a[o + 1] = ground + climb * (zc - pos.z); a[o + 2] = zc; a[o + 3] = climb;
    a[o + 4] = fx; a[o + 5] = fz; a[o + 6] = low; a[o + 7] = Math.max(low + 0.2, height + high);
    a[o + 8] = wide; a[o + 9] = long; a[o + 10] = over(up, climb) > 0.7 ? s.cabin : 0; a[o + 11] = stands;
    a[o + 12] = s.track; a[o + 13] = s.front; a[o + 14] = s.rear; a[o + 15] = s.rearHalf;
  }

  end(): void {
    this.geometry.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n > 0) sendPart(this.data as unknown as THREE.BufferAttribute, 0, this.n * FLOATS);
  }

  /** Cars with a shadow now, and what the graphics card gets of one (for the checks). */
  get count(): number { return this.n; }
  of(i: number): readonly number[] { return Array.from((this.data.array as Float32Array).subarray(i * FLOATS, (i + 1) * FLOATS)); }
}
