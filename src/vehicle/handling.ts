// What the driver's hands and helpers do (P6), as pure functions. The forces are in tyre.ts, drivetrain.ts and
// playerCar.ts, the cars in cars.ts. Units: metres, seconds, radians.

/** Driving aids; each has its own switch in the settings. */
export interface Assists {
  /** The brakes never lock the wheels. */
  abs: boolean;
  /** The engine never spins the wheels. */
  traction: boolean;
  /** Holds the car back from turning faster than the front wheels ask for. */
  stability: boolean;
  /** The front wheels turn no further than the tyres can use, and follow a slide. */
  steering: boolean;
}

export const ASSISTS_ON: Readonly<Assists> = { abs: true, traction: true, stability: true, steering: true };

/** Reverse is no faster than this, m/s. */
export const MAX_REVERSE_SPEED = 9;

/** The front wheels turn no further than this, whoever turns them. */
export const FULL_LOCK = (35 * Math.PI) / 180;
const WHEEL_BASE = 2.72;
/** The bend a car can take at speed needs this much turning acceleration, m/s2, plus the tyres' own slip. */
const LOCK_GRIP = 12.5;
/**
 * How a car turns in (temp/tools/steerfeel.ts measures it). In town it is on the key; the faster, the more it feels its
 * weight: the front wheels turn less (`slip`, rad, slow and fast), and the turning the driver asks for builds up over
 * `build` seconds and dies over `fade`, instead of being there at a tap. `help`: how hard missing turning is helped along.
 */
export const FEEL = { slip: [0.098, 0.08], build: [0.02, 0.19], fade: [0.015, 0.06], help: [7, 5], from: 16, to: 50 };

/** 0 in town, 1 on a fast road. */
export function fastness(speed: number): number {
  const t = Math.min(1, Math.max(0, (Math.abs(speed) - FEEL.from) / (FEEL.to - FEEL.from)));
  return t * t * (3 - 2 * t);
}
export const feel = (of: readonly number[], fast: number): number => of[0] + (of[1] - of[0]) * fast;

/** Angle of the front wheels at full steering: 35 degrees when parking, at speed what the tyres can use. `bite`: they hold this many times as much (PlayerCar.bite). */
export function steerLock(speed: number, bite = 1): number {
  const v = Math.max(1, Math.abs(speed));
  return Math.min(FULL_LOCK, Math.atan((WHEEL_BASE * LOCK_GRIP * bite) / (v * v)) + feel(FEEL.slip, fastness(v)));
}

/**
 * The share of full steering that pushes the car sideways with `push` m/s2 (positive: to the left), for whoever drives by numbers.
 * Most of full steering at speed is the tyres' slip, which front and rear share, so a gentle bend needs far less than `push` / the most.
 */
export function steerFor(push: number, speed: number): number {
  const v = Math.max(3, Math.abs(speed));
  return Math.max(-1, Math.min(1, Math.atan((WHEEL_BASE * push) / (v * v)) / steerLock(v)));
}

/**
 * The front wheels' angle for the car state (-1..1, sent in 127 steps) and back. The square root makes the steps fine
 * around straight ahead, where the wheels stand at speed, and coarse near the stop.
 */
export function steerToWire(angle: number): number {
  return Math.sign(angle) * Math.sqrt(Math.min(1, Math.abs(angle) / FULL_LOCK));
}
export function steerFromWire(steer: number): number {
  return steer * Math.abs(steer) * FULL_LOCK;
}

/** How far the steering wheel in the cockpit is turned (-1..1) with the front wheels at `angle`. */
export function shownSteer(angle: number, speed: number): number {
  return Math.max(-1, Math.min(1, angle / steerLock(speed)));
}

/** Steering help: most angle between the front wheels and where the front of the car goes. Wide open at walking pace. */
export function steerLimit(speed: number, bestSlip: number): number {
  const t = Math.min(1, Math.max(0, (speed - 3) / 7));
  return bestSlip + (1 - t) * FULL_LOCK;
}
