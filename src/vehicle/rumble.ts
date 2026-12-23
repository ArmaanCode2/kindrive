// What the driver feels through the wheel (or the gamepad): the grooves beside the outer lines, a slide, a rail, a hit.
// Pure functions, once a frame.
import { ROAD } from '../world/road';

/** The grooves: this far outside the line at the edge of the lanes, m from its middle, on both sides of our carriageway. */
export const GROOVES = { from: 0.12, to: 0.58 } as const;
/** Half a tyre's width: with one edge on the grooves it only half sings. */
const TYRE = 0.11;

/** How much of the tyres on one side runs over the grooves, 0..1. `offset`: from the middle of the road, m; `half`: middle of the car to its tyres. */
export function onGrooves(offset: number, half: number): number {
  const d = Math.abs(offset), out = ROAD.innerEdge + ROAD.lanes * ROAD.laneWidth;
  return Math.max(band(d + half, out + GROOVES.from, out + GROOVES.to), band(d - half, ROAD.innerEdge - GROOVES.to, ROAD.innerEdge - GROOVES.from));
}

function band(at: number, from: number, to: number): number {
  return Math.min(1, Math.max(0, Math.min(at + TYRE - from, to - (at - TYRE)) / (2 * TYRE)));
}

/**
 * The air a truck or a bus pushes aside as you go by, -1..1 (positive: you are pushed to the left): away from it as your nose
 * comes up to its tail, then in towards it alongside. `dz`, `dx`: its middle from yours, ahead and to the left, m;
 * `halfLengths`, `halfWidths`: of both together; `faster`: how much faster than it you are, `speed`: yours, m/s.
 */
export function truckAir(dz: number, dx: number, halfLengths: number, halfWidths: number, faster: number, speed: number): number {
  const p = dz / halfLengths, gap = Math.abs(dx) - halfWidths;
  if (p > 1.6 || p < -1.2 || gap > 2.5 || gap < -0.2 || faster < 2) return 0;
  const near = Math.min(1, 1 - gap / 2.5), fast = Math.min(1, Math.max(0, (speed - 20) / 35));
  return -Math.sign(dx) * (Math.exp(-10 * (p - 0.9) * (p - 0.9)) - 0.7 * Math.exp(-10 * p * p)) * near * fast;
}

export interface Felt { grooves: number; speed: number; slide: number; scrub: number; scrape: number; shove: number; airborne: boolean }

/** The two motors of a gamepad, 0..1: the big slow one and the small fast one. */
export function gamepadShake(f: Readonly<Felt>, out: { strong: number; weak: number }): { strong: number; weak: number } {
  const v = Math.min(1, Math.abs(f.speed) / 30), down = f.airborne ? 0 : 1;
  out.strong = Math.min(1, down * v * 0.45 * f.grooves + 0.55 * f.scrape * v + 0.25 * Math.abs(f.shove));
  out.weak = Math.min(1, down * v * (0.6 * f.grooves + 0.35 * Math.max(0, f.slide - 0.15) + 0.18 * f.scrub) + 0.4 * f.scrape * v);
  return out;
}
