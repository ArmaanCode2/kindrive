// The sea along a coast (P7C): a sheet of water on one side of the road, from just inside the beach to the horizon. One
// mesh that travels with the camera; which coast is near, on which side and how high its water stands comes from
// regions.ts. It mirrors the sky, glitters toward the sun and grows lighter over the sand.
import * as THREE from 'three';
import { PARS, ROAD_LINE_GLSL, WORLD } from '../render/worldShading';
import { COAST, kindOf, regionAt, regionEnd, regionStart, seaLevel, seaSide } from './regions';
import { ROAD, type Road } from './road';

const BEHIND = 700, AHEAD = 900, STEPS = 40, OUT = 1500;
/** A coast this far behind the camera gives way to the next one. */
const PASSED = 400;
/** The water reaches this far past the ends of its region: there the land has risen over it. */
const PAST = 130;
/** No sea: the water stands far below everything. */
const NONE = -1e5;

const VERTEX = /* glsl */`
${ROAD_LINE_GLSL}
uniform float uAt, uSide, uLevel;
varying vec3 vKdWorld;
varying float vOut;
#include <fog_pars_vertex>
void main() {
	float z = uAt + position.z, out_ = position.x * position.x * ${OUT.toFixed(1)} + 8.0;
	vOut = out_;
	vec4 at = vec4( kdRoadX( z ) + uSide * ( ${ROAD.outerEdge.toFixed(2)} + out_ ), uLevel, z, 1.0 );
	vKdWorld = at.xyz;
	vec4 mvPosition = viewMatrix * at;
	gl_Position = projectionMatrix * mvPosition;
	#include <fog_vertex>
}`;
const FRAGMENT = /* glsl */`
varying float vOut;
#include <fog_pars_fragment>
void main() {
	if ( vKdWorld.z < kdShore.x || vKdWorld.z > kdShore.y ) discard;
	vec2 p = vKdWorld.xz;
	float far = length( cameraPosition - vKdWorld );
	// Swell and ripples: the noise drifts in whole turns per 1000 s, and repeats after a kilometre like all else here.
	vec4 a = texture2D( kdNoise, p * 0.012 + vec2( kdTime * 0.011, kdTime * 0.017 ) ), b = texture2D( kdNoise, p * 0.057 - vec2( kdTime * 0.043, kdTime * 0.021 ) ), c = texture2D( kdNoise, p.yx * 0.173 + vec2( kdTime * 0.071, -kdTime * 0.053 ) );
	vec2 w = ( a.gb - 0.5 ) * 0.16 + ( b.gb - 0.5 ) * 0.2 * smoothstep( 700.0, 40.0, far ) + ( c.gb - 0.5 ) * 0.16 * smoothstep( 160.0, 10.0, far );
	w *= 1.0 + 1.2 * kdRain;
	vec3 n = normalize( vec3( w.x, 1.0, w.y ) ), v = normalize( cameraPosition - vKdWorld ), r = reflect( -v, n );
	r.y = abs( r.y );
	float facing = clamp( dot( n, v ), 0.0, 1.0 ), share = 0.03 + 0.97 * pow( 1.0 - facing, 5.0 );
	float light = 0.35 + 0.65 * max( kdSunDir.y, 0.0 ) * kdDisc;
	float shallow = exp( - max( vOut - 26.0, 0.0 ) / 22.0 );
	vec3 day = kdSkyTop * 0.55 + kdSun * ( 0.16 * light );
	vec3 body = mix( vec3( 0.035, 0.17, 0.24 ), vec3( 0.16, 0.5, 0.46 ), shallow ) * day;
	// Where a swell stands up light shines through it.
	body *= 0.8 + 0.7 * smoothstep( 0.45, 0.7, a.r * 0.6 + b.r * 0.4 );
	vec3 c3 = mix( body, kdSkyAt( r ), min( share, 0.82 ) );
	float glint = max( dot( r, kdSunDir ), 0.0 );
	c3 += kdSun * ( kdDisc * ( 1.6 * pow( glint, 420.0 ) + 0.12 * pow( glint, 40.0 ) ) );
	// White caps out on the water, more of them in a storm; foam runs up the beach (the sand's own shader draws the edge).
	c3 += ( kdSkyLow * 0.6 + kdSun * 0.12 * light ) * ( smoothstep( 0.71 - 0.09 * kdRain, 0.8, a.r * 0.45 + b.r * 0.55 ) * 0.5 );
	#ifdef USE_FOG
	c3 = kdInAir( vKdWorld, c3, fogColor, smoothstep( fogNear, fogFar, vFogDepth ) ); // (before the tone curve: tone.ts)
	#endif
	gl_FragColor = vec4( c3, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`;

export class Sea {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = { uAt: { value: 0 }, uSide: { value: -1 }, uLevel: { value: 0 } };

  constructor(private readonly road: Road, scene: THREE.Scene) {
    const g = new THREE.PlaneGeometry(1, BEHIND + AHEAD, 7, STEPS).rotateX(-Math.PI / 2).translate(0.5, 0, (AHEAD - BEHIND) / 2);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: PARS.replace(/varying vec2 vKdLane;\n/, '') + FRAGMENT, fog: true, side: THREE.DoubleSide,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...WORLD, ...this.uniforms },
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.userData.warm = true;
    scene.add(this.mesh);
  }

  /** The camera is at distance `z` along the road, the floating origin at `originZ`. */
  update(z: number, originZ: number): void {
    let coast = -1;
    for (let n = Math.max(0, regionAt(z - PASSED)); n <= regionAt(z + AHEAD); n++) if (kindOf(this.road.seed, n) === COAST && (coast < 0 || Math.abs(middle(n) - z) < Math.abs(middle(coast) - z))) coast = n;
    // One further back is for a look over the shoulder, and only while no other comes up ahead: that one would appear too late.
    if (coast < 0 && z > BEHIND && kindOf(this.road.seed, regionAt(z - BEHIND)) === COAST) coast = regionAt(z - BEHIND);
    this.mesh.visible = coast >= 0;
    WORLD.kdSea.value = coast < 0 ? NONE : seaLevel(this.road, coast);
    if (coast < 0) return;
    const u = this.uniforms;
    // In steps, so the sheet's own points do not swim over the water.
    u.uAt.value = Math.floor(z / 50) * 50 - originZ;
    u.uSide.value = seaSide(this.road.seed, coast);
    u.uLevel.value = WORLD.kdSea.value;
    WORLD.kdShore.value.set(regionStart(coast) - PAST - originZ, regionEnd(coast) + PAST - originZ, u.uSide.value);
  }
}

const middle = (n: number): number => (Math.max(0, regionStart(n)) + regionEnd(n)) / 2;
