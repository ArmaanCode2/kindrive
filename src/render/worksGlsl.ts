// Tunnels and high bridges in the shaders (works.ts says where they are, worldShading.ts puts this in): what a tunnel hides
// of sun and sky and what its lamps give instead, and the surfaces of what is built there. Everything lies behind a
// question about a uniform: a road without them costs what it did.
import { MOUTH, TUBE_HALF } from '../world/works';
import { CONCRETE, DARK, LAMP, PANEL, RAILING, STONE, TUBE_LAMP, VAULT, VAULT_HEIGHT } from '../world/worksGeometry';

const f = (x: number, digits = 2): string => x.toFixed(digits);

/** kdDepths( p ): metres to both mouths of the tunnel that a place lies in (x beside the road, z along it), less than 0 in the open. For every shader that needs no more. */
export const TUBE_GLSL = /* glsl */`
uniform float kdTubes; // 0: no tunnel near by; else how far one sees in it
uniform vec4 kdTube[ 2 ]; // the two nearest: from, to (floating origin), and how the road turns at both mouths
/** (A mouth is square to the road, so beside the middle it lies a little further on or back.) */
vec2 kdInside( vec4 t, vec2 p ) { return vec2( p.y - t.x + p.x * t.z, t.y - p.y - p.x * t.w ); }
vec2 kdDepths( vec2 p ) {
	if ( kdTubes <= 0.0 || abs( p.x ) > ${f(TUBE_HALF)} ) return vec2( -1.0 );
	vec2 a = kdInside( kdTube[ 0 ], p ), b = kdInside( kdTube[ 1 ], p );
	return min( b.x, b.y ) > min( a.x, a.y ) ? b : a;
}
`;

/** What a tunnel does to the light of a surface. kdEnter works it out for the one being drawn; in the open kdCover stays 0 and kdSunShare 1. */
export const TUBE_LIGHT = /* glsl */`
${TUBE_GLSL}
uniform vec3 kdTubeColor; // light of the lamps in a tunnel
float kdCover = 0.0, kdSunShare = 1.0; // how much of the sky is hidden, how much of the sun comes in through a mouth
vec3 kdTubeAt = vec3( 0.0 ); // beside the road, along it, above it
void kdEnter( vec2 p, float h ) {
	vec2 d = kdDepths( p );
	if ( min( d.x, d.y ) <= 0.0 ) return;
	kdTubeAt = vec3( p, h );
	kdCover = smoothstep( 0.0, ${f(MOUTH)}, min( d.x, d.y ) );
	// A sun that stands before a mouth shines in as far as its height lets it.
	float reach = ${f(VAULT_HEIGHT)} / max( kdSunDir.y, 0.15 );
	kdSunShare = max( smoothstep( 1.0, 0.8, d.x / max( - kdSunDir.z * reach, 0.01 ) ), smoothstep( 1.0, 0.8, d.y / max( kdSunDir.z * reach, 0.01 ) ) );
}
/** The vault and its two rows of lamps as seen from there in direction d: what paint and wet road mirror instead of the sky. */
vec3 kdTubeSeen( vec3 d ) {
	vec2 hit = kdTubeAt.xy + d.xz * ( ( ${f(TUBE_LAMP.y)} - kdTubeAt.z ) / max( d.y, 0.05 ) );
	float dx = abs( abs( hit.x ) - ${f(TUBE_LAMP.x)} ), dz = abs( mod( hit.y, ${f(TUBE_LAMP.spacing)} ) - ${f(TUBE_LAMP.spacing / 2)} );
	return kdTubeColor * ( 0.3 + 0.25 * d.y + 6.0 * smoothstep( 0.03, 0.15, d.y ) * exp( - 2.0 * dx * dx - 0.5 * dz * dz ) );
}
`;

/** Light of a tunnel's lamps on a surface with normal n (after kdLampPart). */
export const TUBE_LAMPS = /* glsl */`
vec3 kdTubeLamps( vec3 n ) {
	float drop = max( ${f(TUBE_LAMP.y)} - kdTubeAt.z, 0.6 ), dz = abs( mod( kdTubeAt.y, ${f(TUBE_LAMP.spacing)} ) - ${f(TUBE_LAMP.spacing / 2)} ), a = abs( kdTubeAt.x - ${f(TUBE_LAMP.x)} ), b = abs( kdTubeAt.x + ${f(TUBE_LAMP.x)} );
	float sum = kdLampPart( drop, a, dz ) + kdLampPart( drop, b, dz ) + kdLampPart( drop, a, ${f(TUBE_LAMP.spacing)} - dz ) + kdLampPart( drop, b, ${f(TUBE_LAMP.spacing)} - dz );
	return kdTubeColor * ( ( sum + 0.45 ) * ( 0.72 + 0.28 * n.y ) );
}
`;

/** The deck of a high bridge: paler than asphalt, brushed across, cast in lengths of 25 m with a steel joint between them. Goes at the end of what colours the road. */
export const DECK_COLOR = /* glsl */`
	if ( kdDecks > 0.0 ) {
		vec2 kdOnA = kdInside( kdDeck[ 0 ], vKdLane ), kdOnB = kdInside( kdDeck[ 1 ], vKdLane );
		if ( max( min( kdOnA.x, kdOnA.y ), min( kdOnB.x, kdOnB.y ) ) > 0.0 ) {
			float kdGap = 12.5 - abs( mod( vMapUv.y * 12.0, 25.0 ) - 12.5 ), kdAway = length( cameraPosition - vKdWorld );
			float kdBrush = texture2D( kdNoise, vec2( vKdLane.x * 0.05, vKdLane.y * 1.7 ) ).g - 0.5;
			vec3 kdPale = diffuseColor.rgb * 1.55 + 0.035 + 0.05 * kdBrush * smoothstep( 60.0, 10.0, kdAway );
			// (The lines keep their white.)
			diffuseColor.rgb = mix( kdPale, diffuseColor.rgb, smoothstep( 0.22, 0.42, diffuseColor.g ) );
			diffuseColor.rgb *= 1.0 - 0.72 * smoothstep( 0.26 + 0.002 * kdAway, 0.2, kdGap );
			diffuseColor.rgb += 0.1 * smoothstep( 0.04, 0.02, abs( kdGap - 0.12 ) );
		}
	}
`;

/** Surfaces of what is built (KD_WORKS). kdBurns: how much light a place gives itself. */
export const WORKS_COLOR = /* glsl */`
	#ifdef KD_WORKS
	float kdBurns = 0.0;
	{
		float kdPart = vKdBuilt.z, kdUpTo = vKdBuilt.y, kdOver = vKdBuilt.x, kdAway = length( cameraPosition - vKdWorld ), kdThin = 0.0007 * kdAway;
		vec3 kdStain = texture2D( kdNoise, vec2( vKdLane.y * 0.11 + kdOver * 0.07, kdUpTo * 0.045 ) ).rgb, kdWide = texture2D( kdNoise, vec2( vKdLane.y * 0.017, kdOver * 0.05 + 0.37 ) ).rgb;
		if ( kdPart < ${f(CONCRETE + 0.5)} ) {
			// Concrete, cast in lengths of 5 m; rain has run down it.
			float kdJoint = abs( mod( vKdLane.y, 5.0 ) - 2.5 );
			diffuseColor.rgb = vec3( 0.43, 0.425, 0.405 ) * ( 0.72 + 0.4 * kdStain.r ) * ( 0.88 + 0.24 * kdWide.g ) * mix( 0.55, 1.0, smoothstep( 0.015, 0.035, kdJoint + kdThin * 0.5 ) );
		} else if ( kdPart < ${f(PANEL + 0.5)} ) {
			// Light panels a sweeper truck washes, less so at the foot; a dark band on top of them.
			vec2 kdCell = vec2( abs( mod( vKdLane.y, 1.25 ) - 0.625 ), abs( mod( kdUpTo - 0.9, 0.9 ) - 0.45 ) );
			float kdSeam = max( smoothstep( 0.61 - kdThin, 0.62, kdCell.x ), smoothstep( 0.435 - kdThin, 0.445, kdCell.y ) ) * smoothstep( 90.0, 30.0, kdAway );
			diffuseColor.rgb = mix( vec3( 0.6, 0.61, 0.58 ), vec3( 0.07, 0.17, 0.2 ), smoothstep( 3.24, 3.26, kdUpTo ) ) * ( 0.84 + 0.26 * kdStain.g ) * mix( 0.62, 1.0, smoothstep( 0.9, 1.9, kdUpTo + 0.7 * kdStain.r ) ) * ( 1.0 - 0.5 * kdSeam );
			// The way out, every 50 m: a green sign that shines.
			vec2 kdSign = abs( vec2( mod( vKdLane.y, 50.0 ) - 25.0, kdUpTo - 2.45 ) );
			if ( kdSign.x < 0.55 && kdSign.y < 0.24 ) { float kdFigure = step( kdSign.x, 0.13 ) * step( kdSign.y, 0.17 ); diffuseColor.rgb = vec3( 0.03, 0.3, 0.13 ); kdBurns = - 0.35 - 0.9 * kdFigure; }
		} else if ( kdPart < ${f(VAULT + 0.5)} ) {
			// The vault: rough concrete, darkened by exhaust, with a joint every 5 m.
			float kdJoint = abs( mod( vKdLane.y, 5.0 ) - 2.5 );
			diffuseColor.rgb = vec3( 0.27, 0.26, 0.24 ) * ( 0.68 + 0.5 * kdStain.r ) * ( 0.85 + 0.3 * kdWide.g ) * mix( 0.5, 1.0, smoothstep( 0.03, 0.06, kdJoint + kdThin * 0.5 ) );
		} else if ( kdPart < ${f(LAMP + 0.5)} ) {
			// The lamps, and the tray that carries their cables between them.
			float kdLong = abs( mod( vKdLane.y, ${f(TUBE_LAMP.spacing)} ) - ${f(TUBE_LAMP.spacing / 2)} );
			kdBurns = smoothstep( 0.95, 0.85, kdLong );
			diffuseColor.rgb = vec3( 0.12 );
		} else if ( kdPart < ${f(STONE + 0.5)} ) {
			// Blocks of stone in courses, each one of another grey, moss on some; a paler course on top.
			float kdRow = floor( kdUpTo / 0.62 ), kdAcross = kdOver / 1.3 + 0.5 * mod( kdRow, 2.0 ) + 0.2 * fract( sin( kdRow * 12.9 ) * 437.6 );
			vec2 kdBlock = vec2( abs( fract( kdAcross ) - 0.5 ) * 1.3, abs( fract( kdUpTo / 0.62 ) - 0.5 ) * 0.62 );
			float kdDie = fract( sin( dot( vec2( floor( kdAcross ), kdRow ), vec2( 12.99, 78.23 ) ) ) * 437.58 ), kdMortar = max( smoothstep( 0.625 - kdThin, 0.64, kdBlock.x ), smoothstep( 0.285 - kdThin, 0.3, kdBlock.y ) ) * smoothstep( 160.0, 50.0, kdAway );
			vec3 kdGrain = texture2D( kdNoise, vec2( kdOver * 0.31 + vKdLane.y * 0.3, kdUpTo * 0.31 ) ).rgb;
			diffuseColor.rgb = mix( vec3( 0.36, 0.35, 0.33 ), vec3( 0.29, 0.29, 0.3 ), fract( kdDie * 7.1 ) ) * ( 0.76 + 0.42 * kdDie ) * ( 0.7 + 0.6 * kdGrain.b );
			diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.5, 0.49, 0.46 ) * ( 0.8 + 0.4 * kdGrain.g ), smoothstep( 12.38, 12.42, kdUpTo ) );
			diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.14, 0.17, 0.07 ), 0.5 * smoothstep( 0.52, 0.68, kdStain.g * 0.6 + kdGrain.r * 0.4 ) * smoothstep( 6.0, 0.0, kdUpTo ) );
			diffuseColor.rgb *= 1.0 - 0.55 * kdMortar;
		} else if ( kdPart < ${f(RAILING + 0.5)} ) {
			// A railing of steel pipes: only they are drawn, never thinner than about a pixel.
			float kdPost = abs( mod( vKdLane.y, 2.5 ) - 1.25 ), kdPipe = min( abs( kdUpTo - 1.19 ) - 0.02, abs( mod( kdUpTo, 0.36 ) - 0.18 ) );
			if ( kdPost > 0.04 + kdThin && kdPipe > 0.025 + kdThin ) discard;
			diffuseColor.rgb = vec3( 0.42, 0.45, 0.47 ) * ( 0.8 + 0.4 * kdStain.g );
		} else diffuseColor.rgb = vec3( 0.0 ); // (${DARK}: where the road built so far ends inside a tunnel)
	}
	#endif
`;
