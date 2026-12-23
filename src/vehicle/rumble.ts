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

export interface Felt { grooves: number; speed: number; slide: number; scrape: number; gas: number; airborne: boolean }

/** The two motors of a gamepad, 0..1: the big slow one and the small fast one. */
export function gamepadShake(f: Readonly<Felt>, out: { strong: number; weak: number }): { strong: number; weak: number } {
  const v = Math.min(1, Math.abs(f.speed) / 30), down = f.airborne ? 0 : 1;
  out.strong = Math.min(1, down * v * 0.45 * f.grooves + 0.55 * f.scrape * v);
  out.weak = Math.min(1, down * v * (0.6 * f.grooves + 0.35 * Math.max(0, f.slide - 0.15)) + 0.4 * f.scrape * v);
  return out;
}
