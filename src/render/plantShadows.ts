// The shadows of trees, bushes and stones on the land, all the way to the fog (Mid and High). The sun's shadow map lies
// round our own car only; without these the trees beyond it seem to float. One flat sheet for each plant, laid on the
// slope it stands on and stretched away from the sun, multiplied over the ground, all in one draw. The light it takes
// away is worked out as below cars (groundShadows.ts), whose numbers it shares.
import * as THREE from 'three';
import { sendPart } from './uploads';
import { TUBE_GLSL } from './worksGlsl';
import { asksFar, FAR_PARS, ROAD_LINE_GLSL, SUN_RIM, WORLD } from './worldShading';

const FLOATS = 12;
/** What the shadow looks like: a cone, a crown on a trunk, a crown high up on a thin trunk, a low lump. */
export const CONE = 0, CROWN = 1, PALM_TOP = 2, LUMP = 3;
/** Added to the shape of a plant that is in the sun's shadow map: where the map reaches, the map draws its shadow. */
export const MAPPED = 4;
/** A sheet may lie this far above the road, metres. */
const HANGS = 0.3, NO_END = 1e4;

/**
 * How far toward the road the shadow of a plant may reach. Its sheet keeps the slope of the land it stands on: from a
 * bank above the road it would hang in the air over the lanes, so it ends at the rail, or where it leaves the road.
 * `above`: the plant's foot over the road beside it; `rises`: how much the land rises for each metre toward the road; `out`: metres to the rail.
 */
export function shadowEnd(above: number, rises: number, out: number): number {
  const atRail = above + rises * out;
  return atRail > HANGS ? out : rises > 0.001 ? out + (HANGS - atRail) / rises : NO_END;
}

const VERTEX = /* glsl */`
attribute vec4 spot; // where it stands, and how wide it is
attribute vec4 rise; // its height, the slope of the land along x and z, its shape (MAPPED: and it is in the shadow map)
attribute vec4 stop_; // the way to the road (x, z), and how far that way the shadow may go
uniform vec3 uSun; // the way to the sun for each metre up; z: there is one
${FAR_PARS}${ROAD_LINE_GLSL}
varying vec2 vLane;
varying vec2 vAt;
varying vec4 vBody; // length of the shadow, width, shape, a number of its own
varying vec3 vWorld;
varying vec3 vFar; // how far away, whether the map has it, metres left to where it ends
void main() {
	vec2 slope = rise.yz, sun = uSun.xy * uSun.z;
	vec2 way = - sun * ( rise.x / max( 1.0 - dot( slope, sun ), 0.3 ) );
	float far = length( way ), length_ = min( far, rise.x * 3.0 );
	#if defined( USE_SHADOWMAP ) && defined( KD_FAR )
	// Where the far maps draw all of its shadow the sheet is no longer than the dark round its foot.
	if ( kdFarOn.x > 0.99 && kdMapped( spot.xyz, rise.w - 4.0 * step( 3.5, rise.w ) > 2.5 ) > 0.99 && kdMapped( spot.xyz + vec3( way.x, 0.0, way.y ) * ( length_ / max( far, 0.01 ) ), rise.w - 4.0 * step( 3.5, rise.w ) > 2.5 ) > 0.99 ) length_ = 0.0;
	#endif
	vec2 ahead = far > 0.01 ? way / far : vec2( 1.0, 0.0 ), side = vec2( - ahead.y, ahead.x );
	vAt = vec2( mix( - spot.w, max( length_, spot.w ), position.x ), position.z * spot.w * 1.08 );
	vec2 d = ahead * vAt.x + side * vAt.y;
	vWorld = spot.xyz + vec3( d.x, dot( d, slope ) + 0.16, d.y );
	float mapped = step( 3.5, rise.w );
	vBody = vec4( length_, spot.w, rise.w - 4.0 * mapped, fract( spot.x * 0.37 + rise.x * 1.7 ) );
	vLane = vec2( vWorld.x - kdRoadX( vWorld.z ), vWorld.z );
	vec4 mv = viewMatrix * vec4( vWorld, 1.0 );
	vFar = vec3( - mv.z, mapped, stop_.z - dot( d, stop_.xy ) );
	gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = /* glsl */`
${TUBE_GLSL}${FAR_PARS}
varying vec2 vLane;
uniform vec3 uSky, uSunlight, uSun;
uniform float uMapped, uScreen, fogNear, fogFar;
uniform mat4 uMap;
uniform sampler2D kdNoise;
varying vec2 vAt;
varying vec4 vBody;
varying vec3 vWorld;
varying vec3 vFar;
void main() {
	if ( vFar.z < 0.0 ) discard;
	// The shadow of a tree on the mountain does not reach into the tunnel below it.
	if ( kdTubes > 0.0 ) { vec2 d = kdDepths( vLane ); if ( min( d.x, d.y ) > 0.0 ) discard; }
	float length_ = vBody.x, wide = vBody.y, u = vAt.x, v = abs( vAt.y ), shape = vBody.z;
	float rag = texture2D( kdNoise, vAt * 0.21 + vBody.w ).g - 0.45, hid = 0.0;
	if ( uSunlight.g > 0.0 && length_ > 0.1 ) {
		if ( shape < 0.5 ) hid = ( 1.0 - smoothstep( -0.25, 0.25, v - wide * ( 0.95 - u / length_ ) + rag * 1.1 ) ) * smoothstep( - 0.2 * wide, 0.1, u );
		else {
			// A crown at its height, and the trunk that leads to it.
			float at = shape < 1.5 ? 0.66 : shape < 2.5 ? 0.88 : 0.4, half_ = shape < 1.5 ? 0.38 : shape < 2.5 ? 0.24 : 0.75;
			vec2 q = vec2( ( u - length_ * at ) / max( length_ * half_, wide * 0.5 ), v / wide );
			hid = 1.0 - smoothstep( 0.72, 1.0, length( q ) + rag * 0.9 );
			if ( shape < 2.5 ) hid = max( hid, ( 1.0 - smoothstep( 0.1, 0.24, v ) ) * step( 0.0, u ) * step( u, length_ * at ) );
		}
	}
	// Close to the foot less of the sky gets in, sun or not.
	float under = 0.5 * ( 1.0 - smoothstep( 0.1, 0.95, length( vAt ) / wide ) ), drawn = 0.0;
	if ( uMapped > 0.0 && vFar.y > 0.5 ) { // the map draws the trees next to our own car
		vec2 at = ( uMap * vec4( vWorld, 1.0 ) ).xy, rim = min( at, 1.0 - at );
		drawn = uMapped * smoothstep( 0.0, ${SUN_RIM.toFixed(2)}, min( rim.x, rim.y ) );
	}
	#if defined( USE_SHADOWMAP ) && defined( KD_FAR )
	if ( kdFarOn.x > 0.0 && hid > 0.0 ) drawn = max( drawn, kdMapped( vWorld, shape > 2.5 ) ); // (and the far maps all of them)
	#endif
	vec3 all_ = uSky + uSunlight * ( 1.0 - hid * drawn ), left = uSky * ( 1.0 - under ) + uSunlight * ( 1.0 - hid );
	vec3 keep = clamp( left / max( all_, vec3( 1e-5 ) ), 0.0, 1.0 );
	keep = mix( keep, pow( keep, vec3( 0.4545 ) ), uScreen ); // (straight to the canvas: as below cars)
	gl_FragColor = vec4( mix( vec3( 1.0 ), keep, 1.0 - smoothstep( fogNear, fogFar, vFar.x ) ), 1.0 );
}`;

export class PlantShadows {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly data: THREE.InstancedInterleavedBuffer;
  private readonly material: THREE.ShaderMaterial;
  private n = 0;
  private lit = false;
  /** Drawn at all (Low does without). */
  shown = true;

  constructor(scene: THREE.Scene, private readonly capacity: number) {
    this.data = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * FLOATS), FLOATS);
    this.data.setUsage(THREE.DynamicDrawUsage);
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, -1, 1, 0, -1, 1, 0, 1, 0, 0, 1]), 3));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    g.setAttribute('spot', new THREE.InterleavedBufferAttribute(this.data, 4, 0));
    g.setAttribute('rise', new THREE.InterleavedBufferAttribute(this.data, 4, 4));
    g.setAttribute('stop_', new THREE.InterleavedBufferAttribute(this.data, 4, 8));
    g.instanceCount = 0;
    this.material = asksFar(new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** The numbers of the shadows below cars: sun, sky, fog and shadow map of the frame (GroundShadows.light keeps them up to date). Nothing is drawn before. */
  share(uniforms: Record<string, THREE.IUniform>): void {
    this.material.uniforms = { ...uniforms };
    this.lit = true;
    this.mesh.userData.warm = true;
  }

  begin(): void {
    this.n = 0;
  }

  /** (`roadX`, `roadZ`): the way to the road; `end`: how far that way it may reach (shadowEnd). */
  add(x: number, y: number, z: number, wide: number, high: number, slopeX: number, slopeZ: number, shape: number, roadX = 0, roadZ = 0, end = NO_END): void {
    if (this.n >= this.capacity) return;
    const a = this.data.array as Float32Array, o = this.n++ * FLOATS;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = wide;
    a[o + 4] = high; a[o + 5] = slopeX; a[o + 6] = slopeZ; a[o + 7] = shape;
    a[o + 8] = roadX; a[o + 9] = roadZ; a[o + 10] = end; a[o + 11] = 0;
  }

  end(): void {
    this.geometry.instanceCount = this.n;
    this.mesh.visible = this.lit && this.shown && this.n > 0;
    if (this.mesh.visible) sendPart(this.data as unknown as THREE.BufferAttribute, 0, this.n * FLOATS);
  }

  get count(): number { return this.n; }
}
