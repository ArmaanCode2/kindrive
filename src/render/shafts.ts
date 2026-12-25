// Shafts of sunlight between trees, posts and cars. The bright sky round the sun is copied into a quarter-size picture
// (whatever stands in front of it is dark there) and drawn out away from the sun in two steps, a short one and a long
// one: 8 samples each look like 64. The idea is from GPU Gems 3, chapter 13. The passes run only while the sun is in or
// near the picture.
import * as THREE from 'three';
import { FULLSCREEN_VERTEX, fullscreenTriangle } from './fullscreen';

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
// (Clamped from below, too: a pixel that is no number counts as dark, or it would be drawn out over half the picture.)
vec3 tap( vec2 uv ) { return clamp( texture2D( tFrom, clamp( uv, uTexel, uUsed - uTexel ) ).rgb, 0.0, 40.0 ); }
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
  private readonly mask: THREE.ShaderMaterial;
  private readonly out: THREE.ShaderMaterial;
  private readonly mesh: THREE.Mesh;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const make = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms: { tFrom: { value: null }, uSun: { value: new THREE.Vector2() }, ...uniforms },
      depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    });
    this.mask = make(MASK, { uUsed: { value: new THREE.Vector2(1, 1) }, uTexel: { value: new THREE.Vector2() }, uAspect: { value: 1 } });
    this.out = make(DRAW_OUT, { uStep: { value: 0 }, uFade: { value: 0 } });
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
    renderer.autoClear = autoClear;
    return a.texture;
  }

  private draw(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget): void {
    this.mesh.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.camera);
  }
}
