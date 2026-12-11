// The arcade layer on top of Rapier's ray-cast vehicle, as pure functions so it can be tested
// and tuned without a physics world. Units: metres, seconds, newtons, radians.

export const HANDLING = {
  mass: 1200,
  /** Total drive force at standstill (rear wheels share it). */
  maxEngineForce: 7600,
  /** Speed where drive force reaches zero (~205 km/h). */
  topSpeed: 57,
  maxReverseSpeed: 9,
  /** Brake impulse per wheel per step at full pedal (Rapier/Bullet units). */
  maxBrake: 58,
  steerAtRest: (35 * Math.PI) / 180,
  steerAtSpeed: (6 * Math.PI) / 180,
  steerSpeedRef: 150 / 3.6,
  /** Downforce coefficient: about 0.5 g extra load at 50 m/s. */
  downforceK: 2.35,
  rearGripPeak: (7 * Math.PI) / 180,
  rearGripFloor: 0.7,
  rearGripAtZero: 0.85,
  handbrakeGrip: 0.4,
  handbrakeRecovery: 0.3,
} as const;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

/** Steering lock narrows from 35 degrees at rest to 6 degrees at 150 km/h. */
export function maxSteerAngle(speed: number): number {
  const t = smoothstep(Math.abs(speed) / HANDLING.steerSpeedRef);
  return HANDLING.steerAtRest + (HANDLING.steerAtSpeed - HANDLING.steerAtRest) * t;
}

/** Drive force from a speed curve instead of a simulated engine and gearbox. */
export function engineForce(speed: number, throttle: number): number {
  const r = speed / HANDLING.topSpeed;
  const curve = r >= 1 ? 0 : 1 - r * r;
  return HANDLING.maxEngineForce * clamp01(throttle) * Math.max(0, curve);
}

/** Rear lateral grip vs slip angle: rises to a peak near 7 degrees, then falls to 70%. */
export function rearGripScale(slipAngle: number): number {
  const a = Math.abs(slipAngle);
  const peak = HANDLING.rearGripPeak;
  if (a <= peak) return HANDLING.rearGripAtZero + (1 - HANDLING.rearGripAtZero) * (a / peak);
  const fall = clamp01((a - peak) / peak);
  return 1 + (HANDLING.rearGripFloor - 1) * fall;
}

/** Rear grip multiplier from the handbrake: 40% while held, ramping back over 0.3 s after release. */
export function handbrakeGrip(held: boolean, secondsSinceRelease: number): number {
  if (held) return HANDLING.handbrakeGrip;
  const t = clamp01(secondsSinceRelease / HANDLING.handbrakeRecovery);
  return HANDLING.handbrakeGrip + (1 - HANDLING.handbrakeGrip) * t;
}

/** Downward force growing with the square of speed. */
export function downforce(speed: number): number {
  return HANDLING.downforceK * speed * speed;
}

/**
 * Highest yaw rate (rad/s) allowed at a given speed; keeps lane changes from snapping into spins.
 * At speed it tracks what about 1-2 g of grip can sustain (g / v), with headroom for slides;
 * at parking speed it allows quick turns.
 */
export function yawRateLimit(speed: number): number {
  const v = Math.abs(speed);
  return Math.min(2.5, 0.3 + 11.5 / (v + 2));
}
