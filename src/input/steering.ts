// Keyboard steering is digital; this turns it into a smooth wheel movement.
// Full lock takes 0.15 s when parking and up to 0.4 s at highway speed, so a quick tap at
// 130 km/h is a lane change rather than a swerve. The wheel returns to centre in 0.1 s.

const RETURN = 1 / 0.1;

function riseRate(speed: number): number {
  const t = Math.min(1, Math.abs(speed) / 40);
  return 1 / (0.15 + 0.25 * t);
}

export function smoothSteer(current: number, target: number, dt: number, speed = 0): number {
  // Returning = heading back toward centre: releasing the key, or reversing from one side to the other.
  // Turning in from dead centre is not returning.
  const returning = target === 0 || (current !== 0 && Math.sign(target) !== Math.sign(current));
  const rate = (returning ? RETURN : riseRate(speed)) * dt;
  const delta = target - current;
  if (Math.abs(delta) <= rate) return target;
  return current + Math.sign(delta) * rate;
}
