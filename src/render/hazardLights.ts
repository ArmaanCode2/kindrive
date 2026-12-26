// The burning indicators of the players' cars (hazard lights): light in the shape of the real lamps (indicators.ts), laid over the
// bodywork and additive on top of it, with a soft glow round it. They fill from the inner to the outer end, hold, and go out at once.
// One mesh for each kind of car, drawn only while a car of that kind has them on and they are lit; the glows go with all others
// (glows.ts). One number says how full they are. No allocation per frame.
import * as THREE from 'three';
import { ORIGIN } from '../vehicle/shapes';
import { MAX_PLAYERS } from '../net/protocol';
import { CAR_IDS, type CarId } from '../vehicle/cars';
import type { Light } from './atmosphere';
import type { Glows } from './glows';
import { hazardFill } from './indicators';
import type { PlayerCarView } from './playerCarView';
import { playerCar, readyLevel } from './playerModels';
import { moving, showInstances } from './uploads';
import { DENT, dented } from './worldShading';

/** How bright the lamps are, by day and at night. More of it, and the glow round bright lights (bloom.ts) hides their shape; less, and at night they are lost beside white headlamps. */
export const BURNS = { day: 8, night: 5 };
/**
 * The same for the glow round each. Close by it is soft and only what the lamp throws about it; from `from` metres on it is all one sees of
 * a lamp and has `farDay` or `farNight` of light, and like that of a brake light it grows with the distance (`grows`, metres, at 140 m): friends 100 m off see each other blink.
 * On Low nothing takes strong light back (no tone mapping after it): there it has `low` of that close by, or it would shine brighter than its lamp.
 */
export const GLOWS = { day: 0.6, night: 1.1, farDay: 6.5, farNight: 4.6, from: 28, grows: 0.75, low: 0.4 };
/** A car that is only half there (a friend with a bad line, a ghost) has so much of them. */
const FADED = 0.4;
/** So much nearer than it is it counts in depth, metres: at least, and more for each metre it is away. Further off a car is drawn simpler, and its bodywork is some millimetres elsewhere. */
export const NEARER = { least: 0.012, grows: 0.004 };
/** The front is broken from here on (as for the lights of police cars): nothing burns there any more. */
const BROKEN = 1;

const VERTEX = /* glsl */`
attribute vec4 lamp; // metres along it, metres off its middle, its length, half its width here
attribute vec4 burns; // from where to where of the filling it comes on, its lights side by side, red
uniform vec2 uFog;
varying vec4 vLamp, vBurns;
varying float vSeen;
void main() {
	vec3 transformed = position;
	${DENT}
	#ifdef USE_INSTANCING_COLOR
	float kdLeft = instanceColor.g * ( position.z > 0.0 ? instanceColor.b : 1.0 );
	#else
	float kdLeft = 1.0;
	#endif
	#ifdef USE_INSTANCING
	vec4 at = instanceMatrix * vec4( transformed, 1.0 );
	vec3 kdOut = mat3( instanceMatrix ) * normal;
	#else
	vec4 at = vec4( transformed, 1.0 );
	vec3 kdOut = normal;
	#endif
	vec3 kdTo = cameraPosition - at.xyz;
	float far = length( kdTo );
	vLamp = lamp;
	vBurns = burns;
	// A lamp shines ahead and to its side, and hardly along its own glass.
	vSeen = kdLeft * ( 0.45 + 0.55 * smoothstep( 0.0, 0.45, dot( kdTo, kdOut ) / far ) ) * ( 1.0 - 0.85 * smoothstep( uFog.x, uFog.y * 1.25, far ) );
	vec4 mv = viewMatrix * at;
	gl_Position = projectionMatrix * mv;
	// In front of the bodywork, but only in depth.
	vec4 nearer = projectionMatrix * vec4( mv.xy, mv.z + min( ${NEARER.least.toFixed(4)} + ${NEARER.grows.toFixed(4)} * far, 0.4 * far ), 1.0 );
	gl_Position.z = nearer.z / nearer.w * gl_Position.w;
	if ( kdLeft < 0.01 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
}`;
const FRAGMENT = /* glsl */`
uniform vec3 uBurning; // how full they are, how bright, and how much a bowl of light covers what is under it
varying vec4 vLamp, vBurns;
varying float vSeen;
void main() {
	float along = vLamp.x / max( vLamp.z, 1e-4 ), wide = max( vLamp.w, 1e-4 ), off = min( abs( vLamp.y ) / wide, 1.0 );
	float cell = along * vBurns.z, many = step( 1.5, vBurns.z ), step_ = fwidth( cell );
	// Several lights come on one after the other; one alone fills evenly.
	float when = mix( vBurns.x, vBurns.y, mix( along, ( floor( cell ) + 0.5 ) / max( vBurns.z, 1.0 ), many ) );
	float lit = clamp( ( uBurning.x * 1.12 - when ) / 0.12, 0.0, 1.0 );
	// Soft toward the rim of the glass.
	float rim = min( vLamp.w - abs( vLamp.y ), min( vLamp.x, vLamp.z - vLamp.x ) ), shape = smoothstep( 0.0, clamp( 0.45 * wide, 0.0015, 0.007 ), rim );
	// The light itself: a line along the middle, a bulb, or a row of small ones.
	float line = 1.0 - off * off, from = abs( fract( cell ) - 0.5 ) * 2.0;
	vec2 bulb = vec2( ( along - 0.5 ) * vLamp.z, vLamp.y );
	float core = vBurns.z < 0.5 ? line : many > 0.5 ? line * mix( smoothstep( 1.0, 0.25, from ), 0.55, smoothstep( 0.3, 0.8, step_ ) ) : exp( - dot( bulb, bulb ) * 1500.0 );
	float k = shape * lit * vSeen;
	// It covers what is under it, dark glass or a white lamp that turns orange, but for the shape of a bowl with a bulb in it, and shines over it.
	float cover = vBurns.z > 0.5 && many < 0.5 ? uBurning.z : 0.95;
	#ifdef TONE_MAPPING
	// Straight to the screen (Low): its colours there. As light, a strong orange would be yellow or white with nothing to glow round it.
	vec3 deep = mix( vec3( 1.0, 0.55, 0.02 ), vec3( 1.0, 0.07, 0.05 ), vBurns.w ), hot = mix( vec3( 1.0, 0.88, 0.45 ), vec3( 1.0, 0.45, 0.36 ), vBurns.w );
	gl_FragColor = vec4( mix( deep, hot, core ) * k, max( cover, 0.9 ) * k );
	#else
	vec3 deep = mix( vec3( 1.0, 0.18, 0.003 ), vec3( 1.0, 0.018, 0.012 ), vBurns.w ), hot = mix( vec3( 1.0, 0.5, 0.1 ), vec3( 1.0, 0.16, 0.1 ), vBurns.w );
	gl_FragColor = vec4( mix( deep, hot, core * core * ( vBurns.z < 0.5 ? 0.45 : 0.8 ) ) * ( uBurning.y * ( 0.4 + 1.1 * core ) * k ), cover * k );
	#endif
}`;

/** How dark it is, by how much the cars' own lights matter, 0..1. */
export type Night = Pick<Light, 'carLights'>;
/** How far the front of a car is pushed in, 0..1, and whether it is only half there. */
export type Shown = Pick<PlayerCarView, 'dentIn' | 'isFaded'>;

export class HazardLights {
  /** One per kind of car, in the order of CAR_IDS. */
  private readonly meshes: THREE.InstancedMesh[];
  private readonly counts = CAR_IDS.map(() => 0);
  /** (Vectors, not plain numbers: writing a number into a uniform makes a new one every time. And written field by field: numbers handed to `set` may be made anew, too.) */
  private readonly uniforms = { uBurning: { value: new THREE.Vector3(0, 1, 0.65) }, uFog: { value: new THREE.Vector2(1, 1000) } };
  private level = 2;
  private night = 0;
  private readonly low = new THREE.Matrix4().makeTranslation(0, -ORIGIN, 0);
  private readonly at = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly tint = new THREE.Color();

  constructor(private readonly scene: THREE.Scene) {
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: this.uniforms, defines: { FLAT_SHADED: '' }, // (it has a light of its own: a dent need not turn it)
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.meshes = CAR_IDS.map((id) => {
      const im = new THREE.InstancedMesh(playerCar(id).indicators.mesh, material, MAX_PLAYERS);
      im.setColorAt(0, this.tint.setRGB(0, 1, 1));
      im.count = 0;
      im.visible = im.frustumCulled = im.castShadow = im.receiveShadow = false;
      im.renderOrder = 9; // after the glass of the cars, and after the glows (8): that of a white headlamp would lie over an orange light in it
      scene.add(moving(im));
      return im;
    });
  }

  /** In the detail of the quality level (0 High to 2 Low), as far as it is here. */
  setDetail(level: number): void {
    this.level = level;
    for (let i = 0; i < this.meshes.length; i++) this.meshes[i].geometry = playerCar(CAR_IDS[i], readyLevel(CAR_IDS[i], level)).indicators.mesh;
  }

  /** A new picture, at this time (ms). (Things are handed over here, not numbers that were just worked out: those would be made anew for every call.) */
  begin(nowMs: number, light: Night): void {
    const burning = this.uniforms.uBurning.value, night = light.carLights;
    this.counts.fill(0);
    burning.x = hazardFill(nowMs);
    burning.y = BURNS.day + (BURNS.night - BURNS.day) * night;
    burning.z = 0.65 + 0.2 * night;
    this.night = night;
  }

  /** A car with them on. `car`: its body's origin; `view`: how it is drawn; `eye`: the camera. */
  add(kind: number, car: THREE.Matrix4, view: Shown, glows: Glows, eye: THREE.Vector3): void {
    const im = this.meshes[kind], n = this.counts[kind], fill = this.uniforms.uBurning.value.x;
    if (fill <= 0 || n >= MAX_PLAYERS) return;
    const dent = view.dentIn, front = dent < BROKEN ? 1 : 0, left = view.isFaded ? FADED : 1, at = this.at.multiplyMatrices(car, this.low);
    this.counts[kind]++;
    im.setMatrixAt(n, at);
    im.setColorAt(n, this.tint.setRGB(dented(0, dent), left, front));
    const all = playerCar(CAR_IDS[kind] as CarId, readyLevel(CAR_IDS[kind], this.level)).indicators.glows, e = at.elements, p = this.p;
    for (let i = 0; i < all.length; i++) {
      const g = all[i], lit = Math.min(1, Math.max(0, (fill - g.on[0]) / (g.on[1] - g.on[0]))), k = lit / 2;
      if (lit <= 0 || (g.ahead && front === 0)) continue;
      p.set(g.from[0] + (g.to[0] - g.from[0]) * k, g.from[1] + (g.to[1] - g.from[1]) * k, g.from[2] + (g.to[2] - g.from[2]) * k + (g.ahead ? 0.02 - 0.4 * dent : -0.02)).applyMatrix4(at);
      // Close by only what the lamp throws about it; far off all of its light.
      const far = p.distanceTo(eye), away = Math.min(1, (far * far) / (GLOWS.from * GLOWS.from)), power = left * (0.35 + 0.65 * lit) * (1 - away) * (this.level === 2 ? GLOWS.low : 1) * (GLOWS.day + (GLOWS.night - GLOWS.day) * this.night) + left * lit * away * (GLOWS.farDay + (GLOWS.farNight - GLOWS.farDay) * this.night);
      const way = g.ahead ? 1 : -1, out = 0.5 * Math.sign(g.to[0]);
      glows.add(p.x, p.y, p.z, 0.3 + 0.14 * lit + GLOWS.grows * Math.min(1, far / 140), power, power * (g.red ? 0.03 : 0.3), power * 0.015, way * e[8] + out * e[0], way * e[10] + out * e[2], 0, true);
    }
  }

  end(): void {
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog) { this.uniforms.uFog.value.x = fog.near; this.uniforms.uFog.value.y = fog.far; }
    for (let i = 0; i < this.meshes.length; i++) showInstances(this.meshes[i], this.counts[i]);
  }
}
