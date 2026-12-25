// Glow around bright lights: the picture is shrunk step by step (13 samples, so small bright spots do not flicker) and
// added back up with a soft filter. The method of Call of Duty: Advanced Warfare (Jimenez, SIGGRAPH 2014), written for
// this game. It starts at half size, so its cost is well under that of one full-screen pass.
import * as THREE from 'three';
import { FULLSCREEN_VERTEX, fullscreenTriangle } from './fullscreen';

const LEVELS = 5;

/** One step to half the size (softFocus.ts uses it, too: without FIRST it keeps everything). */
export const DOWN = /* glsl */`
uniform sampler2D tFrom;
uniform vec2 uUsed;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;
vec3 tap( vec2 uv ) { return clamp( texture2D( tFrom, min( uv, uUsed - uTexel ) ).rgb, 0.0, 40.0 ); } // (a pixel that is no number counts as dark, not as 40)
void main() {
	vec2 uv = vUv * uUsed, t = uTexel;
	vec3 inner = tap( uv + t * vec2( -1.0, -1.0 ) ) + tap( uv + t * vec2( 1.0, -1.0 ) ) + tap( uv + t * vec2( -1.0, 1.0 ) ) + tap( uv + t );
	#ifdef FIRST
	// The first step only keeps what is brighter than the scene around it, and takes 4 samples: it is the largest one.
	vec3 c = inner * 0.25;
	float bright = max( c.r, max( c.g, c.b ) );
	float soft = clamp( bright - uThreshold * 0.5, 0.0, uThreshold );
	gl_FragColor = vec4( c * max( soft * soft / ( 2.0 * uThreshold ), bright - uThreshold ) / max( bright, 1e-4 ), 1.0 );
	#else
	vec3 mid = tap( uv );
	vec3 sides = tap( uv + t * vec2( -2.0, 0.0 ) ) + tap( uv + t * vec2( 2.0, 0.0 ) ) + tap( uv + t * vec2( 0.0, -2.0 ) ) + tap( uv + t * vec2( 0.0, 2.0 ) );
	vec3 corners = tap( uv + t * vec2( -2.0, -2.0 ) ) + tap( uv + t * vec2( 2.0, -2.0 ) ) + tap( uv + t * vec2( -2.0, 2.0 ) ) + tap( uv + t * 2.0 );
	gl_FragColor = vec4( inner * 0.125 + mid * 0.125 + sides * 0.0625 + corners * 0.03125, 1.0 );
	#endif
}`;

const UP = /* glsl */`
uniform sampler2D tFrom;
uniform vec2 uTexel;
uniform float uSpread;
varying vec2 vUv;
void main() {
	vec2 t = uTexel;
	vec3 c = texture2D( tFrom, vUv ).rgb * 4.0;
	c += ( texture2D( tFrom, vUv + vec2( t.x, 0.0 ) ).rgb + texture2D( tFrom, vUv - vec2( t.x, 0.0 ) ).rgb + texture2D( tFrom, vUv + vec2( 0.0, t.y ) ).rgb + texture2D( tFrom, vUv - vec2( 0.0, t.y ) ).rgb ) * 2.0;
	c += texture2D( tFrom, vUv + t ).rgb + texture2D( tFrom, vUv - t ).rgb + texture2D( tFrom, vUv + vec2( t.x, -t.y ) ).rgb + texture2D( tFrom, vUv + vec2( -t.x, t.y ) ).rgb;
	gl_FragColor = vec4( c / 16.0 * uSpread, 1.0 );
}`;

export class Bloom {
  /** Light above this glows (before the exposure). */
  threshold = 1.1;
  /** How much of each larger ring is added to the next smaller one. */
  spread = 0.85;
  private readonly levels: THREE.WebGLRenderTarget[] = [];
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly mesh: THREE.Mesh;
  private readonly first: THREE.ShaderMaterial;
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private readonly whole = new THREE.Vector2(1, 1);

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const make = (fragmentShader: string, defines: Record<string, string>, blending: THREE.Blending) => new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERTEX, fragmentShader, defines, depthTest: false, depthWrite: false, blending, toneMapped: false,
      uniforms: {
        tFrom: { value: null }, uUsed: { value: new THREE.Vector2(1, 1) }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1 }, uSpread: { value: 1 },
      },
    });
    this.first = make(DOWN, { FIRST: '' }, THREE.NoBlending);
    this.down = make(DOWN, {}, THREE.NoBlending);
    this.up = make(UP, {}, THREE.AdditiveBlending);
    this.mesh = new THREE.Mesh(fullscreenTriangle(), this.first);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  setSize(width: number, height: number): void {
    for (let i = 0; i < LEVELS; i++) {
      const w = Math.max(2, width >> (i + 1)), h = Math.max(2, height >> (i + 1));
      if (this.levels[i]) this.levels[i].setSize(w, h);
      else {
        this.levels.push(new THREE.WebGLRenderTarget(w, h, {
          format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false,
        }));
      }
    }
  }

  /** Switched off: gives the memory back (`setSize` takes it again). */
  release(): void {
    for (const l of this.levels) l.dispose();
    this.levels.length = 0;
  }

  /** The glow of `picture` (of which the share `used` is drawn), as a texture covering the whole canvas. */
  render(picture: THREE.Texture, used: THREE.Vector2): THREE.Texture {
    const r = this.renderer;
    const autoClear = r.autoClear;
    r.autoClear = false;
    const image = picture.image as { width: number; height: number };
    for (let i = 0; i < LEVELS; i++) {
      const m = i === 0 ? this.first : this.down;
      const from = i === 0 ? picture : this.levels[i - 1].texture;
      const w = i === 0 ? image.width : this.levels[i - 1].width, h = i === 0 ? image.height : this.levels[i - 1].height;
      m.uniforms.tFrom.value = from;
      m.uniforms.uUsed.value.copy(i === 0 ? used : this.whole);
      m.uniforms.uTexel.value.set(1 / w, 1 / h);
      m.uniforms.uThreshold.value = this.threshold;
      this.draw(m, this.levels[i]);
    }
    for (let i = LEVELS - 2; i >= 0; i--) {
      const from = this.levels[i + 1];
      this.up.uniforms.tFrom.value = from.texture;
      this.up.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
      this.up.uniforms.uSpread.value = this.spread;
      this.draw(this.up, this.levels[i]);
    }
    r.autoClear = autoClear;
    return this.levels[0].texture;
  }

  private draw(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget): void {
    this.mesh.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.camera);
  }
}
