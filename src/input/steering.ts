// Keyboard steering is digital; this turns it into a smooth wheel movement.
// Full lock takes 0.15 s when parking and up to 0.26 s at highway speed, so a quick tap at
// 130 km/h is a lane change rather than a swerve. The wheel returns to centre in 0.1 s.
//
// Steering sensitivity (settings, 0.5..1.5) scales how fast the wheel turns in from the keyboard
// (never the return to centre, never the maximum lock), and shapes the gamepad stick's response
// curve. At 1 both are exactly the behaviour from before settings existed.

const RETURN = 1 / 0.1;

/**
 * Keyboard wheel-speed multiplier. Module state because the Simulation calls smoothSteer itself; only
 * the browser's InputManager changes it (from the player's settings). Tests, bots and the server keep 1.
 */
let keyboardRate = 1;

/** Set the keyboard wheel speed from the steering-sensitivity setting (clamped to 0.5..1.5). */
export function setKeyboardSteerRate(sensitivity: number): void {
  keyboardRate = Number.isFinite(sensitivity) ? Math.min(1.5, Math.max(0.5, sensitivity)) : 1;
}

export function keyboardSteerRate(): number {
  return keyboardRate;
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
 * Full deflection is always full lock.
 */
export function stickResponse(v: number, sensitivity: number): number {
  if (sensitivity === 1 || v === 0) return v;
  return Math.sign(v) * Math.pow(Math.abs(v), 1 / sensitivity);
}
