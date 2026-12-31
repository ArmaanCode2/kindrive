// The paints of the sports cars that have one of their own: polished like that of the cars with pictures (KD_GLOSS in worldShading.ts), but without any
// picture: a colour, a layer of metal flakes or none, and clear lacquer over it. The same for every player, whoever drives the car.
// - The colour travels as every car's does, with each car (playerColors.ts, worn). What else makes a paint is a few numbers for all cars of that kind.
// - The flakes are one small tile, made here when it is first needed: no file. It lies on the car itself, so it goes where the car goes, and it is gone
//   before a flake is smaller than a pixel: nothing sparkles or crawls. Low goes without.
import * as THREE from 'three';
import { Rng } from '../core/prng';
import type { CarId } from '../vehicle/cars';

interface Paint {
  color: number;
  /** How much of the layer under the lacquer is metal, and how rough that is. */
  metal: number; rough: number;
  /** How strongly its flakes glint, 0: a solid paint. */
  flakes: number;
  /** The colour seen at a flat angle, and how much of it: pearl and candy have a second one. */
  edge: number; turn: number;
}
/** World Rally Blue, racing yellow, Isle of Man green, Rosso Magma. */
export const PAINTS: Partial<Record<CarId, Paint>> = {
  brz: { color: 0x0044b4, metal: 0.85, rough: 0.21, flakes: 0.7, edge: 0x4a20d8, turn: 0.22 },
  porsche: { color: 0xffca00, metal: 0.7, rough: 0.24, flakes: 0, edge: 0xffa000, turn: 0 },
  m8: { color: 0x014a26, metal: 0.9, rough: 0.21, flakes: 1, edge: 0x02301c, turn: 0.4 },
  ferrari: { color: 0xdc0e00, metal: 0.85, rough: 0.2, flakes: 0.5, edge: 0x8a0010, turn: 0.4 },
};
/** The cars that have one. */
export const GLOSSY = Object.keys(PAINTS) as readonly CarId[];

export interface PaintUniforms { kdPaint: THREE.IUniform<THREE.Vector3>; kdPaintEdge: THREE.IUniform<THREE.Vector4>; kdFlakeTile: THREE.IUniform<THREE.Texture> }
const own = new Map<CarId, PaintUniforms>();
/** The numbers of a car's paint for the shaders; null: it wears its driver's colour, as most do. */
export function paintOf(id: CarId): PaintUniforms | null {
  const p = PAINTS[id];
  if (!p) return null;
  let u = own.get(id);
  if (!u) {
    const e = new THREE.Color(p.edge);
    own.set(id, (u = { kdPaint: { value: new THREE.Vector3(p.metal, p.rough, p.flakes) }, kdPaintEdge: { value: new THREE.Vector4(e.r, e.g, e.b, p.turn) }, kdFlakeTile: { value: flakeTile() } }));
  }
  return u;
}

/** The tile: pixels, and metres it covers. A flake is about two pixels wide: larger than life, or nobody would ever see one. */
export const FLAKES = { size: 256, tile: 0.16 } as const;
/** Each flake lies a little askew, its own way (R, G, B: 0.5 is straight), and catches so much light (A). */
export function flakePixels(seed: number): Uint8Array {
  const n = FLAKES.size, cells = n / 2, rng = new Rng(seed), px = new Uint8Array(n * n * 4), at = new Float32Array(cells * cells * 6);
  for (let i = 0; i < at.length; i += 6) {
    at[i] = rng.next(); at[i + 1] = rng.next();
    // (Most lie nearly flat, a few stand out.)
    for (let k = 2; k < 5; k++) at[i + k] = (rng.next() + rng.next() + rng.next()) / 1.5 - 1;
    at[i + 5] = rng.next();
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x + 0.5) / 2, v = (y + 0.5) / 2, cx = Math.floor(u), cy = Math.floor(v); let best = 9, from = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const k = (((cy + j + cells) % cells) * cells + ((cx + i + cells) % cells)) * 6, du = cx + i + at[k] - u, dv = cy + j + at[k + 1] - v, d = du * du + dv * dv;
      if (d < best) { best = d; from = k; }
    }
    const o = (y * n + x) * 4;
    for (let k = 0; k < 3; k++) px[o + k] = Math.round(127.5 + 127.5 * at[from + 2 + k]);
    px[o + 3] = Math.round(255 * at[from + 5]);
  }
  return px;
}
let tile: THREE.DataTexture | null = null;
function flakeTile(): THREE.DataTexture {
  if (tile) return tile;
  tile = new THREE.DataTexture(flakePixels(20261231), FLAKES.size, FLAKES.size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping; tile.minFilter = THREE.LinearMipmapLinearFilter; tile.magFilter = THREE.LinearFilter; tile.generateMipmaps = true; tile.needsUpdate = true;
  return tile;
}

// ------------------------------------------------------------------ in the shaders

/** kdPaint: metal, roughness, flakes; kdPaintEdge: the colour at a flat angle and how much of it. (In both halves: the corners of the car's paint take metal and roughness from here.) */
export const PAINT_UNIFORMS = /* glsl */`
uniform vec3 kdPaint;
uniform vec4 kdPaintEdge;
`;
/** What of a point is the car's own paint goes on top of its lacquer (1 is all of that): so it needs no number of its own from corner to pixel. */
export const PAINT_MADE = /* glsl */`
	#ifdef KD_COAT
	vKdMade = vec4( surface.x + surface.w, mix( finish.xy, kdPaint.xy, surface.w ), finish.z );
	#endif
`;
/** kdFlakesAt: the flakes at the place p on the car, which runs on by px and py from pixel to pixel: which way each leans and how bright it is (w), all -1 to 1; seen: 0 where they are too fine to see. */
export const FLAKE_PARS = /* glsl */`${PAINT_UNIFORMS}
uniform sampler2D kdFlakeTile;
vec4 kdFlakesAt( vec3 p, vec3 px, vec3 py, out float seen ) {
	float fine = 0.5 * log2( max( dot( px, px ), dot( py, py ) ) + 1e-20 );
	seen = clamp( - 8.3 - fine, 0.0, 1.0 );
	if ( seen <= 0.0 ) return vec4( 0.0 );
	vec3 face = abs( cross( px, py ) );
	vec2 at = face.y > max( face.x, face.z ) ? p.xz : face.x > face.z ? p.zy : p.xy;
	return textureLod( kdFlakeTile, at * ${(1 / FLAKES.tile).toFixed(4)}, fine + ${Math.log2(FLAKES.size / FLAKES.tile).toFixed(3)} ) * 2.0 - 1.0;
}
`;
/** First of all in a fragment, before a pixel can be left out: from there on how things run on over the screen is not known. */
export const FLAKE_STEPS = /* glsl */`
	vec3 kdFlakeX = dFdx( vViewPosition ), kdFlakeY = dFdy( vViewPosition );
`;
