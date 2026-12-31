// Shafts of sunlight between trees, posts and cars. The bright sky round the sun is copied into a quarter-size picture
// (whatever stands in front of it is dark there) and drawn out away from the sun in two steps, a short one and a long
// one: 8 samples each look like 64. The idea is from GPU Gems 3, chapter 13. The passes run only while the sun is in or
// near the picture.
// And the flare of a wide lens: a thin line of light across the picture through the sun, and two faint spots on the far side of the
// middle. How much of the sun's disc is to be seen is asked in the picture itself, at three corners only: a truck, a tree or a post
// before it takes the flare away.
import * as THREE from 'three';
import { COUNTS, FULLSCREEN_VERTEX, fullscreenTriangle } from './fullscreen';

/** Only light this near the sun counts, in picture heights: lamps and white trucks throw no shafts. */
const AROUND = 0.42;
/** Share of the way back to the sun that is gathered. */
const REACH = 0.8;
/** The sun may stand this far outside the picture (0: its edge, 1: half a picture away) before the shafts are gone. */
const OUTSIDE = 0.5;
const SAMPLES = 8;

const MASK = /* glsl */`
uniform sampler2D tFrom;
uniform vec2 uUsed, uTexel, uSun;
uniform float uAspect;
varying vec2 vUv;
${COUNTS}
vec3 tap( vec2 uv ) { return kdCounts( texture2D( tFrom, clamp( uv, uTexel, uUsed - uTexel ) ).rgb ); }
void main() {
	vec2 uv = vUv * uUsed, away = ( vUv - uSun ) * vec2( uAspect, 1.0 );
	float near = 1.0 - smoothstep( 0.0, ${AROUND.toFixed(2)}, length( away ) );
	vec3 c = vec3( 0.0 );
	if ( near > 0.0 ) c = ( tap( uv + uTexel * vec2( -1.0, -1.0 ) ) + tap( uv + uTexel * vec2( 1.0, -1.0 ) ) + tap( uv + uTexel * vec2( -1.0, 1.0 ) ) + tap( uv + uTexel ) ) * 0.25;
	float bright = max( c.r, max( c.g, c.b ) ); // (one share for all three: a golden sky throws golden shafts, not red ones)
	gl_FragColor = vec4( c * ( 0.7 * clamp( bright - 0.75, 0.0, 3.5 ) / max( bright, 0.0001 ) * near * near ), 1.0 );
}`;

const DRAW_OUT = /* glsl */`
uniform sampler2D tFrom;
uniform vec2 uSun;
uniform float uStep, uFade;
varying vec2 vUv;
void main() {
	vec2 way = ( uSun - vUv ) * uStep;
	vec3 sum = vec3( 0.0 );
	float all = 0.0;
	for ( int i = 0; i < ${SAMPLES}; i ++ ) {
		float w = 1.0 - uFade * float( i );
		vec2 at = vUv + way * float( i );
		// (Beyond the edge of the picture nobody knows what stands there: nothing.)
		vec2 inside = step( vec2( 0.0 ), at ) * step( at, vec2( 1.0 ) );
		sum += textureLod( tFrom, at, 0.0 ).rgb * ( w * inside.x * inside.y );
		all += w;
	}
	gl_FragColor = vec4( sum / all, 1.0 );
}`;

/** The flare: how bright; how far the line reaches to each side and how thick it is, in picture heights; the disc is asked at so many places. */
export const FLARE = { bright: 0.85, long: 0.7, thick: 0.006, looks: 12 } as const;
const FLARE_VERTEX = /* glsl */`
uniform sampler2D tFrom;
uniform vec2 uUsed, uSun;
uniform float uAspect;
varying vec2 vUv;
varying float vShown;
void main() {
	vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 1.0, 1.0 );
	float sum = 0.0;
	for ( int i = 0; i < ${FLARE.looks}; i ++ ) {
		float r = 0.017 * sqrt( ( float( i ) + 0.5 ) / ${FLARE.looks.toFixed(1)} ), a = 2.3999632 * float( i );
		vec2 at = uSun + vec2( cos( a ) / uAspect, sin( a ) ) * r, inside = step( vec2( 0.0 ), at ) * step( at, vec2( 1.0 ) );
		vec3 c = textureLod( tFrom, min( at, vec2( 0.999 ) ) * uUsed, 0.0 ).rgb;
		float bright = max( c.r, max( c.g, c.b ) );
		if ( bright > 0.0 && bright < 1000.0 ) sum += smoothstep( 4.0, 12.0, bright ) * inside.x * inside.y; // (neither the sky round the disc nor the moon is so bright)
	}
	vShown = sum / ${FLARE.looks.toFixed(1)};
}`;
const FLARE_FRAGMENT = /* glsl */`
uniform vec2 uSun;
uniform float uAspect, uFlare;
varying vec2 vUv;
varying float vShown;
void main() {
	if ( vShown <= 0.002 ) discard;
	vec2 d = ( vUv - uSun ) * vec2( uAspect, 1.0 ), far = vec2( 0.5 ) - uSun;
	float x = abs( d.x ) * ${(1 / FLARE.long).toFixed(4)}, y = d.y * ${(1 / FLARE.thick).toFixed(2)} / ( 1.0 + 1.5 * exp( - 9.0 * x ) );
	float line = exp( - 3.2 * x ) * max( 1.0 - x, 0.0 ) / ( 1.0 + y * y );
	// The spots: on the way from the sun through the middle of the picture, each its own size, brighter at its edge.
	vec2 a = ( vUv - 0.5 - far * 0.45 ) * vec2( uAspect, 1.0 ), b = ( vUv - 0.5 - far * 0.95 ) * vec2( uAspect, 1.0 );
	float p = length( a ) * 30.0, q = length( b ) * 14.0;
	float spots = 0.05 * smoothstep( 1.0, 0.8, p ) * ( 0.5 + 0.5 * p ) + 0.028 * smoothstep( 1.0, 0.85, q ) * ( 0.3 + 0.7 * q * q );
	// (Bluish white, whatever colour the sun has, as such lenses do: in its own orange nobody would see it before an orange sky.)
	gl_FragColor = vec4( ( vec3( 0.85, 1.15, 1.7 ) * line + vec3( 0.3, 0.48, 0.55 ) * spots ) * vShown * uFlare * ${FLARE.bright.toFixed(3)}, 1.0 );
}`;

/** How strong the shafts are with the sun at this place on the screen (0..1 inside), 0..1. */
export function sunShown(x: number, y: number): number {
  const out = Math.max(Math.abs(x - 0.5), Math.abs(y - 0.5)) - 0.5;
  const t = Math.min(1, Math.max(0, 1 - out / (OUTSIDE * 0.5)));
  return t * t * (3 - 2 * t);
}

export class Shafts {
  private a: THREE.WebGLRenderTarget | null = null;
  private b: THREE.WebGLRenderTarget | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  /** How much of the flare there is, 0..1: none once the sun is down, when the way to it still points at the horizon and somebody's headlamps may stand there. */
  up = 1;
  private readonly mask: THREE.ShaderMaterial;
  private readonly out: THREE.ShaderMaterial;
  private readonly flare: THREE.ShaderMaterial;
  private readonly mesh: THREE.Mesh;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const make = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms: { tFrom: { value: null }, uSun: { value: new THREE.Vector2() }, ...uniforms },
      depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    });
    this.mask = make(MASK, { uUsed: { value: new THREE.Vector2(1, 1) }, uTexel: { value: new THREE.Vector2() }, uAspect: { value: 1 } });
    this.out = make(DRAW_OUT, { uStep: { value: 0 }, uFade: { value: 0 } });
    this.flare = make(FLARE_FRAGMENT, { uUsed: { value: new THREE.Vector2(1, 1) }, uAspect: { value: 1 }, uFlare: { value: 1 } });
    this.flare.vertexShader = FLARE_VERTEX;
    this.flare.blending = THREE.AdditiveBlending;
    this.mesh = new THREE.Mesh(fullscreenTriangle(), this.mask);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  setSize(width: number, height: number): void {
    const w = Math.max(2, width >> 2), h = Math.max(2, height >> 2);
    if (this.a && this.b) { this.a.setSize(w, h); this.b.setSize(w, h); return; }
    const target = () => new THREE.WebGLRenderTarget(w, h, {
      format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false,
    });
    this.a = target();
    this.b = target();
  }

  release(): void {
    this.a?.dispose();
    this.b?.dispose();
    this.a = this.b = null;
  }

  /** The shafts of `picture` (of which the share `used` is drawn) with the sun at `sun` (0..1), as a texture covering the whole canvas. */
  render(picture: THREE.Texture, used: THREE.Vector2, sun: THREE.Vector3): THREE.Texture | null {
    const { a, b, renderer, mask, out } = this;
    if (!a || !b) return null;
    const autoClear = renderer.autoClear, image = picture.image as { width: number; height: number };
    renderer.autoClear = false;
    const m = mask.uniforms, o = out.uniforms;
    m.tFrom.value = picture;
    m.uUsed.value.copy(used);
    m.uTexel.value.set(1 / image.width, 1 / image.height);
    m.uSun.value.set(sun.x, sun.y);
    m.uAspect.value = image.width / image.height;
    this.draw(mask, a);
    o.uSun.value.set(sun.x, sun.y);
    o.tFrom.value = a.texture;
    o.uStep.value = REACH / (SAMPLES * SAMPLES);
    o.uFade.value = 0;
    this.draw(out, b);
    o.tFrom.value = b.texture;
    o.uStep.value = REACH / SAMPLES;
    o.uFade.value = 0.9 / SAMPLES;
    this.draw(out, a);
    const f = this.flare.uniforms;
    f.tFrom.value = picture;
    f.uUsed.value.copy(used);
    f.uSun.value.set(sun.x, sun.y);
    f.uAspect.value = m.uAspect.value;
    f.uFlare.value = this.up;
    if (this.up > 0) this.draw(this.flare, a);
    renderer.autoClear = autoClear;
    return a.texture;
  }

  private draw(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget): void {
    this.mesh.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.camera);
  }
}
