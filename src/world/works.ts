// Tunnels and high bridges: where they stand, and how far inside a tunnel a place is. Every pass through the mountains has
// one of each (two bridges where a race gate leaves no room for the tunnel), now and then a canyon has a short tunnel. A pure function of the road's seed and the distance along it, so
// everybody drives through the same ones: whole-number hashes and + - * / only. They take whole chunks (100 m), far enough
// from the ends of their country that no other one is mixed into the land there.
import { hashInts, unit } from '../core/prng';
import { gateZ, RACE_LENGTHS } from '../game/race';
import { CANYON, intoPass, kindOf, passOf, regionAt, regionStart, ROUND } from './regions';

export const OPEN = 0, TUNNEL = 1, BRIDGE = 2;
export interface Work {
  kind: number; from: number; to: number;
  /** A bridge: how far below its road the floor of the valley lies, m, and whether a river runs there. */
  depth: number; river: boolean;
}
const newWork = (): Work => ({ kind: OPEN, from: 0, to: 0, depth: 0, river: false });

const CHUNK = 100;
/** Daylight reaches this far into a tunnel, m. */
export const MOUTH = 25;
/** Inside a tunnel is what lies no further from the middle of the road than this, m: the lining stands at 13.65. */
export const TUBE_HALF = 14;

/** A gate of a race (race.ts) and the signs before it need open sky: whether a tunnel from here to there leaves them that. */
function clearOfGates(from: number, to: number): boolean {
  for (const km of RACE_LENGTHS) if (km > 0) for (let before = 0; before <= 1000; before += 500) { const z = gateZ(km) - before; if (z > from - 40 && z < to + 40) return false; }
  return true;
}

/** Put a tunnel of up to `long` chunks at one of `places` starts from `first` on, the `pick`th first; shorter where a gate is in the way. False: nowhere. */
function dig(w: Work, first: number, places: number, pick: number, long: number): boolean {
  for (let n = long; n >= 2; n--) for (let i = 0; i < places; i++) {
    const from = first + ((pick + i) % places) * CHUNK, to = from + n * CHUNK;
    if (!clearOfGates(from, to)) continue;
    w.kind = TUNNEL; w.from = from; w.to = to; w.depth = 0; w.river = false;
    return true;
  }
  return false;
}

/** What stands in region `n`: at most two. The last few regions asked for are kept. */
interface Built { seed: number; n: number; count: number; readonly works: readonly [Work, Work] }
const KEPT = 8;
const kept: readonly Built[] = Array.from({ length: KEPT }, () => ({ seed: Number.NaN, n: -1, count: 0, works: [newWork(), newWork()] as const }));

function builtIn(seed: number, n: number): Built {
  const b = kept[n & (KEPT - 1)];
  if (b.n === n && b.seed === seed) return b;
  b.n = n; b.seed = seed; b.count = 0;
  const pass = passOf(seed, n);
  if (pass >= 0) {
    // (A region starts at 50 m past a full hundred.) The first stands in the first half of the pass, the second in the other: 300 m apart at least.
    const u = (k: number): number => unit(hashInts(seed, 851, pass, k)), start = regionStart(pass) + 250, tunnelFirst = u(0) < 0.5;
    for (let i = 0; i < 2; i++) {
      const w = b.works[i], first = start + i * 1000, places = i === 0 ? 3 : 4, pick = Math.floor(u(1 + i * 4) * places);
      if ((i === 0) === tunnelFirst && dig(w, first, places, pick, 2 + Math.floor(u(2 + i * 4) * 4))) continue;
      w.kind = BRIDGE; w.from = first + pick * CHUNK; w.to = w.from + (2 + Math.floor(u(2 + i * 4) * 3)) * CHUNK;
      w.depth = (w.to - w.from > 200 ? 40 : 34) + 14 * u(3 + i * 4); w.river = u(4 + i * 4) < 0.7;
    }
    b.count = 2;
  } else if (n >= 2 && kindOf(seed, n) === CANYON && unit(hashInts(seed, 852, n, 0)) < 0.45) {
    if (dig(b.works[0], regionStart(n) + 350, 4, Math.floor(unit(hashInts(seed, 852, n, 1)) * 4), 2)) b.count = 1;
  }
  return b;
}

/** The tunnel or bridge that reaches from `reach` metres before `z` to `reach` metres after it, or null. (Not to be kept: it is filled anew.) `reach` up to 150: they stand at least that far from other countries. */
export function workNear(seed: number, z: number, reach: number): Work | null {
  if (z < 0) return null;
  const b = builtIn(seed, regionAt(z));
  for (let i = 0; i < b.count; i++) { const w = b.works[i]; if (z >= w.from - reach && z <= w.to + reach) return w; }
  return null;
}

/** What the 100 m from `z0` on are: OPEN, TUNNEL or BRIDGE. */
export function chunkKind(seed: number, z0: number): number {
  const w = workNear(seed, z0 + CHUNK / 2, 0);
  return w === null ? OPEN : w.kind;
}

/** Whether `z` lies in a tunnel (`beyond` metres longer at both ends). */
export function inTunnel(seed: number, z: number, beyond = 0): boolean {
  const w = workNear(seed, z, beyond);
  return w !== null && w.kind === TUNNEL;
}

/** How much of the sky a tunnel hides at `z`: 0 in the open and at its mouths, 1 from MOUTH metres inside on. */
export function coverAt(seed: number, z: number): number {
  const w = workNear(seed, z, 0);
  if (w === null || w.kind !== TUNNEL) return 0;
  const t = Math.min(1, Math.min(z - w.from, w.to - z) / MOUTH);
  return t * t * (3 - 2 * t);
}

/** How far below the road the ground can lie beside it at `z`, m: a valley under a bridge, a slope in the mountains. */
export function fallAt(seed: number, z: number): number {
  const w = workNear(seed, z, 60);
  return w !== null && w.kind === BRIDGE ? w.depth : intoPass(seed, z) > 0 ? 25 : 0;
}

/** Tunnels (or bridges) shown at once: the shaders know the two nearest. */
export const NEAR_WORKS = 2;
/** The nearest of a kind that lie within `reach` metres of `z`, their ends written into `out` (from, to, from, to); returns how many. Allocates nothing. */
export function worksAround(seed: number, kind: number, z: number, reach: number, out: Float64Array): number {
  let n = 0, far0 = 0;
  for (let r = Math.max(0, regionAt(z - reach - 5 * CHUNK)); r <= regionAt(z + reach); r++) {
    const b = builtIn(seed, r);
    for (let i = 0; i < b.count; i++) {
      const { from, to, kind: is } = b.works[i];
      // (Both regions of a pass know both of its works: each counts where it begins.)
      if (is !== kind || regionAt(from) !== r || to < z - reach || from > z + reach) continue;
      const far = Math.max(0, from - z, z - to);
      if (n === 0) { out[0] = from; out[1] = to; far0 = far; n = 1; continue; }
      if (far < far0) { out[2] = out[0]; out[3] = out[1]; out[0] = from; out[1] = to; far0 = far; n = 2; continue; }
      if (n < NEAR_WORKS || far < Math.max(0, out[2] - z, z - out[3])) { out[2] = from; out[3] = to; n = 2; }
    }
  }
  return n;
}

/** The first pass, tunnel and bridge of a road (for checks and pictures): their z, or -1. */
export function firstWorks(seed: number): { pass: number; tunnel: number; bridge: number } {
  const out = { pass: -1, tunnel: -1, bridge: -1 };
  for (let n = 0; n < 2 * ROUND; n++) {
    if (out.pass < 0 && passOf(seed, n) >= 0) out.pass = regionStart(passOf(seed, n));
    const b = builtIn(seed, n);
    for (let i = 0; i < b.count; i++) { const w = b.works[i]; if (w.kind === TUNNEL && out.tunnel < 0) out.tunnel = w.from; if (w.kind === BRIDGE && out.bridge < 0) out.bridge = w.from; }
  }
  return out;
}
