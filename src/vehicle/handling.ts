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
const LOCK_SLIP = 0.098;

/** Angle of the front wheels at full steering: 35 degrees when parking, at speed what the tyres can use. */
export function steerLock(speed: number): number {
  const v = Math.max(1, Math.abs(speed));
  return Math.min(FULL_LOCK, Math.atan((WHEEL_BASE * LOCK_GRIP) / (v * v)) + LOCK_SLIP);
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
