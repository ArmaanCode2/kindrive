// The cars you can choose. How a car drives belongs to its category, not to the car: two cars of one category have the same
// engine, brakes, grip, weight and steering, now and for every car that is added later. What a car looks like, how big it is
// and how it sounds is its own (shapes.ts, render/, sound/). Targets of each category: tests/vehicle/cars.test.ts.
import type { EngineSpec } from './drivetrain';

export type CarId = 'swift' | 'fortuner' | 'brz' | 'porsche' | 'm8' | 'scorpio' | 'alto' | 'wrangler' | 'nano' | 'ferrari' | 'm4' | 'amg';
/** New ones go to the end: the place of a car in this list is a number in some places. */
export const CAR_IDS: readonly CarId[] = ['swift', 'fortuner', 'brz', 'porsche', 'm8', 'scorpio', 'alto', 'wrangler', 'nano', 'ferrari', 'm4', 'amg'];
export type Category = 'hatchback' | 'heavy' | 'sports';
export const CATEGORY_IDS: readonly Category[] = ['hatchback', 'heavy', 'sports'];
/** What a category is called, and each car where there is more than one to choose from. */
export const CATEGORY_LABEL: Readonly<Record<Category, string>> = { hatchback: 'Hatchback', heavy: 'Heavy car', sports: 'Sports car' };

export interface CarInfo { id: CarId; category: Category; name: string }
export const CARS: Readonly<Record<CarId, CarInfo>> = {
  swift: { id: 'swift', category: 'hatchback', name: 'Swift' },
  fortuner: { id: 'fortuner', category: 'heavy', name: 'Fortuner' },
  brz: { id: 'brz', category: 'sports', name: 'BRZ' },
  porsche: { id: 'porsche', category: 'sports', name: 'Porsche' },
  m8: { id: 'm8', category: 'sports', name: 'M8' },
  scorpio: { id: 'scorpio', category: 'heavy', name: 'Scorpio' },
  alto: { id: 'alto', category: 'hatchback', name: 'Alto' },
  wrangler: { id: 'wrangler', category: 'heavy', name: 'Wrangler' },
  nano: { id: 'nano', category: 'sports', name: 'Nano' },
  ferrari: { id: 'ferrari', category: 'sports', name: 'Ferrari' },
  m4: { id: 'm4', category: 'sports', name: 'M4' },
  amg: { id: 'amg', category: 'sports', name: 'AMG GT' },
};
/** The cars of a category, in the order of CAR_IDS. */
export const carsOf = (category: Category): readonly CarId[] => CAR_IDS.filter((id) => CARS[id].category === category);

/** What the cars were called before 2026-12-24: such a choice may still be stored in a browser or a room. */
const OLD: Readonly<Record<string, CarId>> = { hatchback: 'swift', sedan: 'fortuner', sports: 'brz' };
/** The car of that name (from storage), if there is one. */
export const carNamed = (name: unknown): CarId | undefined => (typeof name !== 'string' ? undefined : CAR_IDS.find((id) => id === name) ?? (Object.hasOwn(OLD, name) ? OLD[name] : undefined));

export const DEFAULT_CAR: CarId = 'brz';

/** How a category drives. Every car of it has this very object, so they cannot differ (tests/vehicle/categories.test.ts). */
export interface CarSpec {
  category: Category | 'chase';
  mass: number;
  /** Half the distance between the axles, and between the wheels of one, as physics has them; and the size its weight is spread over: length, width, height. */
  axle: number;
  track: number;
  bulk: readonly [number, number, number];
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

export const DRIVING: Readonly<Record<Category, CarSpec>> = {
  hatchback: {
    category: 'hatchback', mass: 1100, axle: 1.225, track: 0.76, bulk: [3.9, 1.73, 1.25], comY: -0.1, comZ: 0.24, driven: 'front',
    engine: { torque: 262, idle: 850, redline: 6800, gears: [12.4, 7.9, 5.6, 4.3, 3.4], reverse: 13, shiftTime: 0.14, inertia: 0.1, efficiency: 0.9 },
    topSpeed: 57, gripFront: 1.2, gripRear: 1.24, peakSide: 0.1, spring: 32, bump: 2.6, rebound: 3.4, rollFront: 9000, rollRear: 12000,
    brakes: 6600, brakeFront: 0.7, drag: 0.42, downforce: 0.7, downFront: 0.45, lock: 0,
  },
  heavy: {
    category: 'heavy', mass: 1750, axle: 1.36, track: 0.77, bulk: [4.7, 1.85, 1.55], comY: -0.04, comZ: 0.06, driven: 'rear',
    engine: { torque: 400, idle: 750, redline: 5600, gears: [13.4, 8.4, 5.9, 4.5, 3.6, 2.9], reverse: 14, shiftTime: 0.18, inertia: 0.18, efficiency: 0.9 },
    topSpeed: 56, gripFront: 1.16, gripRear: 1.22, peakSide: 0.1, spring: 28, bump: 2.5, rebound: 3.2, rollFront: 17000, rollRear: 14000,
    brakes: 10200, brakeFront: 0.68, drag: 0.6, downforce: 1.1, downFront: 0.45, lock: 25,
  },
  sports: {
    category: 'sports', mass: 1250, axle: 1.27, track: 0.79, bulk: [4.3, 1.8, 1.2], comY: -0.17, comZ: -0.06, driven: 'rear',
    engine: { torque: 640, idle: 900, redline: 8200, gears: [11.8, 8.0, 6.0, 4.8, 3.9, 3.2], reverse: 12, shiftTime: 0.06, inertia: 0.12, efficiency: 0.92 },
    topSpeed: 75, gripFront: 1.38, gripRear: 1.46, peakSide: 0.085, spring: 46, bump: 3.4, rebound: 4.4, rollFront: 17000, rollRear: 13000,
    brakes: 9800, brakeFront: 0.62, drag: 0.5, downforce: 2.2, downFront: 0.42, lock: 35,
  },
};

/** What is under the bonnet: the car's own, or in a police chase the same for everybody (`runner`), and a faster one for the police; `blind` (Co-pilot): the same car, no faster than 200 km/h. */
export type Tune = 'own' | 'runner' | 'police' | 'blind';
/** A police chase: no category has the better car. */
export const RUNNER: CarSpec = {
  category: 'chase', mass: 1200, axle: 1.36, track: 0.78, bulk: [4.3, 1.8, 1.2], comY: -0.13, comZ: 0.08, driven: 'rear',
  engine: { torque: 420, idle: 800, redline: 7000, gears: [11.8, 7.7, 5.6, 4.4, 3.5, 2.9], reverse: 12, shiftTime: 0.11, inertia: 0.13, efficiency: 0.9 },
  topSpeed: 66.5, gripFront: 1.29, gripRear: 1.32, peakSide: 0.095, spring: 34, bump: 2.8, rebound: 3.6, rollFront: 13000, rollRear: 10000,
  brakes: 7800, brakeFront: 0.66, drag: 0.44, downforce: 1.2, downFront: 0.44, lock: 25,
};
/**
 * The police car against it: 275 instead of 239 km/h, an engine nearly like the sports car's, and the grip and brakes to use them. Found by
 * trial (tools/chasetrial.ts): of runners as good as the police 55 to 60 % are caught, from very light to normal traffic (with 5 % more of
 * everything, as it was, about 30 %). On full roads speed is worth little: see reachOf in game/chase.ts.
 */
export const POLICE_MORE = { top: 1.15, engine: 1.45, grip: 1.08 } as const;
export const POLICE: CarSpec = {
  ...RUNNER, topSpeed: RUNNER.topSpeed * POLICE_MORE.top, engine: { ...RUNNER.engine, torque: RUNNER.engine.torque * POLICE_MORE.engine },
  gripFront: RUNNER.gripFront * POLICE_MORE.grip, gripRear: RUNNER.gripRear * POLICE_MORE.grip, brakes: RUNNER.brakes * POLICE_MORE.grip,
};

const BLIND: CarSpec = { ...RUNNER, topSpeed: 200 / 3.6 };

/** How a car drives. Always the same object for the same category. */
export const specOf = (id: CarId, tune: Tune = 'own'): CarSpec => (tune === 'own' ? DRIVING[CARS[id].category] : tune === 'police' ? POLICE : tune === 'blind' ? BLIND : RUNNER);
