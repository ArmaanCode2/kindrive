// Two Drivers: the pedals of the one in the front passenger seat travel to the page of whoever steers, which moves the car. They
// come as whole states, about twenty a second and at once when something changes; the newest one counts. When they stop coming
// the car goes on for a moment, then it rolls out and brakes gently: a pedal never sticks. Pure.

/** So many states a second while nothing changes. */
export const PEDALS_HZ = 20;
/** Nothing new for so long: the foot is off the gas, and this much on the brake. */
export const PEDALS_HOLD_MS = 250;
export const PEDALS_LOST_BRAKE = 0.25;
/** Slower than this, m/s, the handbrake holds the car instead: the brake pedal of a car that stands is its reverse gear. */
const STANDS = 1;
/** After a silence this long any number is a new one: their page may have been loaded again and counts from nought. (Sooner than that it is an old one, late.) */
const PEDALS_AGAIN_MS = 1000;

export interface Pedals { throttle: number; brake: number; handbrake: boolean }

const share = (v: number): number => (v > 0 ? Math.min(1, v) : 0); // (NaN too)

/** The pedals as the car gets them. */
export class PedalsIn {
  private throttle = 0;
  private brake = 0;
  private handbrake = false;
  private seq = 0;
  private at = Number.NEGATIVE_INFINITY;

  /** Nobody has pressed anything yet: a new run, or somebody else in that seat. */
  clear(): void {
    this.throttle = this.brake = 0;
    this.handbrake = false;
    this.seq = 0;
    this.at = Number.NEGATIVE_INFINITY;
  }

  /** A state has arrived at `now` (this page's clock, ms). `seq`: a u16 that counts up. False: an older one, overtaken on the way. */
  hear(seq: number, throttle: number, brake: number, handbrake: boolean, now: number): boolean {
    const d = (seq - this.seq) & 0xffff;
    if (now - this.at < PEDALS_AGAIN_MS && (d === 0 || d >= 0x8000)) return false;
    this.seq = seq;
    this.throttle = share(throttle);
    this.brake = share(brake);
    this.handbrake = handbrake;
    this.at = now;
    return true;
  }

  /** Whether they still come. */
  live(now: number): boolean { return now - this.at <= PEDALS_HOLD_MS; }

  /** What the car does with them at `now`, at this speed forward, m/s. */
  read(now: number, speed: number, out: Pedals): void {
    const live = this.live(now), stands = speed < STANDS;
    out.throttle = live ? this.throttle : 0;
    out.brake = live ? this.brake : stands ? 0 : PEDALS_LOST_BRAKE;
    out.handbrake = live ? this.handbrake : stands;
  }
}
