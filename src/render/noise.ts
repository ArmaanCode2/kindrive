// One small tiling noise texture for clouds, puddles, ripples and drops: R and G are two soft cloud-like fields, B is
// a fine one, A is plain random values. Made once at the start (about 20 ms) instead of downloaded.
import * as THREE from 'three';
import { Rng } from '../core/prng';

export const NOISE_SIZE = 256;

/** Tiling soft noise, 0..1, `octaves` layers from `cells` cells across. */
function field(rng: Rng, cells: number, octaves: number): Float32Array {
  const n = NOISE_SIZE, out = new Float32Array(n * n);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++, cells *= 2, amp *= 0.5) {
    const grid = new Float32Array(cells * cells);
    for (let i = 0; i < grid.length; i++) grid[i] = rng.next();
    total += amp;
    for (let y = 0; y < n; y++) {
      const gy = (y * cells) / n, y0 = Math.floor(gy), fy = gy - y0, sy = fy * fy * (3 - 2 * fy), y1 = (y0 + 1) % cells;
      for (let x = 0; x < n; x++) {
        const gx = (x * cells) / n, x0 = Math.floor(gx), fx = gx - x0, sx = fx * fx * (3 - 2 * fx), x1 = (x0 + 1) % cells;
        const a = grid[y0 * cells + x0], b = grid[y0 * cells + x1], c = grid[y1 * cells + x0], d = grid[y1 * cells + x1];
        out[y * n + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

export function noisePixels(seed: number): Uint8Array {
  const rng = new Rng(seed);
  const a = field(rng, 4, 6), b = field(rng, 8, 5), c = field(rng, 32, 3);
  const px = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
  for (let i = 0; i < a.length; i++) {
    px[i * 4] = a[i] * 255;
    px[i * 4 + 1] = b[i] * 255;
    px[i * 4 + 2] = c[i] * 255;
    px[i * 4 + 3] = rng.next() * 256;
  }
  return px;
}

let texture: THREE.DataTexture | null = null;
/** The shared texture. */
export function noiseTexture(): THREE.DataTexture {
  if (texture) return texture;
  texture = new THREE.DataTexture(noisePixels(20261222), NOISE_SIZE, NOISE_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
