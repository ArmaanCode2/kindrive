// What is special about sitting in one of the players' cars: where its displays and mirrors are, what the displays show, where
// the hands hold the wheel. The shapes themselves come from the car's model (playerModels.ts). One file for each car; places are
// car-local, +X left (the driver's side), +Z ahead, heights above the road, metres.
import type { Road } from '../../world/road';

export type P3 = readonly [number, number, number];

/** What the displays can show. */
export interface DashState {
  speedKmh: number; gear: number; rpm: number; redline: number; distanceKm: number; mph: boolean; hazard: boolean;
  /** The road, where the car is along it, and where the others are (`others`: metres along the road, colour), `count` of them. */
  road: Road | null; z: number; others: readonly { z: number; color: number }[]; count: number;
}

/** A display or a dial: a flat piece of the car's one picture. `lean`: rad, its top away from the driver; `turn`: rad, its face to the left. */
export interface Screen {
  at: P3; width: number; height: number; lean: number; turn?: number;
  /** Which part of the picture it shows, in pixels of it: left, top, width, height. */
  shows: readonly [number, number, number, number];
}

/** A mirror's glass: its middle, size, how far it is turned (rad; on the doors a negative number turns it to the driver) and leans. */
export interface Glass { at: P3; width: number; height: number; turn: number; lean?: number }

export interface CarInside {
  /** Where the hands hold the steering wheel: left and right, angles from the car's left up over the top (rad); how far from its middle (shares of its radius); how far it turns at full steering, rad. */
  hands: readonly [number, number]; grip: number; lock: number;
  /** Size of the picture all displays share, pixels, and what is drawn on it (at most 12 times a second). */
  picture: readonly [number, number];
  screens: readonly Screen[];
  /** Lights on the steering wheel that come on one after the other with the revs, as shares of the red line, first and last; size; where each is from the middle of the wheel (- is toward the driver), metres. */
  revLights?: { from: number; to: number; wide: number; high: number; each: readonly { at: P3; color: number }[] };
  draw(g: CanvasRenderingContext2D, s: DashState): void;
  mirror: Glass;
  /** The left door mirror; the right one is its mirror image. */
  doorMirror: Glass;
  /** The camera sits this much higher than the eyes, metres: more road, less dash. */
  raise: number;
  /** The wipers lie this much further down the windscreen than usual, m. */
  wipers?: number;
  /** The roof as the sun meets it: height, half its width, rear end, front end (the top of the windscreen). */
  roof: readonly [number, number, number, number];
  /** Lower edge of the side windows, and half the width of the car there. */
  sill: number; side: number;
  /** Thin lines of light in the cabin: their colour and height; null: it has none. */
  glow: { color: number; height: number } | null;
  /** Metal shows inside: what is painted there (`surface.w` of its points) takes the colour of the car. The other cars keep the colours they are made with. */
  painted?: boolean;
}
