// Keyboard steering is digital; this turns it into a smooth wheel movement.
// Full lock takes 0.15 s when parking and up to 0.26 s at highway speed, so a quick tap at
// 130 km/h is a lane change rather than a swerve. The wheel returns to centre in 0.1 s.
//
// Steering sensitivity (settings, 0.5..2) scales how fast the wheel turns in from the keyboard (never the
// return to centre), shapes the gamepad stick's response curve, and says how the car answers: how soon it
// takes up the turning and how hard it corners (setSteering). The wheel alone was not enough: the tyres are
// at their most 0.15 s after a key, so a quicker wheel turns nobody sooner (temp/tools/turnin.ts).

const RETURN = 1 / 0.1;

/**
 * Keyboard wheel-speed multiplier. Module state because the Simulation calls smoothSteer itself; only
 * the browser's InputManager changes it (from the player's settings). Tests, bots and the server keep 1.
 */
let keyboardRate = 1;

/** Set the keyboard wheel speed from the steering-sensitivity setting (clamped to 0.5..2). */
export function setKeyboardSteerRate(sensitivity: number): void {
  keyboardRate = Number.isFinite(sensitivity) ? Math.min(2, Math.max(0.5, sensitivity)) : 1;
}

export function keyboardSteerRate(): number {
  return keyboardRate;
}

/** How the car answers a driver (PlayerCar.turnIn and .bite). */
export interface CarAnswer { turnIn: number; bite: number }
/** Sensitivity, turn-in time, bite; a straight line between them. */
const ANSWERS: readonly (readonly [number, number, number])[] = [[0.5, 1, 1], [1, 0.6, 1.2], [1.5, 0.3, 1.5], [2, 0.15, 1.8]];
/** The car as it is built: for whoever drives by numbers (bots, the roll-out after a finish), tests, and before there are settings. */
export const AS_BUILT: Readonly<CarAnswer> = { turnIn: 1, bite: 1 };
let answer: Readonly<CarAnswer> = AS_BUILT;

export function answerAt(sensitivity: number): CarAnswer {
  const s = Number.isFinite(sensitivity) ? Math.min(2, Math.max(0.5, sensitivity)) : 1;
  let i = 1;
  while (i < ANSWERS.length - 1 && s > ANSWERS[i][0]) i++;
  const [s0, turn0, bite0] = ANSWERS[i - 1], [s1, turn1, bite1] = ANSWERS[i], t = (s - s0) / (s1 - s0);
  return { turnIn: turn0 + (turn1 - turn0) * t, bite: bite0 + (bite1 - bite0) * t };
}

/** The player's steering sensitivity: the wheel and the car. Only the browser's InputManager calls it. */
export function setSteering(sensitivity: number): void {
  setKeyboardSteerRate(sensitivity);
  answer = answerAt(sensitivity);
}

/** How the car answers this page's player. */
export function carAnswer(): Readonly<CarAnswer> {
  return answer;
}

function riseRate(speed: number): number {
  const t = Math.min(1, Math.abs(speed) / 40);
  return 1 / (0.15 + 0.11 * t);
}

export function smoothSteer(current: number, target: number, dt: number, speed = 0): number {
  // Returning = heading back toward centre: releasing the key, or reversing from one side to the other.
  // Turning in from dead centre is not returning.
  const returning = target === 0 || (current !== 0 && Math.sign(target) !== Math.sign(current));
  const rate = (returning ? RETURN : riseRate(speed) * keyboardRate) * dt;
  const delta = target - current;
  if (Math.abs(delta) <= rate) return target;
  return current + Math.sign(delta) * rate;
}

/** The stick moves the steering at most this fast, 1/s (full to one side in an eighth of a second). */
export const STICK_RATE = 8;

/**
 * What a stick held at `x` (-1..1) steers at `speed`, m/s. The front wheels need very little angle on a fast road, so
 * straight through, a quarter of the stick is already a hard bend and the rest does nothing. The faster, the finer
 * around the middle; full stick is always full steering.
 */
export function stickSteer(x: number, speed: number): number {
  const v = Math.abs(speed) / 14, a = Math.min(1, Math.abs(x)), fine = 0.18 + 0.82 / (1 + v * v);
  return Math.sign(x) * a * (fine + (1 - fine) * a * a * a * a * a);
}

/** `from` moved towards `to` by at most `by`. */
export function approach(from: number, to: number, by: number): number {
  return from + Math.max(-by, Math.min(by, to - from));
}

/**
 * Stick dead zone: 0 inside it, then rescaled so the output starts from 0 at its edge (no jump) and
 * still reaches ±1 at full deflection. Applied per axis.
 */
export function applyDeadzone(v: number, deadzone: number): number {
  if (deadzone <= 0) return v;
  return Math.abs(v) < deadzone ? 0 : (v - Math.sign(v) * deadzone) / (1 - deadzone);
}

/**
 * Stick steering response for the steering-sensitivity setting: |v|^(1/s) with the sign kept. The
 * identity at 1; above 1 a small deflection steers more, below 1 less (finer control near centre).
 * Full deflection is always full lock. Never more than at 1.5: with a car that corners harder as well, a stick
 * would be all or nothing.
 */
export function stickResponse(v: number, sensitivity: number): number {
  if (sensitivity === 1 || v === 0) return v;
  return Math.sign(v) * Math.pow(Math.abs(v), 1 / Math.min(1.5, sensitivity));
}
