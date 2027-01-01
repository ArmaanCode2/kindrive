// Depth of field, in the menu and after a crash (focus.ts says when, and what is sharp): what lies before and behind the car on show goes softly out of
// focus, as in a photograph with a long lens, and bright points far off become round discs of light. While anybody drives there is none.
//
// How large the circle is that a point becomes follows from how far off it is: none within the band that is sharp, more the further away. At half size every place looks round
// itself in a spiral for the points whose circles reach it. Two layers come of it: what lies behind, where a point counts only if it is out of focus itself (so the
// sharp car leaves no halo in the blur round it), and what lies before, which spreads over the sharp things beside it. Both keep their colours times how much of
// them is there, so an empty place beside them takes nothing away. A few more looks fill the gaps of the spiral; then both are laid over the finished world
// at full size, where each pixel asks the depth itself how sharp it is. The world's picture is drawn over in place, so whatever comes after it (glow, last pass) knows nothing of all this.
//
// This file comes when a level is on that has such a picture (game.ts). Its shaders are made beside the page, and its targets with those of the world.
import * as THREE from 'three';
import { COUNTS, FULLSCREEN_VERTEX, fullscreenTriangle } from './fullscreen';

/** Places looked at in the spiral, and to fill its gaps; pixels of half size in one tile of the widened near circles, and how many tiles further they may reach. */
const LOOKS = 22, FILLS = 8, TILE = 8, TILES = 2;
/** Nothing gets a larger circle than that, as a share of the picture's height: the tiles have to hold it. */
const LARGEST = 0.02;

const list = (name: string, points: readonly (readonly [number, number])[]): string => `const vec2 ${name}[ ${points.length} ] = vec2[ ${points.length} ]( ${points.map(([x, y]) => `vec2( ${x.toFixed(4)}, ${y.toFixed(4)} )`).join(', ')} );\n`;
const SPIRAL = list('LOOKS', Array.from({ length: LOOKS }, (_, i) => { const r = Math.sqrt((i + 0.5) / LOOKS), a = i * 2.3999632; return [r * Math.cos(a), r * Math.sin(a)] as const; }));
const ROUND = list('FILLS', Array.from({ length: FILLS }, (_, i) => { const r = i % 2 ? 1 : 0.62, a = (i / FILLS) * 2 * Math.PI + 0.3; return [r * Math.cos(a), r * Math.sin(a)] as const; }));

/** kdCircle( uv ): radius of the circle that the point seen there becomes, in pixels of half size; less than 0: it lies before the band that is sharp. */
const CIRCLE = /* glsl */`
uniform highp sampler2D tDepth;
uniform vec2 uUsed, uTexel, uPlanes; // the share of the world's picture in use, one pixel of it, near and far
uniform vec3 uBand; // the nearest and the farthest that is sharp, metres; the largest circle, pixels of half size
float kdCircle( vec2 uv ) {
	float z = uPlanes.x * uPlanes.y / ( uPlanes.y - textureLod( tDepth, uv, 0.0 ).r * ( uPlanes.y - uPlanes.x ) );
	return uBand.z * ( z > uBand.y ? 1.0 - uBand.y / z : z < uBand.x ? max( 1.0 - uBand.x / z, -1.0 ) : 0.0 );
}
`;
/** Half the size: of four points those out of focus count, each by its circle. */
const HALVE = /* glsl */`
${CIRCLE}${COUNTS}
uniform sampler2D tWorld;
varying vec2 vUv;
void main() {
	vec2 at = vUv * uUsed;
	vec4 sum = vec4( 0.0 );
	float low = 0.0, high = 0.0;
	for ( int i = 0; i < 4; i ++ ) {
		vec2 uv = clamp( at + uTexel * ( vec2( i & 1, i >> 1 ) - 0.5 ), uTexel * 0.5, uUsed - uTexel * 0.5 );
		float r = kdCircle( uv ), w = abs( r ) + 0.001;
		vec3 c = kdCounts( textureLod( tWorld, uv, 0.0 ).rgb );
		// (A lamp is far brighter than it is drawn: spread over its circle little of it would be left.)
		c *= 1.0 + 1.6 * smoothstep( 0.9, 2.4, max( c.r, max( c.g, c.b ) ) ) * smoothstep( 1.0, 4.0, r );
		sum += vec4( c, 1.0 ) * w;
		low = min( low, r ); high = max( high, r );
	}
	gl_FragColor = vec4( sum.rgb / sum.a, low < -0.5 ? low : high );
}`;
/** The largest near circle in each tile; and in those round it. */
const TILES_OF = /* glsl */`
uniform sampler2D tSmall;
uniform vec2 uPixel;
varying vec2 vUv;
void main() {
	float low = 0.0;
	for ( int y = 0; y < 4; y ++ ) for ( int x = 0; x < 4; x ++ ) low = min( low, textureLod( tSmall, vUv + uPixel * ( vec2( x, y ) * 2.0 - 3.0 ), 0.0 ).a );
	gl_FragColor = vec4( - low, 0.0, 0.0, 1.0 );
}`;
const WIDEN = /* glsl */`
uniform sampler2D tNear;
void main() {
	ivec2 at = ivec2( gl_FragCoord.xy ), most = textureSize( tNear, 0 ) - 1;
	float high = 0.0;
	for ( int y = -${TILES}; y <= ${TILES}; y ++ ) for ( int x = -${TILES}; x <= ${TILES}; x ++ ) {
		float r = texelFetch( tNear, clamp( at + ivec2( x, y ), ivec2( 0 ), most ), 0 ).r;
		// (Only as far as it reaches.)
		if ( r > ( length( vec2( max( abs( vec2( x, y ) ) - 1.0, 0.0 ) ) ) ) * ${TILE.toFixed(1)} ) high = max( high, r );
	}
	gl_FragColor = vec4( high, 0.0, 0.0, 1.0 );
}`;
const LAYERS = /* glsl */`
layout( location = 0 ) out highp vec4 outFar;
layout( location = 1 ) out highp vec4 outNear;
uniform sampler2D tSmall, tNear;
uniform vec2 uPixel; // of half size
varying vec2 vUv;
`;
const GATHER = /* glsl */`
${LAYERS}${SPIRAL}
void main() {
	float own = textureLod( tSmall, vUv, 0.0 ).a, before = textureLod( tNear, vUv, 0.0 ).r, wide = max( own, before );
	outFar = outNear = vec4( 0.0 );
	if ( wide < 0.3 ) return;
	vec4 far = vec4( 0.0 ), near = vec4( 0.0 );
	float cover = 0.0;
	for ( int i = 0; i < ${LOOKS}; i ++ ) {
		float r = length( LOOKS[ i ] ) * wide;
		vec4 c = textureLod( tSmall, vUv + LOOKS[ i ] * wide * uPixel, 0.0 );
		// Behind: as far as its circle reaches, but none is larger here than our own: what lies nearer hides it.
		far += vec4( c.rgb, 1.0 ) * ( clamp( min( c.a, own ) - r + 1.0, 0.0, 1.0 ) * clamp( c.a * 2.0, 0.0, 1.0 ) );
		// Before: the wider its circle, the thinner it lies.
		float n = - c.a, w = clamp( n - r + 1.0, 0.0, 1.0 ) * clamp( n * 2.0, 0.0, 1.0 );
		near += vec4( c.rgb, 1.0 ) * w;
		cover += w * wide * wide / max( n * n, 1.0 );
	}
	if ( far.a > 0.001 ) outFar = vec4( far.rgb / far.a, 1.0 );
	if ( near.a > 0.001 ) outNear = vec4( near.rgb / near.a, 1.0 ) * min( cover * ${(1.12 / LOOKS).toFixed(5)}, 1.0 );
}`;
const FILL = /* glsl */`
${LAYERS}${ROUND}
uniform sampler2D tFar, tBefore;
void main() {
	float own = max( textureLod( tSmall, vUv, 0.0 ).a, 0.0 ), before = textureLod( tNear, vUv, 0.0 ).r;
	outFar = textureLod( tFar, vUv, 0.0 );
	outNear = textureLod( tBefore, vUv, 0.0 );
	if ( own > 0.3 ) { for ( int i = 0; i < ${FILLS}; i ++ ) outFar += textureLod( tFar, vUv + FILLS[ i ] * ( 0.34 * own ) * uPixel, 0.0 ); outFar *= ${(1 / (FILLS + 1)).toFixed(5)}; }
	if ( before > 0.3 ) { for ( int i = 0; i < ${FILLS}; i ++ ) outNear += textureLod( tBefore, vUv + FILLS[ i ] * ( 0.34 * before ) * uPixel, 0.0 ); outNear *= ${(1 / (FILLS + 1)).toFixed(5)}; }
}`;
const OVER = /* glsl */`
${CIRCLE}
uniform sampler2D tFar, tBefore;
varying vec2 vUv;
float kdSoft( float r ) { return smoothstep( 0.25, 1.25, r ); }
void main() {
	vec2 at = vUv * uUsed;
	float own = kdSoft( kdCircle( at ) );
	// Where the sharp car ends, a pixel has something of both, but one depth: it goes over by degrees, or the smooth line would be a row of steps.
	if ( own > 0.0 ) {
		float all = own;
		for ( int i = 0; i < 4; i ++ ) all += kdSoft( kdCircle( clamp( at + uTexel * ( vec2( i & 1, i >> 1 ) * 2.0 - 1.0 ), uTexel * 0.5, uUsed - uTexel * 0.5 ) ) );
		own = min( own, all * 0.2 );
	}
	vec4 far = textureLod( tFar, vUv, 0.0 ), near = textureLod( tBefore, vUv, 0.0 );
	if ( far.a < 0.01 ) own = 0.0;
	float left = 1.0 - near.a, a = 1.0 - ( 1.0 - own ) * left;
	if ( a < 0.004 ) discard;
	gl_FragColor = vec4( far.rgb / max( far.a, 0.01 ) * ( own * left ) + near.rgb, a );
}`;

export class DepthOfField {
  private small: THREE.WebGLRenderTarget | null = null;
  private tiles: THREE.WebGLRenderTarget | null = null;
  private wider: THREE.WebGLRenderTarget | null = null;
  /** The two layers, and once more with their gaps filled. */
  private layers: THREE.WebGLRenderTarget | null = null;
  private filled: THREE.WebGLRenderTarget | null = null;
  /** The finished picture of the world without its depth and its many samples, to draw over (as in depthShade.ts). */
  private over: THREE.WebGLRenderTarget | null = null;
  /** All of them but that last one. */
  private own: readonly THREE.WebGLRenderTarget[] = [];
  private frame: WebGLFramebuffer | null = null;
  private of: THREE.Texture | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly mesh = new THREE.Mesh(fullscreenTriangle());
  private readonly uniforms = {
    tDepth: { value: null as THREE.Texture | null }, tWorld: { value: null as THREE.Texture | null }, tSmall: { value: null as THREE.Texture | null }, tNear: { value: null as THREE.Texture | null }, tFar: { value: null as THREE.Texture | null }, tBefore: { value: null as THREE.Texture | null },
    uUsed: { value: new THREE.Vector2(1, 1) }, uTexel: { value: new THREE.Vector2() }, uPixel: { value: new THREE.Vector2() }, uPlanes: { value: new THREE.Vector2(0.5, 600) }, uBand: { value: new THREE.Vector3(1, 1, 0) },
  };
  private readonly halve = this.pass(HALVE);
  private readonly tile = this.pass(TILES_OF);
  private readonly widen = this.pass(WIDEN);
  private readonly gather = this.pass(GATHER, THREE.GLSL3);
  private readonly fill = this.pass(FILL, THREE.GLSL3);
  private readonly lay = this.pass(OVER);

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    // What is there, as far as it is still seen, and the layers, which have their share in their colours already.
    this.lay.blending = THREE.CustomBlending;
    this.lay.blendSrc = THREE.OneFactor;
    this.lay.blendDst = THREE.OneMinusSrcAlphaFactor;
    this.lay.blendSrcAlpha = THREE.ZeroFactor;
    this.lay.blendDstAlpha = THREE.OneFactor;
    this.lay.transparent = true;
  }

  private pass(fragmentShader: string, glslVersion: THREE.GLSLVersion | null = null): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms: this.uniforms, glslVersion, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
  }

  /** Its shaders, made beside the page: it may be used when this is done. */
  async ready(): Promise<void> {
    const r = this.renderer, all = new THREE.Scene(), target = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }), before = r.getRenderTarget();
    for (const m of [this.halve, this.tile, this.widen, this.gather, this.fill, this.lay]) { const mesh = new THREE.Mesh(this.mesh.geometry, m); mesh.frustumCulled = false; all.add(mesh); }
    r.setRenderTarget(target);
    const made = r.compileAsync(all, this.camera);
    r.setRenderTarget(before);
    try { await made; } finally { target.dispose(); }
  }

  /** Its targets fit this picture of the world. When that was made anew (another size, another level) so are they, at once: nothing is left for the first picture out of focus. */
  fit(world: THREE.WebGLRenderTarget): void {
    if (this.of === world.texture) return;
    this.release();
    const r = this.renderer, made = r.properties.get(world.texture) as { __webglTexture?: WebGLTexture };
    if (!made.__webglTexture) return; // (nothing was drawn into it yet)
    const w = Math.max(2, Math.ceil(world.width / 2)), h = Math.max(2, Math.ceil(world.height / 2)), target = (width: number, height: number, count = 1, format: THREE.PixelFormat = THREE.RGBAFormat, filter: THREE.MagnificationTextureFilter = THREE.LinearFilter) => new THREE.WebGLRenderTarget(width, height, { count, format, type: THREE.HalfFloatType, minFilter: filter, magFilter: filter, depthBuffer: false });
    this.small = target(w, h);
    this.tiles = target(Math.ceil(w / TILE), Math.ceil(h / TILE), 1, THREE.RedFormat, THREE.NearestFilter);
    this.wider = target(this.tiles.width, this.tiles.height, 1, THREE.RedFormat);
    this.layers = target(w, h, 2);
    this.filled = target(w, h, 2);
    this.own = [this.small, this.tiles, this.wider, this.layers, this.filled];
    const gl = r.getContext(), frame = (this.frame = gl.createFramebuffer()), before = r.getRenderTarget();
    this.over = new THREE.WebGLRenderTarget(world.width, world.height, { depthBuffer: false });
    (r as unknown as { setRenderTargetFramebuffer(target: THREE.WebGLRenderTarget, frame: WebGLFramebuffer | null): void }).setRenderTargetFramebuffer(this.over, frame);
    r.setRenderTarget(this.over);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, made.__webglTexture, 0);
    r.setRenderTarget(before);
    this.of = world.texture;
    // One pixel of each, with nothing out of focus: the card has all of it now.
    this.draws(world, NONE, WHOLE, 1, 1, NONE);
  }

  /** Put what is out of focus over the finished world. `used`: the share of its picture that is drawn, `width` and `height` pixels; `planes`: the camera's near and far; `focus`: the nearest and the farthest that is sharp, m, and the largest circle as a share of the picture's height. */
  render(world: THREE.WebGLRenderTarget, planes: THREE.Vector3, used: THREE.Vector2, width: number, height: number, focus: THREE.Vector3): void {
    if (this.of !== world.texture || !(focus.z > 0)) return;
    this.draws(world, planes, used, width, height, focus);
  }

  private draws(world: THREE.WebGLRenderTarget, planes: THREE.Vector3, used: THREE.Vector2, width: number, height: number, focus: THREE.Vector3): void {
    const { small, tiles, wider, layers, filled, over } = this;
    if (!small || !tiles || !wider || !layers || !filled || !over || !world.depthTexture) return;
    const r = this.renderer, u = this.uniforms, before = r.getRenderTarget(), corner = width === 1, clears = r.autoClear;
    this.keepDepth(world, width, height);
    r.autoClear = false;
    for (const t of this.own) { t.scissorTest = corner; if (corner) t.scissor.set(0, 0, 1, 1); }
    u.tDepth.value = world.depthTexture;
    u.tWorld.value = world.texture;
    u.uUsed.value.copy(used);
    u.uTexel.value.set(1 / world.width, 1 / world.height);
    u.uPixel.value.set(1 / small.width, 1 / small.height);
    u.uPlanes.value.set(planes.x, planes.y);
    u.uBand.value.set(focus.x, focus.y, Math.min(focus.z, LARGEST) * small.height);
    this.draw(this.halve, small);
    u.tSmall.value = small.texture;
    this.draw(this.tile, tiles);
    u.tNear.value = tiles.texture;
    this.draw(this.widen, wider);
    u.tNear.value = wider.texture;
    this.draw(this.gather, layers);
    u.tFar.value = layers.textures[0]; u.tBefore.value = layers.textures[1];
    this.draw(this.fill, filled);
    u.tFar.value = filled.textures[0]; u.tBefore.value = filled.textures[1];
    over.viewport.set(0, 0, width, height); over.scissor.set(0, 0, width, height); over.scissorTest = true;
    this.draw(this.lay, over);
    r.autoClear = clears;
    r.setRenderTarget(before);
  }

  /** The world's depth, one number a pixel from its many samples (why not by three.js: depthShade.ts, which does it for the lower part of the picture, and not always). */
  private keepDepth(world: THREE.WebGLRenderTarget, width: number, height: number): void {
    if (world.samples === 0) return; // (drawn into the texture itself)
    const gl = this.renderer.getContext() as WebGL2RenderingContext, state = this.renderer.state, own = this.renderer.properties.get(world) as { __webglMultisampledFramebuffer?: WebGLFramebuffer; __webglFramebuffer?: WebGLFramebuffer };
    if (!own.__webglMultisampledFramebuffer || !own.__webglFramebuffer) return;
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, own.__webglMultisampledFramebuffer);
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, own.__webglFramebuffer);
    state.setScissorTest(false);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, null as unknown as WebGLFramebuffer);
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null as unknown as WebGLFramebuffer);
  }

  private draw(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget): void {
    this.mesh.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.camera);
  }

  /** Gives the memory back. */
  release(): void {
    for (const t of this.own) t.dispose();
    this.own = [];
    if (this.frame) this.renderer.getContext().deleteFramebuffer(this.frame);
    this.small = this.tiles = this.wider = this.layers = this.filled = this.over = this.frame = this.of = null;
    const u = this.uniforms;
    u.tDepth.value = u.tWorld.value = u.tSmall.value = u.tNear.value = u.tFar.value = u.tBefore.value = null;
  }
}
/** (For the one pixel at load: any camera, and nothing out of focus.) */
const NONE = new THREE.Vector3(0.5, 600, 0), WHOLE = new THREE.Vector2(1, 1);
