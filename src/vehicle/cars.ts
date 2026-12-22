// The three cars you can choose (P6): same body, seats and size, different engine, tyres, springs and balance.
// Mass stays close to 1,200 kg, so a hit costs about the same speed in each. Targets (tests/vehicle/cars.test.ts):
// temp/kindrive-plan.md, section P6.
import type { EngineSpec } from './drivetrain';

export type CarId = 'hatchback' | 'sedan' | 'sports';
export const CAR_IDS: readonly CarId[] = ['hatchback', 'sedan', 'sports'];
/** The car of that name (from storage), if there is one. */
export const carNamed = (name: string | null | undefined): CarId | undefined => CAR_IDS.find((id) => id === name);

export const DEFAULT_CAR: CarId = 'sedan';

export interface CarSpec {
  id: CarId;
  label: string;
  mass: number;
  /** Centre of mass from the body origin, m: height (the origin is 0.58 m above the road) and forward. */
  comY: number;
  comZ: number;
  driven: 'front' | 'rear';
  engine: EngineSpec;
  /** Electronic limit, m/s. */
  topSpeed: number;
  /** Tyre friction front and rear at the weight they carry standing, and the best slip angle (its tangent). */
  gripFront: number;
  gripRear: number;
  peakSide: number;
  /** Spring rate per kilo of car (Rapier's unit), and damping in and out. */
  spring: number;
  bump: number;
  rebound: number;
  /** Anti-roll bars front and rear, N per metre of left/right difference. */
  rollFront: number;
  rollRear: number;
  /** Brake torque of all wheels together, N m, and the front wheels' share. */
  brakes: number;
  brakeFront: number;
  /** Air drag and downforce, N per (m/s)2, and the front wheels' share of the downforce. */
  drag: number;
  downforce: number;
  downFront: number;
  /** How hard the driven wheels are tied together, N m per rad/s of difference (0: they turn freely). */
  lock: number;
}

export const CARS: Readonly<Record<CarId, CarSpec>> = {
  hatchback: {
    id: 'hatchback', label: 'Hatchback', mass: 1100, comY: -0.1, comZ: 0.24, driven: 'front',
    engine: { torque: 166, idle: 850, redline: 6400, gears: [13.6, 7.9, 5.4, 4.05, 3.2], reverse: 13, shiftTime: 0.22, inertia: 0.1, efficiency: 0.9 },
    topSpeed: 54, gripFront: 1.04, gripRear: 1.07, peakSide: 0.1, spring: 32, bump: 2.6, rebound: 3.4, rollFront: 9000, rollRear: 12000,
    brakes: 5600, brakeFront: 0.7, drag: 0.42, downforce: 0.7, downFront: 0.45, lock: 0,
  },
  sedan: {
    id: 'sedan', label: 'Sedan', mass: 1200, comY: -0.13, comZ: 0.08, driven: 'rear',
    engine: { torque: 262, idle: 800, redline: 6600, gears: [12.6, 7.7, 5.3, 4.0, 3.2, 2.7], reverse: 12, shiftTime: 0.17, inertia: 0.13, efficiency: 0.9 },
    topSpeed: 61, gripFront: 1.12, gripRear: 1.13, peakSide: 0.095, spring: 34, bump: 2.8, rebound: 3.6, rollFront: 13000, rollRear: 10000,
    brakes: 6600, brakeFront: 0.66, drag: 0.44, downforce: 1.2, downFront: 0.44, lock: 25,
  },
  sports: {
    id: 'sports', label: 'Sports car', mass: 1250, comY: -0.17, comZ: -0.06, driven: 'rear',
    engine: { torque: 400, idle: 900, redline: 7600, gears: [12.2, 7.9, 5.8, 4.6, 3.8, 3.2], reverse: 12, shiftTime: 0.09, inertia: 0.12, efficiency: 0.92 },
    topSpeed: 66.5, gripFront: 1.18, gripRear: 1.19, peakSide: 0.085, spring: 46, bump: 3.4, rebound: 4.4, rollFront: 17000, rollRear: 13000,
    brakes: 8200, brakeFront: 0.62, drag: 0.5, downforce: 2.2, downFront: 0.42, lock: 35,
  },
};
