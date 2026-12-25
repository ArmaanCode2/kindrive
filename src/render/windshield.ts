// Rain on the windshield and the wipers (P7), seen from inside. The drops are worked out per pixel from the place on the
// glass and the time: each bends the picture of the world behind it (Mid and High, where that picture exists) or shows
// a simple bright edge (Low). Where a blade passed, the glass is clear and fills up again: how long ago that was follows
// from the wiper's place in its sweep, so nothing has to be remembered per pixel. Two draws for the blades, one for
// the drops, none in dry weather.
import * as THREE from 'three';
import { moving } from './uploads';
import { WORLD } from './worldShading';

/** Pivots along the bottom edge (metres from the middle, + = the driver's side), blade reach, and how far it turns. */
export const WIPER = { pivots: [0.6, -0.06] as const, base: 0.03, inner: 0.1, outer: 0.64, sweep: 1.72, parked: 0.06 };
/** Seconds for a sweep there and back in a downpour and in light rain; light rain also waits between sweeps. */
const FAST = 1.05, SLOW = 1.5, LONGEST_WAIT = 3.5;
/** Seconds until water on the glass has gathered, and until it has dried off or blown away. */
const GATHER = 1.5, DRY = 9;

/**
 * The wipers' movement: `phase` runs 0..1 over one sweep there and back, and stays at 1 while the blades rest.
 * They start with rain, always finish a sweep, and stop when it has stopped raining and the glass is clear.
 */
export class WiperClock {
  phase = 1;
  /** Seconds of the sweep going on, of the rest now (phase 1), and of the rest before this sweep. */
  period = SLOW;
  rest = 60;
  restBefore = 60;
  /** Water on the glass, 0..1. */
  water = 0;

  update(dt: number, rain: number): void {
    this.water += (rain - this.water) * Math.min(1, dt / (rain > this.water ? GATHER : DRY));
    if (rain <= 0 && this.water < 0.02) this.water = 0;
    if (this.phase < 1) {
      this.phase += dt / this.period;
      if (this.phase >= 1) { this.phase = 1; this.rest = 0; }
      return;
    }
    this.rest += dt;
    const need = Math.max(rain, this.water * 0.6);
    if (need < 0.06) return;
    const wait = LONGEST_WAIT * Math.max(0, 1 - need / 0.55);
    if (this.rest < wait) return;
    this.restBefore = this.rest;
    this.phase = 0;
    this.period = FAST + (SLOW - FAST) * Math.max(0, 1 - need);
  }

  /** The blades' angle now, radians from their parked place. */
  get angle(): number {
    return WIPER.sweep * 0.5 * (1 - Math.cos(2 * Math.PI * this.phase));
  }

  /** Seconds since a blade passed the place `angle` (the shader works out the same). */
  since(angle: number): number {
    const there = Math.acos(1 - (2 * Math.min(WIPER.sweep, Math.max(0, angle))) / WIPER.sweep) / (2 * Math.PI), back = 1 - there, p = this.phase;
    if (p >= back) return (p - back) * this.period + (p >= 1 ? this.rest : 0);
    if (p >= there) return (p - there) * this.period;
    return (1 - back + p) * this.period + this.restBefore;
  }

  /** Dry glass, blades parked (a new run). */
  reset(): void {
    this.phase = 1;
    this.rest = this.restBefore = 60;
    this.water = 0;
  }
}

const VERTEX = /* glsl */`
attribute vec2 onGlass;
varying vec2 vGlass;
void main() {
	vGlass = onGlass;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const FRAGMENT = /* glsl */`
uniform sampler2D tWorld;
uniform vec4 uScreen; // 1 / size of the target; share of it in use
uniform vec2 uWhole; // the canvas's size over the target's
uniform float uRefract, uWater, uRain, uSpeed, uSeconds, uPhase, uPeriod, uRest, uRestBefore;
uniform vec3 uLight;
varying vec2 vGlass;
#include <common>

vec3 hash3( vec2 p ) {
	vec3 q = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) );
	q += dot( q, q.yxz + 33.33 );
	return fract( ( q.xxy + q.yzz ) * q.zyx );
}
/** Seconds since a blade turning about \`pivot\` passed; a long time outside its reach. */
float sinceBlade( vec2 p, float pivot ) {
	vec2 v = p - vec2( pivot, ${WIPER.base.toFixed(3)} );
	float r = length( v ), a = atan( v.y, -v.x ) - ${WIPER.parked.toFixed(3)};
	if ( r < ${WIPER.inner.toFixed(3)} || r > ${WIPER.outer.toFixed(3)} || a < 0.0 || a > ${WIPER.sweep.toFixed(3)} ) return 60.0;
	float there = acos( 1.0 - 2.0 * a / ${WIPER.sweep.toFixed(3)} ) / 6.2831853, back = 1.0 - there;
	if ( uPhase >= back ) return ( uPhase - back ) * uPeriod + ( uPhase >= 1.0 ? uRest : 0.0 );
	if ( uPhase >= there ) return ( uPhase - there ) * uPeriod;
	return ( 1.0 - back + uPhase ) * uPeriod + uRestBefore;
}
/** Drops sitting on the glass, one a cell: xy the slope of the water, z how much of the pixel is water. */
vec3 beads( vec2 p, float cell, float share, float salt ) {
	vec2 g = p / cell, id = floor( g );
	vec3 h = hash3( id + salt );
	float life = uSeconds * ( 0.25 + 0.35 * h.z ) + h.x * 7.0, turn = floor( life );
	h = hash3( id + salt + turn * 17.0 );
	if ( h.z > share ) return vec3( 0.0 );
	vec2 d = g - id - ( 0.28 + 0.44 * h.xy );
	d.y *= 0.82;
	float size = 0.12 + 0.16 * h.z / max( share, 0.01 ), r = length( d ) / size;
	float age = fract( life ), there = smoothstep( 0.0, 0.05, age ) * smoothstep( 1.0, 0.7, age );
	return vec3( d / size, 1.0 ) * ( smoothstep( 1.0, 0.8, r ) * there );
}
/** Drops running over the glass: down when slow, up and outwards in the wind of a fast car. */
vec3 runs( vec2 p, float share ) {
	float wind = smoothstep( 8.0, 26.0, uSpeed ), way = mix( -1.0, 1.0, wind );
	vec2 q = p;
	q.x -= sign( p.x ) * wind * p.y * 0.22;
	vec2 g = q / vec2( 0.055, 0.3 ), id = floor( g );
	vec3 h = hash3( vec2( id.x * 3.1, 7.0 ) );
	float run = uSeconds * ( 0.25 + 0.55 * h.x ) * ( 0.6 + wind );
	float y = g.y - way * run + h.y;
	float row = floor( y );
	h = hash3( vec2( id.x, row + 91.0 ) );
	if ( h.z > share ) return vec3( 0.0 );
	float x = fract( g.x ) - 0.5 - ( h.x - 0.5 ) * 0.5 - 0.07 * sin( q.y * 46.0 + h.y * 6.0 );
	float t = way > 0.0 ? 1.0 - fract( y ) : fract( y ); // 0 at the drop, growing along its trail
	vec2 d = vec2( x * 0.055, ( t - 0.12 ) * 0.3 ) / 0.0075;
	float head = smoothstep( 1.0, 0.75, length( d * vec2( 1.0, 0.75 ) ) );
	float trail = smoothstep( 0.45, 0.1, abs( x ) * 5.0 ) * smoothstep( 0.12, 0.16, t ) * smoothstep( 0.85, 0.2, t ) * 0.45;
	return vec3( d, 1.0 ) * head + vec3( x * 14.0, 0.0, 1.0 ) * trail * ( 1.0 - head );
}
void main() {
	float since = min( sinceBlade( vGlass, ${WIPER.pivots[0].toFixed(3)} ), sinceBlade( vGlass, ${WIPER.pivots[1].toFixed(3)} ) );
	float wet = uWater * ( 1.0 - exp( -since * ( 0.35 + 1.5 * uRain ) ) );
	vec3 w = beads( vGlass, 0.019, wet * 0.75, 3.0 );
	vec3 b = beads( vGlass + 0.007, 0.037, wet * 0.6, 51.0 );
	w = b.z > w.z ? b : w;
	vec3 c = runs( vGlass, smoothstep( 0.1, 0.9, wet ) * 0.8 );
	w = c.z > w.z ? c : w;
	// A thin film right behind the blade.
	float film = uWater * exp( -since * 7.0 ) * 0.5;
	if ( w.z + film < 0.01 ) discard;
	float edge = dot( w.xy, w.xy );
	vec3 lit = uLight * ( 0.12 + 0.5 * smoothstep( 0.35, 1.0, w.y ) * w.z );
	if ( uRefract > 0.0 ) {
		// Seen through a drop the world stands on its head and is squeezed together.
		vec2 uv = gl_FragCoord.xy * uScreen.xy;
		vec2 bent = uv + uWhole * ( vec2( 0.0, film * 0.012 * sin( vGlass.y * 260.0 ) ) - w.xy * vec2( 0.055, 0.085 ) * w.z );
		vec3 seen = texture2D( tWorld, clamp( bent, vec2( 0.002 ), uScreen.zw - 0.002 ) ).rgb;
		seen *= 1.0 - 0.45 * smoothstep( 0.3, 1.0, edge ) * w.z;
		gl_FragColor = vec4( seen + lit * w.z * 0.35, max( w.z, film ) );
	} else {
		gl_FragColor = vec4( uLight * ( 0.25 + 0.9 * smoothstep( 0.1, 0.9, w.y ) ), w.z * ( 0.12 + 0.4 * smoothstep( 0.2, 1.0, edge ) ) + film * 0.1 );
	}
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;

export class Windshield {
  readonly clock = new WiperClock();
  private readonly drops: THREE.Mesh;
  private readonly blades: THREE.InstancedMesh;
  private readonly bladeMat: THREE.MeshBasicMaterial;
  private readonly nothing: THREE.DataTexture;
  private readonly uniforms = {
    tWorld: { value: null as THREE.Texture | null }, uScreen: { value: new THREE.Vector4(1, 1, 1, 1) }, uWhole: { value: new THREE.Vector2(1, 1) }, uRefract: { value: 0 },
    uWater: { value: 0 }, uRain: { value: 0 }, uSpeed: { value: 0 }, uSeconds: { value: 0 },
    uPhase: { value: 1 }, uPeriod: { value: 1 }, uRest: { value: 0 }, uRestBefore: { value: 0 }, uLight: { value: new THREE.Vector3() },
  };
  private seconds = 0;
  private drawnAngle = Number.NaN;
  private readonly m = new THREE.Matrix4();
  private readonly turn = new THREE.Matrix4();
  /** From the plane of the glass (x to the driver's side, y up the glass, z out of it) to the car. */
  private readonly plane = new THREE.Matrix4();

  constructor(root: THREE.Object3D) {
    this.nothing = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.nothing.needsUpdate = true;
    this.uniforms.tWorld.value = this.nothing;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    g.setAttribute('onGlass', new THREE.Float32BufferAttribute([0, 0], 2));
    this.drops = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...WORLD, ...this.uniforms }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.drops.renderOrder = 1;
    this.drops.visible = false;
    this.drops.userData.warm = true;
    root.add(this.drops);

    // Arm and rubber of one wiper, lying along -x from the pivot, a little outside the glass.
    const parts = [
      new THREE.BoxGeometry(WIPER.outer * 0.62, 0.011, 0.008).translate(-WIPER.outer * 0.31, 0, 0.028),
      new THREE.BoxGeometry(WIPER.outer - WIPER.inner, 0.014, 0.012).translate(-(WIPER.outer + WIPER.inner) / 2, 0, 0.012),
      new THREE.CylinderGeometry(0.018, 0.018, 0.03, 12).rotateX(Math.PI / 2).translate(0, 0, 0.018),
    ].map((p) => p.toNonIndexed());
    const positions = parts.flatMap((p) => Array.from(p.getAttribute('position').array));
    const blade = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    this.bladeMat = new THREE.MeshBasicMaterial({ color: 0x101114, fog: false });
    this.blades = moving(new THREE.InstancedMesh(blade, this.bladeMat, WIPER.pivots.length));
    this.blades.frustumCulled = false;
    root.add(this.blades);
    this.place(0);
  }

  /** The glass of another car (cabinKit.ts): its mesh with `onGlass`, the middle of its lower edge, the direction up along it, and how wide it is against the usual one: so much bigger the wipers are. */
  /** `lower`: how much further down the glass than usual the wipers lie, m. */
  setGlass(screen: THREE.BufferGeometry, low: THREE.Vector3, up: THREE.Vector3, wide = 1, lower = 0): void {
    this.drops.geometry = screen;
    const side = new THREE.Vector3(1, 0, 0);
    this.plane.makeBasis(side, up, new THREE.Vector3().crossVectors(side, up)).scale(new THREE.Vector3(wide, wide, 1)).setPosition(0, low.y - up.y * lower, low.z - up.z * lower);
    this.place(this.clock.angle);
  }

  /** `dt`: seconds of the world; `light`: the light inside the car. */
  update(dt: number, rain: number, speed: number, light: THREE.Color): void {
    const c = this.clock, u = this.uniforms;
    c.update(dt, rain);
    this.seconds = (this.seconds + dt) % 3600;
    this.drops.visible = c.water > 0.01;
    u.uWater.value = Math.min(1, c.water * 1.25);
    u.uRain.value = rain;
    u.uSpeed.value = Math.abs(speed);
    u.uSeconds.value = this.seconds;
    u.uPhase.value = c.phase;
    u.uPeriod.value = c.period;
    u.uRest.value = Math.min(60, c.rest);
    u.uRestBefore.value = Math.min(60, c.restBefore);
    u.uLight.value.set(light.r, light.g, light.b);
    this.bladeMat.color.copy(light).multiplyScalar(0.05);
    if (c.angle !== this.drawnAngle) this.place(c.angle);
  }

  /** Nothing of it can be seen: the glass is fogged up inside (mist.ts). Ask again after every `update`. */
  hide(on: boolean): void {
    this.blades.visible = !on;
    if (on) this.drops.visible = false;
  }

  /** The picture of the world behind the glass (null: there is none), the share of it in use, and how much bigger the canvas is. */
  setWorld(texture: THREE.Texture | null, used: THREE.Vector2, whole: THREE.Vector2): void {
    const u = this.uniforms;
    u.tWorld.value = texture ?? this.nothing;
    u.uRefract.value = texture ? 1 : 0;
    const image = texture?.image as { width: number; height: number } | undefined;
    if (image) u.uScreen.value.set(1 / image.width, 1 / image.height, used.x, used.y);
    u.uWhole.value.copy(whole);
  }

  private place(angle: number): void {
    this.drawnAngle = angle;
    for (let i = 0; i < WIPER.pivots.length; i++) {
      this.turn.makeRotationZ(-(WIPER.parked + angle)).setPosition(WIPER.pivots[i], WIPER.base, 0);
      this.blades.setMatrixAt(i, this.m.multiplyMatrices(this.plane, this.turn));
    }
    this.blades.instanceMatrix.needsUpdate = true;
  }
}
