// The game's tone curve: how light becomes screen colour, the same on every quality level. It replaces three's "custom"
// tone mapping, which does nothing by itself. Import this before any material is compiled.
import * as THREE from 'three';

const PLACEHOLDER = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
if (!THREE.ShaderChunk.tonemapping_pars_fragment.includes(PLACEHOLDER)) throw new Error('three.js changed its tone mapping chunk');
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  PLACEHOLDER,
  /* glsl */`
uniform float kdPale; // (a material that does not know it has 0)
vec3 kdFilm( vec3 x ) { return clamp( ( x * ( 2.51 * x + 0.03 ) ) / ( x * ( 2.43 * x + 0.59 ) + 0.14 ), 0.0, 1.0 ); }
// A film curve, half on each colour channel (bright lights turn white) and half on the brightest one (paint keeps its hue).
vec3 CustomToneMapping( vec3 color ) {
	color *= toneMappingExposure * 0.72;
	float peak = max( max( color.r, color.g ), max( color.b, 1e-5 ) );
	color = mix( kdFilm( color ), color / peak * kdFilm( vec3( peak ) ).r, 0.5 );
	// And a light touch of colour: a little more of it, cooler shadows, warmer lights. In rain things turn pale and at dusk they glow, all but what has a strong colour: tail lights stand out, and a friend's car keeps the colour one knows it by.
	float grey = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
	float much = 1.09;
	if ( kdPale != 0.0 ) {
		peak = max( color.r, max( color.g, color.b ) );
		much -= kdPale * smoothstep( 0.75, 0.45, ( peak - min( color.r, min( color.g, color.b ) ) ) / max( peak, 0.001 ) );
	}
	return clamp( mix( vec3( grey ), color, much ) * mix( vec3( 0.965, 0.995, 1.045 ), vec3( 1.025, 1.0, 0.965 ), smoothstep( 0.02, 0.5, grey ) ), 0.0, 1.0 );
}`,
);

// Fog belongs to the light, not to the finished screen colour: three mixes it in after the tone curve, where it could not
// match the sky. It is done before it here. `fogColor` must therefore hold linear light in every case (see fogUniform).
THREE.ShaderChunk.opaque_fragment += /* glsl */`
#ifdef USE_FOG
	#ifdef KD_AIR
	gl_FragColor.rgb = kdInAir( vKdWorld, gl_FragColor.rgb, fogColor, smoothstep( fogNear, fogFar, vFogDepth ) ); // (worldShading.ts)
	#else
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, smoothstep( fogNear, fogFar, vFogDepth ) );
	#endif
#endif
`;
THREE.ShaderChunk.fog_fragment = '';

/**
 * Set the scene's fog colour. For the canvas (`hdr` false) three converts the colour to screen values on its way to the
 * shader; it is handed over with that conversion undone.
 */
export function setFogColor(fog: THREE.Fog, r: number, g: number, b: number, hdr: boolean): void {
  fog.color.setRGB(r, g, b, THREE.LinearSRGBColorSpace);
  if (!hdr) fog.color.convertSRGBToLinear();
}
