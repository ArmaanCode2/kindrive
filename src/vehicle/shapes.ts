// How big each car is, measured on the models they are made from. Plain numbers: physics, network code and drawing all read them.
// Car-local: +Z ahead, +X left, z = 0 the middle of the car; heights above the road here, but for the seats: those are given
// from the physics body's origin (ORIGIN above the road, the same for every car, so a place on the network means the same).
import type { V3 } from '../game/body';
import type { CarId } from './cars';

/** The physics body's origin above the road, metres (simulation.ts, BODY_ORIGIN_HEIGHT). */
export const ORIGIN = 0.57;

/** A wheel as it is drawn: radius, width, how far out its middle is, and where along the car. */
export interface WheelShape { radius: number; width: number; x: number; z: number }

export interface CarShape {
  /** Outer size; the width is without the mirrors. */
  length: number;
  width: number;
  height: number;
  /** The box others hit: its lower and upper edge. Its length and width are those of the car. */
  low: number;
  high: number;
  front: WheelShape;
  rear: WheelShape;
  /** Hip points: driver, front passenger, behind the driver, behind the passenger. */
  seats: readonly V3[];
}

const seats = (x: number, y: number, z: number, backX: number, backY: number, backZ: number): readonly V3[] => [[x, y, z], [-x, y, z], [backX, backY, backZ], [-backX, backY, backZ]];

export const SHAPES: Readonly<Record<CarId, CarShape>> = {
  swift: {
    length: 3.86, width: 1.735, height: 1.495, low: 0.42, high: 1.25,
    front: { radius: 0.299, width: 0.19, x: 0.764, z: 1.133 }, rear: { radius: 0.299, width: 0.19, x: 0.764, z: -1.317 },
    seats: seats(0.335, 0.02, -0.39, 0.33, 0.04, -1.08),
  },
  fortuner: {
    length: 4.795, width: 1.855, height: 1.835, low: 0.46, high: 1.6,
    front: { radius: 0.383, width: 0.266, x: 0.753, z: 1.357 }, rear: { radius: 0.383, width: 0.266, x: 0.753, z: -1.365 },
    seats: seats(0.38, 0.3, -0.3, 0.38, 0.34, -1.15),
  },
  brz: {
    length: 4.265, width: 1.775, height: 1.31, low: 0.4, high: 1.1,
    front: { radius: 0.316, width: 0.239, x: 0.766, z: 1.275 }, rear: { radius: 0.316, width: 0.244, x: 0.772, z: -1.296 },
    seats: seats(0.357, -0.115, -0.4, 0.32, -0.14, -1.05),
  },
  porsche: {
    length: 4.62, width: 2.03, height: 1.27, low: 0.4, high: 1.1,
    front: { radius: 0.3405, width: 0.33, x: 0.832, z: 1.301 }, rear: { radius: 0.352, width: 0.35, x: 0.829, z: -1.215 },
    seats: seats(0.3, -0.17, -0.38, 0.3, -0.18, -1.02),
  },
  m8: {
    length: 4.866, width: 1.9, height: 1.386, low: 0.4, high: 1.15,
    front: { radius: 0.35, width: 0.285, x: 0.809, z: 1.477 }, rear: { radius: 0.354, width: 0.295, x: 0.799, z: -1.349 },
    seats: seats(0.39, -0.04, -0.36, 0.31, -0.03, -1),
  },
  scorpio: {
    length: 4.673, width: 1.867, height: 1.847, low: 0.46, high: 1.6,
    front: { radius: 0.38, width: 0.265, x: 0.787, z: 1.479 }, rear: { radius: 0.38, width: 0.265, x: 0.787, z: -1.273 },
    seats: seats(0.38, 0.29, -0.24, 0.36, 0.32, -1.07),
  },
  alto: {
    length: 3.445, width: 1.49, height: 1.46, low: 0.4, high: 1.22,
    front: { radius: 0.256, width: 0.152, x: 0.647, z: 1.101 }, rear: { radius: 0.256, width: 0.152, x: 0.647, z: -1.261 },
    seats: seats(0.295, -0.02, -0.32, 0.3, 0.015, -0.98),
  },
  wrangler: {
    length: 4.22, width: 1.873, height: 1.8, low: 0.5, high: 1.6,
    front: { radius: 0.408, width: 0.257, x: 0.787, z: 1.385 }, rear: { radius: 0.408, width: 0.257, x: 0.787, z: -1.046 },
    seats: seats(0.385, 0.3, -0.36, 0.33, 0.33, -1.04),
  },
  nano: {
    length: 3.09, width: 1.496, height: 1.654, low: 0.4, high: 1.35,
    front: { radius: 0.242, width: 0.133, x: 0.655, z: 1.057 }, rear: { radius: 0.242, width: 0.148, x: 0.652, z: -1.21 },
    seats: seats(0.315, 0.11, -0.17, 0.305, 0.12, -0.915),
  },
  ferrari: {
    length: 4.69, width: 2.04, height: 1.14, low: 0.38, high: 1,
    front: { radius: 0.344, width: 0.269, x: 0.845, z: 1.196 }, rear: { radius: 0.362, width: 0.356, x: 0.851, z: -1.451 },
    seats: seats(0.315, -0.215, -0.24, 0.28, -0.239, -0.8),
  },
  m4: {
    length: 4.868, width: 2.0, height: 1.34, low: 0.4, high: 1.13,
    front: { radius: 0.332, width: 0.275, x: 0.8655, z: 1.4915 }, rear: { radius: 0.339, width: 0.288, x: 0.8595, z: -1.2965 },
    // (Its passenger's seat is pushed back a little further.)
    seats: [[0.366, -0.11, -0.28], [-0.366, -0.11, -0.355], [0.31, -0.09, -1.05], [-0.31, -0.09, -1.05]],
  },
  amg: {
    length: 4.645, width: 2.04, height: 1.24, low: 0.38, high: 1.08,
    front: { radius: 0.342, width: 0.3, x: 0.862, z: 1.347 }, rear: { radius: 0.355, width: 0.31, x: 0.862, z: -1.283 },
    seats: seats(0.374, -0.265, -0.54, 0.33, -0.22, -1.25),
  },
};

/** Half the length and the width of a car, as others meet it. */
export const halfLength = (id: CarId): number => SHAPES[id].length / 2;
export const halfWidth = (id: CarId): number => SHAPES[id].width / 2;
