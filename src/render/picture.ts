// From the scene to the screen (P7). On Mid and High the world is drawn into an HDR target with anti-aliasing, the
// cockpit into a second one that starts with the finished world as its background (three.js drops the anti-aliased
// buffer after every pass, so one target cannot take both; the raindrops on the windshield bend that background), and
// one last pass puts the result on the canvas: glow, sun shafts, tone curve, vignette. Low draws straight to the canvas.
//
// Both ways use the same tone curve (tone.ts).
// Material shaders apply it when they draw to the canvas; into a target they write plain light and the last pass applies it.
//
// The targets are allocated once per window size and quality level, as big as the scene is drawn then (the browser smooths
// and copies the whole of them for every picture, used or not). A smaller render scale only uses less of them (the
// viewport), so the governor's small steps cost nothing; the first larger one takes new ones, for the whole canvas.
import * as THREE from 'three';
import { Bloom } from './bloom';
import type { DepthOfField } from './depthOfField';
import { DepthShade } from './depthShade';
import { FULLSCREEN_VERTEX, fullscreenTriangle, SPEED_BLUR } from './fullscreen';
import { Shafts } from './shafts';
import { SOFT_LEVELS, SoftFocus } from './softFocus';
import './tone';
import { WORLD } from './worldShading';

/** What a quality level asks of the picture. */
export interface PictureOptions {
  /** Draw into HDR targets (Mid, High); false: straight to the canvas (Low). */
  hdr: boolean;
  /** Anti-aliasing samples per pixel (0: none). */
  samples: number;
  /** Glow around bright lights. */
  bloom: boolean;
  /** Shade in corners, worked out from the depth of the picture (depthShade.ts). */
  depthShade: boolean;
}

export interface PictureSize {
  /** Canvas size in pixels. */
  width: number;
  height: number;
  /** Share of it the scene is drawn at, 0..1. */
  scale: number;
}

const FINAL_FRAGMENT = /* glsl */`
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform sampler2D tShafts;
uniform vec2 uUsed;
uniform vec2 uTexel;
uniform float uBloom;
uniform float uShafts;
uniform float uSharpen;
uniform float uVignette;
varying vec2 vUv;
#include <common>
#include <dithering_pars_fragment>
${SPEED_BLUR}
#ifdef MOOD
uniform sampler2D tSoft[ ${SOFT_LEVELS} ];
uniform vec4 uMood;
uniform vec2 uPixel; // of the canvas
/** A small picture enlarged without seeing its pixels. */
vec3 kdSoft( sampler2D t, float size ) {
	vec2 d = size * uPixel * 0.75;
	return 0.25 * ( texture2D( t, vUv + d ).rgb + texture2D( t, vUv - d ).rgb + texture2D( t, vUv + vec2( d.x, - d.y ) ).rgb + texture2D( t, vUv + vec2( - d.x, d.y ) ).rgb );
}
#endif
void main() {
	vec2 limit = uUsed - uTexel * 0.5;
	vec2 uv = min( vUv * uUsed, limit );
	vec3 c = uBlur.z > 0.0 ? kdRushing( tScene, vUv, uUsed, limit ) : texture2D( tScene, uv ).rgb;
	if ( uSharpen > 0.0 ) {
	// Drawn smaller than the canvas: take back some of the softness of the enlargement.
	vec3 blur = ( texture2D( tScene, min( uv + vec2( uTexel.x, 0.0 ), limit ) ).rgb + texture2D( tScene, uv - vec2( uTexel.x, 0.0 ) ).rgb
		+ texture2D( tScene, min( uv + vec2( 0.0, uTexel.y ), limit ) ).rgb + texture2D( tScene, uv - vec2( 0.0, uTexel.y ) ).rgb ) * 0.25;
	c = max( c + ( c - blur ) * uSharpen, vec3( 0.0 ) );
	}
	#ifdef MOOD
	// Out of focus (softFocus.ts): between two of the smaller pictures.
	if ( uMood.x > 0.0 ) {
		if ( uMood.x < 1.0 ) c = mix( c, kdSoft( tSoft[ 0 ], 2.0 ), uMood.x );
		else if ( uMood.x < 2.0 ) c = mix( kdSoft( tSoft[ 0 ], 2.0 ), kdSoft( tSoft[ 1 ], 4.0 ), uMood.x - 1.0 );
		else if ( uMood.x < 3.0 ) c = mix( kdSoft( tSoft[ 1 ], 4.0 ), kdSoft( tSoft[ 2 ], 8.0 ), uMood.x - 2.0 );
		else c = mix( kdSoft( tSoft[ 2 ], 8.0 ), kdSoft( tSoft[ 3 ], 16.0 ), min( uMood.x - 3.0, 1.0 ) );
	}
	#endif
	#ifdef BLOOM
	c += texture2D( tBloom, vUv ).rgb * uBloom;
	if ( uShafts > 0.0 ) c += texture2D( tShafts, vUv ).rgb * uShafts;
	#endif
	vec2 d = vUv - 0.5;
	c *= 1.0 - uVignette * smoothstep( 0.15, 0.85, dot( d, d ) * 2.0 );
	#ifdef MOOD
	// Paler and darker, the corners most of all.
	if ( uMood.y != 1.0 || uMood.z > 0.0 ) c = max( vec3( 0.0 ), mix( vec3( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ), c, uMood.y ) ) * mix( vec3( 1.0 ), vec3( 1.13, 1.01, 0.8 ), uMood.w ) * ( 1.0 - uMood.z * ( 0.16 + 0.6 * smoothstep( 0.05, 0.75, dot( d, d ) * 2.0 ) ) );
	#endif
	gl_FragColor = vec4( c, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	gl_FragColor.rgb += ( rand( gl_FragCoord.xy ) - 0.5 ) / 255.0; // no bands in the sky
}`;

/** Whether this browser can draw into pictures with more than 8 bits a colour. */
export const canDrawHdr = (renderer: THREE.WebGLRenderer): boolean => renderer.extensions.has('EXT_color_buffer_float');

export class Picture {
  /** Strength of the glow and the darker corners; the light of the moment sets them (environment.ts). */
  bloomStrength = 0.6;
  vignette = 0.25;
  /** Streaks of speed (fullscreen.ts): the point one drives at, 0..1, and their length. From inside the car the cockpit draws them, so that it stays sharp. */
  readonly rush = new THREE.Vector3(0.5, 0.55, 0);
  /** Where the sun stands on the screen, 0..1, and how strong its shafts are (0: not worked out). They belong to the glow. */
  readonly sun = new THREE.Vector3(0.5, 0.5, 0);
  /** The finish (finishShow.ts): how far out of focus 0..1, how much colour 1..0, how dark 0..1, how golden 0..1. On Low, which has no last pass, the page does it (finishScreen.ts). */
  readonly mood = new THREE.Vector4(0, 1, 0, 0);
  /** What is in focus where nobody drives (focus.ts): the nearest and the farthest that is sharp, m, and the largest circle of what is not, as a share of the picture's height (0: all is sharp). */
  readonly focus = new THREE.Vector3(1, 1, 0);
  private field: DepthOfField | null = null;
  /** Near and far of the camera the world was drawn with. */
  private readonly planes = new THREE.Vector3(0.5, 600, 0);
  private world: THREE.WebGLRenderTarget | null = null;
  private cabin: THREE.WebGLRenderTarget | null = null;
  private options: PictureOptions = { hdr: false, samples: 0, bloom: false, depthShade: false };
  /** How strong the shade from the depth is in the light of the moment, 0..1 (depthShade.ts); 0: not drawn. */
  shade = 0;
  private size: PictureSize = { width: 1, height: 1, scale: 1 };
  private readonly bloom: Bloom;
  private readonly shafts: Shafts;
  /** How far the sun is up, 0..1, for its flare in the lens. */
  sunUp = 1;
  private readonly soft: SoftFocus;
  private readonly depthShade: DepthShade;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly material: THREE.ShaderMaterial;
  /** The same with the mood of a finish in it: a shader of its own, since a graphics card may do part of that work even where a number says that there is none. */
  private readonly moody: THREE.ShaderMaterial;
  private readonly last: THREE.Mesh;
  private readonly cut = new THREE.Vector4();
  /** HDR colour can be drawn into at all in this browser. */
  private readonly supported: boolean;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    renderer.toneMapping = THREE.CustomToneMapping;
    this.supported = canDrawHdr(renderer);
    this.material = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERTEX, fragmentShader: FINAL_FRAGMENT, depthTest: false, depthWrite: false,
      uniforms: {
        tScene: { value: null }, tBloom: { value: null }, tShafts: { value: null }, uShafts: { value: 0 }, uUsed: { value: new THREE.Vector2(1, 1) }, uTexel: { value: new THREE.Vector2() },
        uBloom: { value: 0 }, uSharpen: { value: 0 }, uVignette: { value: 0 }, uBlur: { value: new THREE.Vector4() },
        tSoft: { value: [] as (THREE.Texture | null)[] }, uMood: { value: new THREE.Vector4(0, 1, 0, 0) }, kdPale: WORLD.kdPale, uPixel: { value: new THREE.Vector2() },
      },
    });
    this.moody = new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERTEX, fragmentShader: FINAL_FRAGMENT, depthTest: false, depthWrite: false, uniforms: this.material.uniforms, defines: { MOOD: '' } });
    this.last = new THREE.Mesh(fullscreenTriangle(), this.material);
    this.last.frustumCulled = false;
    this.scene.add(this.last);
    this.bloom = new Bloom(renderer);
    this.shafts = new Shafts(renderer);
    this.soft = new SoftFocus(renderer);
    this.depthShade = new DepthShade(renderer);
    this.material.uniforms.tSoft.value = Array.from({ length: SOFT_LEVELS }, () => null);
  }

  get hdr(): boolean {
    return this.options.hdr;
  }

  /** The finished world, for the cockpit's background and the drops on its windshield (null: drawn on the canvas). */
  get worldTexture(): THREE.Texture | null {
    return this.world ? this.world.texture : null;
  }

  /** Share of the targets in use, for shaders that read `worldTexture` by screen position. */
  readonly used = new THREE.Vector2(1, 1);
  /** The canvas's size as a share of the targets': what is measured in whole canvases (how far a drop on the glass bends the world) is this much more of them. */
  readonly whole = new THREE.Vector2(1, 1);

  /** Pixels the scene is drawn in, across and up. */
  pixels(out: THREE.Vector2): THREE.Vector2 { return this.drawn(out); }

  /** Pixel rows the scene is drawn at. */
  get rows(): number {
    return this.size.height * this.size.scale;
  }

  setOptions(o: PictureOptions): void {
    const next = { ...o, hdr: o.hdr && this.supported }, was = this.options;
    if (next.hdr === was.hdr && next.samples === was.samples && next.bloom === was.bloom && next.depthShade === was.depthShade) return;
    const realloc = next.hdr !== was.hdr || next.samples !== was.samples;
    this.options = next;
    for (const m of [this.material, this.moody]) {
      const d = m.defines as Record<string, string>;
      if (next.bloom) d.BLOOM = ''; else delete d.BLOOM;
      m.needsUpdate = true;
    }
    if (realloc) this.release();
    else {
      if (!next.bloom) { this.bloom.release(); this.shafts.release(); }
      if (!next.depthShade) this.depthShade.release();
    }
    this.allocate();
  }

  /** The canvas has this size now; the scene covers `scale` of it. */
  setSize(size: PictureSize): void {
    const resized = size.width !== this.size.width || size.height !== this.size.height;
    this.size = { ...size };
    if (resized) this.release();
    const { x: w, y: h } = this.drawn(this.cutTo);
    if (this.world && (this.world.width < w || this.world.height < h)) { this.drop(); this.full = true; }
    this.allocate();
    const width = this.world?.width ?? size.width, height = this.world?.height ?? size.height;
    this.used.set(w / width, h / height);
    this.whole.set(size.width / width, size.height / height);
    for (const t of [this.world, this.cabin]) {
      if (!t) continue;
      t.viewport.set(0, 0, w, h);
      t.scissor.set(0, 0, w, h);
      t.scissorTest = w < width || h < height;
    }
    this.material.uniforms.uSharpen.value = size.scale < 0.98 ? Math.min(0.5, (1 - size.scale) * 1.4) : 0;
    this.material.uniforms.uTexel.value.set(1 / width, 1 / height);
    this.material.uniforms.uPixel.value.set(1 / size.width, 1 / size.height);
  }

  /** How many pixels of the scene are drawn. */
  private drawn(out: THREE.Vector2): THREE.Vector2 {
    const { width, height, scale } = this.size;
    return out.set(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  }
  private readonly cutTo = new THREE.Vector2();
  /** The render scale has risen: the targets have room for all of the canvas. */
  private full = false;

  /** Draw once, at load, what only some frames need: compiled in the middle of a drive the sun's shafts would hold up a frame. */
  warm(): void {
    if (!this.world) return;
    const before = this.renderer.getRenderTarget();
    this.soft.render(this.world.texture, this.used, this.size.width, this.size.height, SOFT_LEVELS);
    this.soft.release(); // (its shader stays)
    if (this.options.depthShade) this.depthShade.warm(this.world, this.used); // (a night run asks for it at dawn)
    // The last pass of a finish, on one pixel of the canvas.
    const r = this.renderer, tested = r.getScissorTest();
    r.setRenderTarget(null);
    r.getScissor(this.cut); r.setScissor(0, 0, 1, 1); r.setScissorTest(true);
    this.last.material = this.moody;
    r.render(this.scene, this.camera);
    this.last.material = this.material;
    r.setScissor(this.cut); r.setScissorTest(tested);
    this.renderer.setRenderTarget(before);
    if (!this.options.bloom) return;
    this.shafts.render(this.world.texture, this.used, new THREE.Vector3(0.5, 0.5, 1));
    this.renderer.setRenderTarget(before);
  }

  /** Something is out of focus in this picture. */
  get blurs(): boolean { return this.field !== null && this.focus.z > 0; }

  /** What blurs the things that are not in focus: its file comes with the first level that has such a picture (game.ts), with its shaders made. */
  takeField(field: DepthOfField): void { this.field = field; }

  /** The world is drawn next: point the renderer at its target (or at the canvas). */
  beginWorld(): void {
    this.renderer.setRenderTarget(this.world);
  }

  /** The world is drawn: now the shade over it, before the cockpit is drawn over both. */
  endWorld(camera: THREE.PerspectiveCamera): void {
    this.planes.set(camera.near, camera.far, 0);
    if (!this.world || !this.options.depthShade || this.shade < 0.02) return;
    const { x, y } = this.drawn(this.cutTo);
    this.depthShade.render(this.world, this.used, x, y, camera, this.shade);
  }

  /** The cockpit is drawn next, over the world. True: into its own target, whose background the cockpit must draw. */
  beginCabin(): boolean {
    this.renderer.setRenderTarget(this.cabin);
    return this.cabin !== null;
  }

  /** Put the picture on the canvas. */
  finish(cabin: boolean): void {
    if (!this.world || !this.cabin) return;
    const picture = cabin ? this.cabin : this.world;
    if (this.field) {
      this.field.fit(this.world);
      // (From outside only; and the blur of a finish takes all of the picture.)
      if (this.focus.z > 0 && !cabin && this.mood.x <= 0) { const { x, y } = this.drawn(this.cutTo); this.field.render(this.world, this.planes, this.used, x, y, this.focus); }
    }
    const u = this.material.uniforms;
    u.tScene.value = picture.texture;
    u.uUsed.value.copy(this.used);
    u.uVignette.value = this.vignette;
    u.uBlur.value.set(this.rush.x, this.rush.y, cabin ? 0 : this.rush.z, 1);
    if (this.options.bloom) {
      u.tBloom.value = this.bloom.render(picture.texture, this.used);
      u.uBloom.value = this.bloomStrength;
      this.shafts.up = this.sunUp * (cabin ? 0.45 : 1); // (before the dark pillars of a car a little does)
      const shafts = this.sun.z > 0.004 ? this.shafts.render(picture.texture, this.used, this.sun) : null;
      u.tShafts.value = shafts ?? u.tBloom.value;
      u.uShafts.value = shafts ? this.sun.z : 0;
    }
    const depth = this.mood.x * SOFT_LEVELS;
    u.uMood.value.set(depth, this.mood.y, this.mood.z, this.mood.w);
    if (depth > 0) {
      this.soft.render(picture.texture, this.used, this.size.width, this.size.height, depth);
      for (let i = 0; i < SOFT_LEVELS; i++) u.tSoft.value[i] = this.soft.levels[i].texture;
    } else if (this.soft.levels.length > 0) {
      this.soft.release();
      for (let i = 0; i < SOFT_LEVELS; i++) u.tSoft.value[i] = null;
    }
    this.last.material = depth > 0 || this.mood.y !== 1 || this.mood.z > 0 ? this.moody : this.material;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
  }

  private allocate(): void {
    if (!this.options.hdr) return;
    const { width, height } = this.size;
    if (this.options.bloom) { this.bloom.setSize(width, height); this.shafts.setSize(width, height); }
    if (this.world) return;
    const { x, y } = this.full ? this.cutTo.set(width, height) : this.drawn(this.cutTo);
    const target = () => new THREE.WebGLRenderTarget(x, y, {
      // 4 bytes a pixel instead of 8: half the memory traffic, which is what a chip without its own memory is short of.
      format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, colorSpace: THREE.LinearSRGBColorSpace,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, stencilBuffer: false,
      samples: this.options.samples, resolveDepthBuffer: false,
    });
    this.world = target();
    // (three has a depth buffer beside the many samples in any case: as a texture it takes no more memory, and no time until somebody asks for what is in it.)
    this.world.depthTexture = new THREE.DepthTexture(x, y);
    this.cabin = target();
  }

  /** The big targets only. */
  private drop(): void {
    this.depthShade.release();
    this.field?.release();
    this.world?.depthTexture?.dispose();
    this.world?.dispose();
    this.cabin?.dispose();
    this.world = this.cabin = null;
  }

  private release(): void {
    this.drop();
    this.full = false;
    this.bloom.release();
    this.shafts.release();
    this.soft.release();
  }
}
