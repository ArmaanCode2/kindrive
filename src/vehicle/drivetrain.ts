// Engine and gearbox (P6), without a physics engine: throttle, gear and road speed in, torque at the driven wheels
// and revs out. The automatic picks gears from the road speed (not the wheels', which may spin); by hand the player
// shifts and the box only refuses what would break the engine. There is no clutch pedal: starting off slips the
// clutch by itself, and a shift cuts the drive for a moment.

export interface EngineSpec {
  /** Highest torque, N m, and the revs it runs at. */
  torque: number;
  idle: number;
  redline: number;
  /** Gear ratios including the final drive, first gear first; reverse apart. */
  gears: readonly number[];
  reverse: number;
  /** Seconds without drive during a shift. */
  shiftTime: number;
  /** Turning mass of the engine, kg m2. */
  inertia: number;
  /** Share of the torque that reaches the wheels. */
  efficiency: number;
}

const RPM = 60 / (2 * Math.PI);
/** The clutch slips up to these revs when starting off with a full throttle. */
const LAUNCH_RPM = 3200;
/** Share of the peak torque the engine holds back with when the throttle is let go: at idle, and more at the redline. */
const ENGINE_BRAKE = 0.1;
const ENGINE_BRAKE_REVS = 0.14;
/** The automatic does not shift again sooner than this, s. */
const SHIFT_GAP = 0.45;
/** After the throttle is let go the automatic keeps its gear for about this long, s (weaving means on, off, on). */
const KEEP_GEAR = 2.5;

/** Share of the peak torque at `rpm`: strong in the middle, fading towards the redline. */
export function torqueCurve(rpm: number, e: EngineSpec): number {
  const x = rpm / e.redline;
  const up = 0.62 + 0.38 * smooth(x / 0.55), down = 1 - 0.2 * smooth((x - 0.65) / 0.35);
  return up * down;
}

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** A full brake pedal asks for as low a gear as this much throttle. */
const BRAKE_GEARS = 0.7;

export class Drivetrain {
  /** -1 reverse, 1.. forward. */
  gear = 1;
  manual = false;
  /** Engine speed as the driver sees it. */
  rpm: number;
  /** Seconds left of the shift that is under way. */
  shifting = 0;
  /** Torque on both driven wheels together, N m, and the engine's inertia as they feel it. */
  torque = 0;
  inertia = 0;
  private sinceShift = 1;
  private demand = 0;
  private request = 0;

  constructor(public spec: EngineSpec, private readonly wheelRadius: number) {
    this.rpm = spec.idle;
  }

  ratio(gear = this.gear): number {
    const g = this.spec.gears;
    return gear < 0 ? -this.spec.reverse : g[Math.min(g.length, Math.max(1, gear)) - 1];
  }

  /** Revs in `gear` at road speed `v`, m/s, with nothing slipping. */
  revsAt(gear: number, v: number): number {
    return (v / this.wheelRadius) * this.ratio(gear) * RPM;
  }

  /** By hand: +1 or -1. Taken up by the next step. */
  shift(by: number): void {
    this.request = by;
  }

  /** The lowest gear in which the engine runs easily at road speed `v`. */
  private fitting(v: number): number {
    let gear = 1;
    while (gear < this.spec.gears.length && this.revsAt(gear, v) > 0.6 * this.spec.redline) gear++;
    return gear;
  }

  /** The gear that fits road speed `v`, with nothing under way (a run starts, or the car was put somewhere). */
  settle(v: number): void {
    this.gear = this.fitting(v);
    this.shifting = this.request = this.demand = 0;
    this.sinceShift = 1;
    this.rpm = Math.max(this.spec.idle, this.revsAt(this.gear, Math.abs(v)));
  }

  /**
   * One step. `v`: road speed along the car; `wheels`: mean speed of the driven wheels, rad/s; `reverse`: the
   * player holds S at a standstill; `speed`: how fast the car moves in any direction (more than `v` when it slides
   * sideways); `brake`: the pedal. Sets torque, inertia, gear and rpm.
   */
  step(throttle: number, reverse: boolean, v: number, wheels: number, dt: number, speed = Math.abs(v), brake = 0): void {
    const e = this.spec;
    this.sinceShift += dt;
    if (this.shifting > 0) this.shifting = Math.max(0, this.shifting - dt);
    // Hard braking asks for a low gear too: it is there when the car speeds up again.
    const asked = Math.max(throttle, BRAKE_GEARS * brake);
    this.demand = asked > this.demand ? Math.min(asked, this.demand + dt / 0.1) : Math.max(asked, this.demand - dt / KEEP_GEAR);
    this.choose(reverse, v, speed, asked);
    this.request = 0;

    const ratio = this.ratio();
    const geared = wheels * ratio * RPM; // negative: rolling against the gear
    const slipping = Math.max(e.idle, LAUNCH_RPM * throttle * (Math.abs(this.gear) === 1 ? 1 : 0.6));
    const rpm = Math.max(geared, slipping);
    if (this.shifting > 0) {
      this.torque = 0;
      this.inertia = 0;
    } else {
      // Past the redline the fuel is cut; the last bit before it fades, so the limiter does not hammer.
      const fuel = clamp01((e.redline * 1.02 - geared) / (0.02 * e.redline));
      const hold = clamp01(geared / e.idle) * (1 - throttle * fuel) * (ENGINE_BRAKE + ENGINE_BRAKE_REVS * clamp01(geared / e.redline));
      this.torque = e.torque * (torqueCurve(rpm, e) * throttle * fuel * e.efficiency - hold) * ratio;
      this.inertia = geared >= slipping ? e.inertia * ratio * ratio : 0;
    }
    const shown = Math.min(e.redline * 1.03, Math.max(e.idle, this.shifting > 0 ? geared : rpm));
    this.rpm += (shown - this.rpm) * Math.min(1, dt * 18);
  }

  private choose(reverse: boolean, v: number, speed: number, asked: number): void {
    const e = this.spec, top = e.gears.length;
    if (reverse) {
      this.gear = -1;
      this.shifting = 0;
      return;
    }
    if (this.gear < 0) {
      this.gear = 1;
      this.shifting = 0;
      return;
    }
    if (this.manual) {
      if (speed < 1 && this.gear > 1) this.gear = 1; // stopped: ready to start off again
      const want = this.gear + this.request;
      const spares = this.request > 0 || this.revsAt(want, v) <= e.redline * 1.02; // up never harms the engine
      if (this.request !== 0 && want >= 1 && want <= top && spares) this.change(want);
      return;
    }
    if (this.shifting > 0) return;
    // Far past the redline (a spin is over and the car is straight again at speed): not one by one.
    if (this.gear < top && this.revsAt(this.gear, v) > 1.1 * e.redline) return this.change(this.fitting(v));
    if (this.sinceShift < SHIFT_GAP) return;
    // Up at these revs (early when gentle), down when the lower gear would still be well below them.
    const up = e.redline * (0.42 + 0.55 * this.demand);
    if (this.gear < top && this.revsAt(this.gear, v) > up) return this.change(this.gear + 1);
    if (asked > this.demand + 0.02) return; // the pedal is still going down: a tenth of a second, then once to the right gear
    let gear = this.gear;
    while (gear > 1 && this.revsAt(gear - 1, v) < 0.8 * up) gear--;
    if (gear !== this.gear) this.change(gear);
  }

  private change(gear: number): void {
    this.gear = gear;
    this.shifting = this.spec.shiftTime;
    this.sinceShift = 0;
  }
}
