// Which street lamps along the road do not burn: about one post in seven, now and then two in a row, never three. It comes from
// the road's seed and the number of the post alone, so everyone sees the same ones dark, today and after a reload.
import { hash32, unit } from '../core/prng';

/** So many posts are broken by themselves; a third one in a row burns all the same, which leaves one in seven. */
const BROKEN = 0.146;

const broken = (seed: number, n: number): boolean => unit(hash32((hash32((seed | 0) ^ 0x1a3b) + Math.imul(n, 0x9e3779b1)) | 0)) < BROKEN;

/** Post `n` stands 25 m into the n-th stretch of 50 m (LAMP in worldShading.ts). Allocates nothing. */
export const lampOff = (seed: number, n: number): boolean => broken(seed, n) && !(broken(seed, n - 1) && broken(seed, n - 2));
