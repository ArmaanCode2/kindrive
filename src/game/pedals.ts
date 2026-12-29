// Two Drivers: the pedals of the one in the front passenger seat travel to the page of whoever steers, which moves the car. They
// come as whole states, about twenty a second and at once when something changes; the newest one counts. When they stop coming
// the car goes on for a moment, then it rolls out and brakes gently: a pedal never sticks. Pure.

/** So many states a second while nothing changes. */
export const PEDALS_HZ = 20;
/** Nothing new for so long: the foot is off the gas, and this much on the brake. */
export const PEDALS_HOLD_MS = 250;
export const PEDALS_LOST_BRAKE = 0.25;
/** The same for those that come through the room: only ten a second do, and on a bad line two of them can be this far apart. */
export const PEDALS_HOLD_ROOM_MS = 400;
/** Over a direct link a change goes out at once, but no two states closer together than this; through the room there is this long between two (each one is a message that costs). */
export const PEDALS_GAP_MS = 25;
export const PEDALS_ROOM_MS = 100;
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
  /** The newest one counts for so long, ms. */
  private hold = PEDALS_HOLD_MS;

  /** Nobody has pressed anything yet: a new run, or somebody else in that seat. */
  clear(): void {
    this.throttle = this.brake = 0;
    this.handbrake = false;
    this.seq = 0;
    this.at = Number.NEGATIVE_INFINITY;
  }

  /** A state has arrived at `now` (this page's clock, ms). `seq`: a u16 that counts up. `hold`: how long it counts. False: an older one, overtaken on the way. */
  hear(seq: number, throttle: number, brake: number, handbrake: boolean, now: number, hold = PEDALS_HOLD_MS): boolean {
    const d = (seq - this.seq) & 0xffff;
    if (now - this.at < PEDALS_AGAIN_MS && (d === 0 || d >= 0x8000)) return false;
    this.seq = seq;
    this.throttle = share(throttle);
    this.brake = share(brake);
    this.handbrake = handbrake;
    this.at = now;
    this.hold = hold;
    return true;
  }

  /** Whether they still come. */
  live(now: number): boolean { return now - this.at <= this.hold; }

  /** Somebody has their foot on one of them. */
  pressed(now: number): boolean { return this.live(now) && (this.throttle > 0 || this.brake > 0 || this.handbrake); }

  /** What the car does with them at `now`, at this speed forward, m/s. */
  read(now: number, speed: number, out: Pedals): void {
    const live = this.live(now), stands = speed < STANDS;
    out.throttle = live ? this.throttle : 0;
    out.brake = live ? this.brake : stands ? 0 : PEDALS_LOST_BRAKE;
    out.handbrake = live ? this.handbrake : stands;
  }
}

/** So far back a crash looks for what it was that led to it, ms. */
export const DID_MS = 250;
const DID_EVERY_MS = 10, DID_KEPT = 64;
const percent = (v: number, least = 0): number => (v === v ? Math.round(100 * Math.min(1, Math.max(least, v))) + 0 : 0);

/**
 * What a car was told to do lately, by run time: after a crash everybody in it reads what each of the two did. Preallocated; the
 * samples are at least 10 ms apart, so it reaches 0.6 s back however many pictures a second there are.
 */
export class DidLog {
  private readonly at = new Float64Array(DID_KEPT).fill(Number.NaN);
  private readonly told = new Float32Array(DID_KEPT * 3);
  private next = 0;
  private last = Number.NaN;

  clear(): void {
    this.at.fill(Number.NaN);
    this.last = Number.NaN;
  }

  note(runMs: number, gas: number, brake: number, wheel: number): void {
    if (!(runMs >= 0) || Math.abs(runMs - this.last) < DID_EVERY_MS) return;
    const i = this.next;
    this.next = (i + 1) % DID_KEPT;
    this.at[i] = this.last = runMs;
    this.told[3 * i] = gas;
    this.told[3 * i + 1] = brake;
    this.told[3 * i + 2] = wheel;
  }

  /**
   * For a crash at run time `runMs`: the first sample of the quarter of a second before it, so what they did when it could still have
   * been helped, not the fright just before the bang. (No picture in that time: the newest one before it, up to a second old.) Null: nobody told the car anything.
   */
  before(runMs: number): { gas: number; brake: number; wheel: number } | null {
    let first = -1, newest = -1;
    for (let i = 0; i < DID_KEPT; i++) {
      const t = this.at[i];
      if (!(t <= runMs + 1) || t < runMs - 1000) continue;
      if (t >= runMs - DID_MS && (first < 0 || t < this.at[first])) first = i;
      if (newest < 0 || t > this.at[newest]) newest = i;
    }
    const i = first >= 0 ? first : newest;
    return i < 0 ? null : { gas: percent(this.told[3 * i]), brake: percent(this.told[3 * i + 1]), wheel: percent(this.told[3 * i + 2], -1) };
  }
}
