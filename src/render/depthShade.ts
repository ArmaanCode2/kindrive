// Ambient occlusion from the depth of the picture (High only): less light of the sky gets into corners, under cars, behind
// bushes and between rocks. What every level has (the foot of walls and rails, below cars and trees) is worked into the
// materials and costs nothing (worldShading.ts, chunkGeometry.ts, groundShadows.ts); this adds what nobody can know beforehand.
// Small steps after the world is drawn: how far off everything is, at a quarter of the picture's size; from that how much of the
// half room above each place is taken by what stands within a metre or so, with 8 looks; that made smooth, but not across
// edges; and at full size the picture multiplied by it, before the cockpit is drawn over it. It takes away the sky's light only as far as one number
// for the whole picture can say (`strength`): little in the sun, less among lamps at night, and nothing far off.
import * as THREE from 'three';
import { FULLSCREEN_VERTEX, fullscreenTriangle } from './fullscreen';

/** The whole of it; 0: not drawn at all, and the depth is not kept. */
export const DEPTH_SHADE = 1;
/** Metres: how far a thing takes light away, and from where to where the shade fades out. */
const REACH = 1.2, FADES = 28, GONE = 60;
const SIZE = 4, LOOKS = 8;

const DEPTH = /* glsl */`
uniform highp sampler2D tDepth;
uniform vec2 uUsed, uPlanes; // the share of the pictures in use; near and far
float metres( vec2 uv ) { return uPlanes.x * uPlanes.y / ( uPlanes.y - textureLod( tDepth, uv * uUsed, 0.0 ).r * ( uPlanes.y - uPlanes.x ) ); }
`;
const FLAT = /* glsl */`
${DEPTH}
varying vec2 vUv;
void main() { gl_FragColor = vec4( metres( vUv ), 0.0, 0.0, 1.0 ); }`;
const SHADE = /* glsl */`
uniform highp sampler2D tFlat;
float metres( vec2 uv ) { return textureLod( tFlat, uv, 0.0 ).r; }
uniform vec2 uTexel, uLens; // one pixel of this picture; how wide the picture is at a metre
varying vec2 vUv;
vec3 place( vec2 uv ) { float z = metres( uv ); return vec3( ( uv * 2.0 - 1.0 ) * uLens * z, - z ); }
void main() {
	float z = metres( vUv ), left = 1.0;
	if ( z < ${GONE.toFixed(1)} ) {
		vec3 p = place( vUv );
		// Which way the surface looks, from its neighbours: of both sides the one that belongs to it.
		vec3 a = place( vUv + vec2( uTexel.x, 0.0 ) ) - p, b = p - place( vUv - vec2( uTexel.x, 0.0 ) ), c = place( vUv + vec2( 0.0, uTexel.y ) ) - p, d = p - place( vUv - vec2( 0.0, uTexel.y ) );
		vec3 n = normalize( cross( abs( a.z ) < abs( b.z ) ? a : b, abs( c.z ) < abs( d.z ) ? c : d ) );
		// (Never more than an eighth of the picture: right before the camera the looks would lie too far apart.)
		vec2 wide = min( vec2( ${REACH.toFixed(2)} / z ), vec2( 0.25 ) * uLens.y ) / uLens * 0.5;
		// (Sixteen ways to turn the looks, one for each place in a square of four by four: the smoothing takes in just such a square, and no grain is left.)
		ivec2 q = ivec2( gl_FragCoord.xy ) & 3;
		float turn = 6.2831853 * float( ( q.x * 7 + q.y * 4 ) & 15 ) / 16.0, taken = 0.0;
		for ( int i = 0; i < ${LOOKS}; i ++ ) {
			float r = sqrt( ( float( i ) + 0.6 ) / ${LOOKS.toFixed(1)} ), at = turn + 2.3999632 * float( i );
			vec3 v = place( vUv + vec2( cos( at ), sin( at ) ) * r * wide ) - p;
			float far = dot( v, v );
			taken += max( dot( v, n ) * inversesqrt( far + 0.0001 ) - 0.12, 0.0 ) * max( 1.0 - far * ${(1 / (1.6 * REACH) ** 2).toFixed(4)}, 0.0 );
		}
		left = 1.0 - min( taken * ${(3.4 / LOOKS).toFixed(4)}, 0.85 ) * smoothstep( ${GONE.toFixed(1)}, ${FADES.toFixed(1)}, z );
	}
	gl_FragColor = vec4( left, min( z, 500.0 ), 0.0, 1.0 );
}`;
const SMOOTH = /* glsl */`
uniform sampler2D tShade;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
	vec2 at = textureLod( tShade, vUv, 0.0 ).rg;
	float sum = at.r, all = 1.0;
	for ( int i = -2; i <= 2; i ++ ) {
		if ( i == 0 ) continue;
		vec2 by = textureLod( tShade, vUv + uStep * float( i ), 0.0 ).rg;
		float w = ( i * i == 4 ? 0.5 : 1.0 ) * max( 1.0 - abs( by.g - at.g ) * 4.0 / ( 0.6 + 0.1 * at.g ), 0.0 );
		sum += by.r * w; all += w;
	}
	gl_FragColor = vec4( sum / all, at.g, 0.0, 1.0 );
}`;
const OVER = /* glsl */`
${DEPTH}
uniform sampler2D tShade;
uniform vec2 uCells; // pixels of the small picture
uniform float uStrength;
varying vec2 vUv;
void main() {
	float z = metres( vUv );
	if ( z > ${GONE.toFixed(1)} ) discard; // most of the picture
	// Of the four small pixels round this place those as far off as it is: no dark seam round what stands before the sky.
	vec2 at = vUv * uCells - 0.5, cell = floor( at ), f = at - cell;
	ivec2 k = ivec2( cell ), most = ivec2( uCells ) - 1;
	vec4 w = vec4( ( 1.0 - f.x ) * ( 1.0 - f.y ), f.x * ( 1.0 - f.y ), ( 1.0 - f.x ) * f.y, f.x * f.y );
	vec2 a = texelFetch( tShade, clamp( k, ivec2( 0 ), most ), 0 ).rg, b = texelFetch( tShade, clamp( k + ivec2( 1, 0 ), ivec2( 0 ), most ), 0 ).rg, c = texelFetch( tShade, clamp( k + ivec2( 0, 1 ), ivec2( 0 ), most ), 0 ).rg, d = texelFetch( tShade, clamp( k + 1, ivec2( 0 ), most ), 0 ).rg;
	w *= max( 1.0 - abs( vec4( a.g, b.g, c.g, d.g ) - z ) * 3.0 / ( 0.6 + 0.1 * z ), 0.0 );
	float all = w.x + w.y + w.z + w.w, left = all > 0.001 ? dot( w, vec4( a.r, b.r, c.r, d.r ) ) / all : 1.0;
	gl_FragColor = vec4( vec3( 1.0 - uStrength * ( 1.0 - left ) ), 1.0 );
}`;

/** How strong it is in this light, 0..1: all of it under clouds; the sun and street lamps shine into corners too. */
export const shadeStrength = (disc: number, lamps: number, fog: number): number => DEPTH_SHADE * 0.95 * (1 - 0.35 * disc) * (1 - 0.6 * lamps) * (1 - 0.6 * fog);

export class DepthShade {
  private flat: THREE.WebGLRenderTarget | null = null;
  private small: THREE.WebGLRenderTarget | null = null;
  private smooth: THREE.WebGLRenderTarget | null = null;
  /** The finished picture without its depth, to draw over: the renderer's own target would draw into the many samples, and be made one picture a second time. */
  private over: THREE.WebGLRenderTarget | null = null;
  private frame: WebGLFramebuffer | null = null;
  private of: THREE.Texture | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly mesh = new THREE.Mesh(fullscreenTriangle());
  private readonly uniforms = {
    tDepth: { value: null as THREE.Texture | null }, tShade: { value: null as THREE.Texture | null }, tFlat: { value: null as THREE.Texture | null }, uUsed: { value: new THREE.Vector2(1, 1) }, uPlanes: { value: new THREE.Vector2(0.1, 1000) },
    uTexel: { value: new THREE.Vector2() }, uLens: { value: new THREE.Vector2() }, uStep: { value: new THREE.Vector2() }, uCells: { value: new THREE.Vector2() }, uStrength: { value: 1 },
  };
  private readonly depth = this.pass(FLAT);
  private readonly shade = this.pass(SHADE);
  private readonly blur = this.pass(SMOOTH);
  private readonly lay = this.pass(OVER);

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    // What is there times what is drawn.
    this.lay.blending = THREE.CustomBlending;
    this.lay.blendSrc = THREE.DstColorFactor;
    this.lay.blendDst = THREE.ZeroFactor;
    this.lay.blendSrcAlpha = THREE.ZeroFactor;
    this.lay.blendDstAlpha = THREE.OneFactor;
    this.lay.transparent = true;
  }

  private pass(fragmentShader: string): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms: this.uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
  }

  /** Lay the shade over the finished world. `world` keeps its depth; `used`: the share of it in use; `width`, `height`: the pixels drawn. */
  render(world: THREE.WebGLRenderTarget, used: THREE.Vector2, width: number, height: number, camera: THREE.PerspectiveCamera, strength: number): void {
    if (strength < 0.02 || !world.depthTexture) return;
    const u = this.uniforms, r = this.renderer, w = Math.max(1, Math.round(width / SIZE)), h = Math.max(1, Math.round(height / SIZE));
    if (!this.small || !this.smooth || this.small.width < w || this.small.height < h || this.of !== world.texture) this.allocate(world, w, h);
    if (!this.flat || !this.small || !this.smooth || !this.over) return;
    const before = r.getRenderTarget(), e = camera.projectionMatrix.elements;
    u.tDepth.value = world.depthTexture;
    u.uUsed.value.copy(used);
    u.uPlanes.value.set(camera.near, camera.far);
    u.uLens.value.set(1 / e[0], 1 / e[5]);
    u.uTexel.value.set(1 / this.small.width, 1 / this.small.height);
    u.uCells.value.set(this.small.width, this.small.height);
    u.uStrength.value = strength;
    this.draw(this.depth, this.flat);
    u.tFlat.value = this.flat.texture;
    this.draw(this.shade, this.small);
    u.tShade.value = this.small.texture; u.uStep.value.set(1 / this.small.width, 0);
    this.draw(this.blur, this.smooth);
    u.tShade.value = this.smooth.texture; u.uStep.value.set(0, 1 / this.small.height);
    this.draw(this.blur, this.small);
    u.tShade.value = this.small.texture;
    this.over.viewport.copy(world.viewport); this.over.scissor.copy(world.scissor); this.over.scissorTest = world.scissorTest;
    const clears = r.autoClear;
    r.autoClear = false;
    this.draw(this.lay, this.over);
    r.autoClear = clears;
    r.setRenderTarget(before);
  }

  private draw(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget): void {
    this.mesh.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.camera);
  }

  private allocate(world: THREE.WebGLRenderTarget, w: number, h: number): void {
    this.release();
    const made = this.renderer.properties.get(world.texture) as { __webglTexture?: WebGLTexture };
    if (!made.__webglTexture) return; // (nothing was drawn into it yet)
    const small = (type: THREE.TextureDataType = THREE.HalfFloatType, format: THREE.PixelFormat = THREE.RGFormat) => new THREE.WebGLRenderTarget(w, h, { type, format, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, stencilBuffer: false });
    this.flat = small(THREE.FloatType, THREE.RedFormat); // (half as fine, flat ground far off would have steps)
    this.small = small();
    this.smooth = small();
    const gl = this.renderer.getContext(), frame = (this.frame = gl.createFramebuffer()), before = this.renderer.getRenderTarget();
    this.over = new THREE.WebGLRenderTarget(world.width, world.height, { depthBuffer: false, stencilBuffer: false });
    (this.renderer as unknown as { setRenderTargetFramebuffer(target: THREE.WebGLRenderTarget, frame: WebGLFramebuffer | null): void }).setRenderTargetFramebuffer(this.over, frame); // (three has it, for headsets; its types do not)
    this.renderer.setRenderTarget(this.over);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, made.__webglTexture, 0);
    this.renderer.setRenderTarget(before);
    this.of = world.texture;
  }

  /** Gives the memory back; the next picture takes it again. */
  release(): void {
    this.flat?.dispose();
    this.small?.dispose();
    this.smooth?.dispose();
    if (this.frame) this.renderer.getContext().deleteFramebuffer(this.frame);
    this.flat = this.small = this.smooth = this.over = this.frame = this.of = null;
    this.uniforms.tDepth.value = this.uniforms.tShade.value = this.uniforms.tFlat.value = null;
  }
}
