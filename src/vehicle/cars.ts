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
    engine: { torque: 262, idle: 850, redline: 6800, gears: [12.4, 7.9, 5.6, 4.3, 3.4], reverse: 13, shiftTime: 0.14, inertia: 0.1, efficiency: 0.9 },
    topSpeed: 57, gripFront: 1.2, gripRear: 1.24, peakSide: 0.1, spring: 32, bump: 2.6, rebound: 3.4, rollFront: 9000, rollRear: 12000,
    brakes: 6600, brakeFront: 0.7, drag: 0.42, downforce: 0.7, downFront: 0.45, lock: 0,
  },
  sedan: {
    id: 'sedan', label: 'Sedan', mass: 1200, comY: -0.13, comZ: 0.08, driven: 'rear',
    engine: { torque: 420, idle: 800, redline: 7000, gears: [11.8, 7.7, 5.6, 4.4, 3.5, 2.9], reverse: 12, shiftTime: 0.11, inertia: 0.13, efficiency: 0.9 },
    topSpeed: 66.5, gripFront: 1.29, gripRear: 1.32, peakSide: 0.095, spring: 34, bump: 2.8, rebound: 3.6, rollFront: 13000, rollRear: 10000,
    brakes: 7800, brakeFront: 0.66, drag: 0.44, downforce: 1.2, downFront: 0.44, lock: 25,
  },
  sports: {
    id: 'sports', label: 'Sports car', mass: 1250, comY: -0.17, comZ: -0.06, driven: 'rear',
    engine: { torque: 640, idle: 900, redline: 8200, gears: [11.8, 8.0, 6.0, 4.8, 3.9, 3.2], reverse: 12, shiftTime: 0.06, inertia: 0.12, efficiency: 0.92 },
    topSpeed: 75, gripFront: 1.38, gripRear: 1.46, peakSide: 0.085, spring: 46, bump: 3.4, rebound: 4.4, rollFront: 17000, rollRear: 13000,
    brakes: 9800, brakeFront: 0.62, drag: 0.5, downforce: 2.2, downFront: 0.42, lock: 35,
  },
};

/** What is under the bonnet: the car's own, or in a police chase the same for everybody (`runner`), and 5 % more for the police. */
export type Tune = 'own' | 'runner' | 'police';
const POLICE_MORE = 1.05;

function chaseCar(id: CarId, more: number): CarSpec {
  const as = CARS.sedan;
  return { ...as, id, label: CARS[id].label, topSpeed: as.topSpeed * more, engine: { ...as.engine, torque: as.engine.torque * more } };
}
const CHASE_CARS: Readonly<Record<'runner' | 'police', Readonly<Record<CarId, CarSpec>>>> = {
  runner: { hatchback: chaseCar('hatchback', 1), sedan: chaseCar('sedan', 1), sports: chaseCar('sports', 1) },
  police: { hatchback: chaseCar('hatchback', POLICE_MORE), sedan: chaseCar('sedan', POLICE_MORE), sports: chaseCar('sports', POLICE_MORE) },
};

/** How a car drives. Always the same object for the same car. */
export const specOf = (id: CarId, tune: Tune = 'own'): CarSpec => (tune === 'own' ? CARS[id] : CHASE_CARS[tune][id]);
