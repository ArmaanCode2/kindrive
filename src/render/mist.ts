// Co-pilot (game/copilot.ts): the windows of whoever drives are fogged up, and so are the mirrors. Only the driver's own page draws it;
// the car's inside stays sharp. A file of its own: it comes when the mode is picked.
// - The world is a finished picture before the inside is drawn over it (cockpit.ts). The fog lies between the two: wherever nothing of
//   the car is nearer, so it is in every window of every car. Two sheets beside the doors hide the mirrors' housings out there.
// - What still comes through is that picture, shrunk until only a few rows of it are left: light and dark, no road and no cars.
//   On Mid and High it is there already; on Low it is copied from the canvas (into a target the world would need other shaders).
// - The drops sit on the glass, not on the screen: their place follows from where in the car one looks.
// - A peek wipes the windscreen before the driver; it fogs up again.
// No allocation per frame.
import * as THREE from 'three';
import { PEEK_MS } from '../game/copilot';
import type { Cockpit } from './cockpit';
import { FULLSCREEN_VERTEX, fullscreenTriangle } from './fullscreen';
import { INSIDE } from './interior';
import { WORLD } from './worldShading';

export type MistKind = 'normal' | 'thin' | 'thick';
/** How much of the light outside comes through, and how many rows of it are left at least. */
const THROUGH: Readonly<Record<MistKind, readonly [share: number, rows: number]>> = { normal: [0.3, 4], thin: [0.62, 26], thick: [0, 4] };
/** The windows fog up and clear in so long, s; the hand needs so long for one wipe, and the glass to fog up again after it, ms. */
const FOGS_IN = 0.4, CLEARS_IN = 0.8, WIPE_MS = 170, BACK_MS = 420;

/** A wipe that began `ms` ago: how far the hand has come, 0..1 (0 again when all is as it was). */
export const handAt = (ms: number): number => (ms >= 0 && ms < PEEK_MS ? Math.min(1, ms / WIPE_MS) : 0);
/** And how far the glass has fogged up again, 0..1. */
export const backAt = (ms: number): number => Math.min(1, Math.max(0, (ms - (PEEK_MS - BACK_MS)) / BACK_MS));

/** A quarter of the size, every pixel counted once; its smaller steps are its mipmaps. */
const SHRINK = /* glsl */`
uniform sampler2D tFrom;
uniform vec2 uUsed, uTexel;
varying vec2 vUv;
vec3 tap( float x, float y ) { return min( texture2D( tFrom, min( vUv * uUsed + uTexel * vec2( x, y ), uUsed - uTexel ) ).rgb, vec3( 3.0 ) ); }
void main() { gl_FragColor = vec4( 0.25 * ( tap( -1.0, -1.0 ) + tap( 1.0, -1.0 ) + tap( -1.0, 1.0 ) + tap( 1.0, 1.0 ) ), 1.0 ); }`;

/** `wall` 0: a corner of the picture; -1 and 1: a sheet beside the doors, y and z 0..1 along it. */
const VERTEX = /* glsl */`
#ifdef MIRROR
void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }
#else
uniform vec4 uDoor, uRoof;
attribute float wall;
void main() {
	// (It leans in like the glass: the housings begin right behind that.)
	vec3 sheet = vec3( wall * mix( uDoor.y - 0.015, uRoof.y + 0.1, position.y ), mix( uDoor.x, uRoof.x, position.y ), mix( uRoof.z - 0.9, uRoof.w + 1.4, position.z ) );
	gl_Position = wall == 0.0 ? vec4( position.xy, 1.0, 1.0 ) : projectionMatrix * modelViewMatrix * vec4( sheet, 1.0 );
}
#endif`;

const FRAGMENT = /* glsl */`
uniform sampler2D tSoft, kdNoise;
uniform vec4 uView; // 1 / size of the picture; half its width and height at 1 m
uniform mat3 uInCar;
uniform vec3 uInside;
uniform vec4 uMist; // how far it has come, how much light comes through, the step of tSoft, how far the hand has wiped
uniform float uBack;
#define TURN 6.2831853
/** The picture so small, without seeing its pixels (a cubic spline from four samples). */
vec3 soft( vec2 at, float level ) {
	vec2 size = vec2( textureSize( tSoft, int( level ) ) ), p = at * size - 0.5, i = floor( p ), f = p - i, g = 1.0 - f;
	vec2 a = g * g * g / 6.0, b = ( 4.0 - 6.0 * f * f + 3.0 * f * f * f ) / 6.0, d = f * f * f / 6.0, c = 1.0 - a - b - d, l = a + b, r = c + d;
	vec2 lo = ( i - 0.5 + b / l ) / size, hi = ( i + 1.5 + d / r ) / size;
	return l.y * ( l.x * textureLod( tSoft, lo, level ).rgb + r.x * textureLod( tSoft, vec2( hi.x, lo.y ), level ).rgb )
		+ r.y * ( l.x * textureLod( tSoft, vec2( lo.x, hi.y ), level ).rgb + r.x * textureLod( tSoft, hi, level ).rgb );
}
void main() {
	vec2 at = gl_FragCoord.xy * uView.xy;
	vec3 way = uInCar * vec3( ( at * 2.0 - 1.0 ) * uView.zw, -1.0 );
	vec2 p = vec2( atan( way.x, way.z ), way.y / length( way.xz ) ); // (left of straight ahead, over it)
	vec4 broad = textureLod( kdNoise, p * ( 2.0 / TURN ) + 0.17, 0.0 ), fine = textureLod( kdNoise, p * ( 14.0 / TURN ), 0.0 );
	// Here and there a drop has run down: a narrow trail with less water on it.
	float column = p.x * ( 40.0 / TURN ), k = fract( column ) - 0.5 + 0.22 * ( fine.g - 0.5 );
	vec4 dice = textureLod( kdNoise, vec2( ( floor( column ) + 0.5 ) * 0.137, 0.43 ), 0.0 );
	float trail = step( 0.62, dice.a ) * smoothstep( 0.13, 0.05, abs( k ) ) * smoothstep( 0.0, 0.03, p.y - 0.42 + 0.9 * dice.b );
	float water = ( 0.82 + 0.36 * fine.b ) * ( 0.66 + 0.68 * broad.r ) * ( 1.0 - 0.24 * trail );
	gl_FragColor = vec4( uInside * vec3( 0.3, 0.32, 0.34 ) * water, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	// (On Low the picture has its screen colours already: so it is mixed in after that.)
	gl_FragColor.rgb = mix( gl_FragColor.rgb, min( soft( at, uMist.z ), vec3( 0.8 ) ) * ( 0.9 + 0.2 * fine.b ), uMist.y );
	#ifndef MIRROR
	// It comes from the thick places outward.
	float there = smoothstep( 0.0, 0.35, uMist.x * 1.35 - 0.7 * ( 1.0 - broad.g ) - 0.3 * ( 1.0 - uMist.x ) );
	if ( uMist.w > 0.0 ) {
		// The hand goes from the middle of the car to the door, in a bow; its edge is ragged, and it leaves a little behind.
		vec2 q = ( p - vec2( -0.06, 0.02 + 0.05 * cos( p.x * 2.6 ) ) ) / vec2( 0.68, 0.3 );
		float open = smoothstep( 1.06, 0.9, pow( max( 1e-6, abs( q.x * q.x * q.x ) + abs( q.y * q.y * q.y ) ), 0.3333 ) + 0.16 * ( fine.g - 0.5 ) );
		open *= smoothstep( 0.0, 0.2, uMist.w * 1.25 - 0.05 - ( q.x * 0.5 + 0.5 ) );
		open *= 0.95 - 0.12 * smoothstep( 0.5, 0.8, textureLod( kdNoise, vec2( p.x * 0.12, ( p.y - 0.05 * cos( p.x * 2.6 ) ) * 1.9 ), 0.0 ).g );
		there *= 1.0 - open * ( 1.0 - smoothstep( 0.0, 0.5, uBack * 1.5 - 0.6 * ( 1.0 - broad.g ) + 0.1 * uBack ) );
	}
	gl_FragColor.a = there;
	#endif
}`;

/** The whole picture, and the two sheets beside the doors. */
function windows(): THREE.BufferGeometry {
  const p = [-1, -1, 0, 3, -1, 0, -1, 3, 0], wall = [0, 0, 0];
  for (const side of [-1, 1]) for (const [y, z] of [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]]) { p.push(0, y, z); wall.push(side); }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('wall', new THREE.Float32BufferAttribute(wall, 1));
}

interface World { readonly worldTexture: THREE.Texture | null; readonly used: THREE.Vector2 }

export class Mist {
  /** How far the windows are fogged up, 0..1. */
  amount = 0;
  /** Nothing was drawn with it yet: the graphics driver finishes a shader when it is drawn with for the first time (rehearse). */
  fresh = true;
  private kind: MistKind = 'normal';
  private last = Number.NaN;
  private wipedSince = Number.NaN;
  private readonly glass: THREE.Mesh;
  private readonly mirror: THREE.ShaderMaterial;
  private readonly uniforms = {
    tSoft: { value: null as THREE.Texture | null }, kdNoise: WORLD.kdNoise, uInside: INSIDE.uInside, uDoor: INSIDE.uDoor, uRoof: INSIDE.uRoof,
    uView: { value: new THREE.Vector4(1, 1, 1, 1) }, uInCar: { value: new THREE.Matrix3() }, uMist: { value: new THREE.Vector4() }, uBack: { value: 0 },
  };
  private readonly shrink = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX, fragmentShader: SHRINK, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    uniforms: { tFrom: { value: null as THREE.Texture | null }, uUsed: { value: new THREE.Vector2(1, 1) }, uTexel: { value: new THREE.Vector2() } },
  });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private small: THREE.WebGLRenderTarget | null = null;
  /** Low: what is on the canvas. */
  private canvas: THREE.FramebufferTexture | null = null;
  private readonly whole = new THREE.Vector2(1, 1);
  private readonly turn = new THREE.Quaternion();
  private readonly turned = new THREE.Matrix4();

  constructor(private readonly cockpit: Cockpit) {
    const make = (mirror: boolean) => new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: this.uniforms, defines: mirror ? { MIRROR: '' } : {}, transparent: !mirror, depthWrite: mirror, side: THREE.DoubleSide, forceSinglePass: true });
    this.glass = new THREE.Mesh(windows(), make(false));
    this.glass.renderOrder = -5; // (before cracks and all else that can be seen through)
    this.glass.frustumCulled = false;
    this.mirror = make(true);
    // (Never seen: with it the mirrors' shader is made together with the others. Without normals, as their panes are: with them it is another shader to three.js.)
    const unseen = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01).deleteAttribute('normal'), this.mirror);
    for (const m of [this.glass, unseen]) { m.visible = false; m.userData.warm = true; cockpit.root.add(m); }
    const all = new THREE.Mesh(fullscreenTriangle(), this.shrink);
    all.frustumCulled = false;
    this.scene.add(all);
  }

  /** The shader that shrinks the picture (it is in no scene that the game makes ready). */
  async ready(renderer: THREE.WebGLRenderer): Promise<void> {
    const target = new THREE.WebGLRenderTarget(4, 4), before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    const made = renderer.compileAsync(this.scene, this.camera);
    renderer.setRenderTarget(before);
    try { await made; } finally { target.dispose(); }
  }

  /**
   * All of it once while nobody sees it, or the first picture of the countdown with fog in it stands still for as long as the
   * driver needs. `draw` lays the fog and draws the inside, into what it is really drawn into; the world comes over it at once.
   */
  rehearse(draw: () => void): void {
    this.fresh = false;
    if (this.amount > 0) return; // (it is needed now)
    this.amount = 1;
    draw();
    this.amount = 0;
    this.off();
  }

  /** Nothing outside can be made out: no mirror has to be drawn. */
  get full(): boolean { return this.amount >= 1; }

  /** The driver wipes the glass before their eyes. */
  wipe(now: number): void { this.wipedSince = now; }

  /** Every frame: whether the glass is to be fogged up now. */
  update(on: boolean, kind: MistKind, now: number): void {
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000)) || 0;
    this.last = now;
    this.kind = kind;
    this.amount = on ? Math.min(1, this.amount + dt / FOGS_IN) : Math.max(0, this.amount - dt / CLEARS_IN);
    if (!on) this.wipedSince = Number.NaN;
    if (this.amount === 0 && this.glass.visible) this.off(); // (lay is only called from the driver's seat)
  }

  /** Clear windows, the mirrors and the rain on the glass as before, and its memory given back. */
  private off(): void {
    this.glass.visible = false;
    for (const m of this.cockpit.mirrorSurfaces) m.material = this.cockpit.mirrorMat;
    this.cockpit.rainGlass.hide(false);
    this.release();
  }

  /** The world is drawn and the inside is next: shrink it, and lay the fog into the windows. `carRot`: how the car stands, `view`: the camera in it. */
  lay(renderer: THREE.WebGLRenderer, world: World, view: THREE.PerspectiveCamera, carRot: THREE.Quaternion): void {
    const on = this.amount > 0, u = this.uniforms;
    if (!on) return;
    if (!this.glass.visible) {
      this.glass.visible = true;
      for (const m of this.cockpit.mirrorSurfaces) m.material = this.mirror;
    }
    this.cockpit.rainGlass.hide(true); // (drops bend the sharp picture, and the wipers are outside)
    const canvas = renderer.domElement, from = world.worldTexture ?? this.copy(renderer, canvas.width, canvas.height), used = world.worldTexture ? world.used : this.whole;
    const { width, height } = from.image as { width: number; height: number }, w = Math.max(2, canvas.width >> 2), h = Math.max(2, canvas.height >> 2), hdr = world.worldTexture !== null;
    if (!this.small || this.small.width !== w || this.small.height !== h || (this.small.texture.type !== THREE.UnsignedByteType) !== hdr) {
      this.small?.dispose();
      this.small = new THREE.WebGLRenderTarget(w, h, {
        format: hdr ? THREE.RGBFormat : THREE.RGBAFormat, type: hdr ? THREE.UnsignedInt101111Type : THREE.UnsignedByteType,
        minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false,
      });
      u.tSoft.value = this.small.texture;
    }
    const s = this.shrink.uniforms, before = renderer.getRenderTarget(), autoClear = renderer.autoClear;
    s.tFrom.value = from;
    s.uUsed.value.copy(used);
    s.uTexel.value.set(1 / width, 1 / height);
    renderer.autoClear = false;
    renderer.setRenderTarget(this.small);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(before);
    renderer.autoClear = autoClear;
    const high = Math.tan((view.fov * Math.PI) / 360), [share, rows] = THROUGH[this.kind], wiped = this.last - this.wipedSince;
    u.uView.value.set(1 / (width * used.x), 1 / (height * used.y), high * view.aspect, high);
    u.uInCar.value.setFromMatrix4(this.turned.makeRotationFromQuaternion(this.turn.copy(carRot).invert().multiply(view.quaternion)));
    u.uMist.value.set(this.amount, share, Math.max(0, Math.floor(Math.log2(h / rows))), handAt(wiped));
    u.uBack.value = backAt(wiped) || 0; // (NaN: nobody has wiped)
  }

  /** Low: the world as it stands on the canvas. */
  private copy(renderer: THREE.WebGLRenderer, width: number, height: number): THREE.Texture {
    if (!this.canvas || this.canvas.image.width !== width || this.canvas.image.height !== height) {
      this.canvas?.dispose();
      this.canvas = new THREE.FramebufferTexture(width, height);
      this.canvas.minFilter = this.canvas.magFilter = THREE.LinearFilter;
    }
    renderer.copyFramebufferToTexture(this.canvas);
    return this.canvas;
  }

  /** Gives the memory back; the next fog takes it again. */
  private release(): void {
    this.small?.dispose();
    this.canvas?.dispose();
    this.small = this.canvas = null;
    this.uniforms.tSoft.value = null;
  }
}
