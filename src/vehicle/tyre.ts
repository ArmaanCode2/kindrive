// One wheel on the road (P6): how much grip a tyre gives for how much it slips, and the wheel's own speed under
// engine and brake torque. Pure arithmetic, no physics engine. Units: metres, seconds, newtons, radians.
//
// Grip. Slip is measured along the wheel (kappa: how much faster the tread moves than the road) and across it (the
// tangent of the slip angle), each as a share of the slip where that direction grips best. Together they give one
// number s; the force is load x friction x gripCurve(s), pointing against the slip. So braking hard leaves less for
// steering, and past the peak (s > 1) the tyre slides and grips less.
//
// Stability. A tyre is stiff and a wheel light: at 60 steps a second the usual way (force from the old speed) makes
// the wheel speed ring. So the wheel's new speed is solved for: the speed at which torque, inertia and the road's
// pull agree at the END of the step. The force across the wheel is capped at what stops the sideways motion within
// the step, and near standstill the tyre simply holds (up to its friction), gravity included, so a parked car
// neither creeps nor shakes.

/** Below this road speed slip is measured as if at this speed, m/s (it would divide by zero). */
const SLIP_SPEED_FLOOR = 3;
/** A contact slower than this holds still like a parked tyre; from the second speed on it follows the curve, m/s. */
const HOLD_BELOW = 0.5;
const HOLD_GONE = 2;
/** Share of the peak grip that is left when the tyre slides all the way. */
export const SLIDE_GRIP = 0.76;

/** Grip for the combined slip s (1 = the best slip), as a share of the peak: 0 at 0, 1 at 1, falling to SLIDE_GRIP. */
export function gripCurve(s: number): number {
  return s * gripPerSlip(s);
}

/** gripCurve(s) / s (finite at 0). */
function gripPerSlip(s: number): number {
  const c = 2 / (1 + s * s);
  return s <= 1 ? c : SLIDE_GRIP / s + (1 - SLIDE_GRIP) * c;
}

function gripPerSlipSlope(s: number): number {
  const q = 1 + s * s, c = (-4 * s) / (q * q);
  return s <= 1 ? c : -SLIDE_GRIP / (s * s) + (1 - SLIDE_GRIP) * c;
}

/** Friction of a tyre at `load`: a heavily loaded one grips less per newton. `sensitivity`: loss per nominal load. */
export function frictionAt(load: number, nominal: number, mu: number, sensitivity: number): number {
  const k = 1 - sensitivity * (load / nominal - 1);
  return mu * (k < 0.7 ? 0.7 : k > 1.1 ? 1.1 : k);
}

export class Wheel {
  // ---- set before solve()
  /** Speed of the car at the contact, along and across (positive: left) the wheel, m/s. */
  vx = 0;
  vy = 0;
  /** Gravity along the same two directions, m/s2 (0 on level road). */
  gx = 0;
  gy = 0;
  /** Weight on the tyre, N (0: in the air). */
  load = 0;
  friction = 1;
  /** Best slip along and across. */
  peakX = 0.1;
  peakY = 0.12;
  /** Engine torque on the wheel (either sign), and the most the brake can hold, N m. */
  drive = 0;
  brake = 0;
  /** Wheel, plus its share of the engine through the gears, kg m2. */
  inertia = 1.2;
  /** The share of the car's mass this contact has to stop, kg. */
  mass = 300;
  /**
   * Share of that mass a force along and across the wheel really has to move (it also turns the car). Only for holding
   * still: a rolling tyre is capped by the whole mass, or it would grip less than its curve up to 45 km/h.
   */
  giveX = 1;
  giveY = 1;
  /** ABS and traction control: the wheel may not slip past the best grip under the brake / the engine. */
  abs = false;
  traction = false;
  /** Which of the two held it back in the last step (display only). */
  absWorks = false;
  tractionWorks = false;

  // ---- result
  /** Wheel speed, rad/s, and the angle it has turned. */
  omega = 0;
  spin = 0;
  /** Force on the car along and across the wheel, N. */
  fx = 0;
  fy = 0;
  /** Combined slip (over 1: sliding). */
  slip = 0;

  private dfx = 0;

  constructor(readonly radius: number) {}

  /** Force along the wheel if it turned with `omega`; leaves its slope over the tread speed in dfx. */
  private along(omega: number, v: number, na: number): number {
    const nk = (omega * this.radius - this.vx) / (v * this.peakX);
    const s = Math.sqrt(nk * nk + na * na);
    const top = this.friction * this.load, g = gripPerSlip(s);
    this.slip = s;
    this.dfx = (top * (g + (s > 1e-9 ? (gripPerSlipSlope(s) * nk * nk) / s : 0))) / (v * this.peakX);
    return top * g * nk;
  }

  /** The wheel speed after `dt` under a constant torque: where inertia, torque and the road agree. */
  private balance(torque: number, dt: number, v: number, na: number): number {
    const R = this.radius, k = this.inertia / dt, reach = this.friction * this.load * R;
    // The road's pull is at most `reach`, so the answer lies between these two.
    let lo = this.omega + (torque - reach) / k, hi = this.omega + (torque + reach) / k;
    let w = Math.min(hi, Math.max(lo, this.vx / R)); // rolling is the usual answer
    for (let i = 0; i < 16; i++) {
      const h = k * (w - this.omega) + R * this.along(w, v, na) - torque;
      if (h > 0) hi = w; else lo = w;
      const slope = k + R * R * this.dfx;
      let next = slope > 0 ? w - h / slope : Number.NaN;
      if (!(next > lo && next < hi)) next = (lo + hi) / 2;
      if (Math.abs(next - w) < 1e-4) return next;
      w = next;
    }
    return w;
  }

  solve(dt: number): void {
    const R = this.radius;
    this.absWorks = this.tractionWorks = false;
    const v = Math.max(SLIP_SPEED_FLOOR, Math.abs(this.vx));
    const na = this.vy / (v * this.peakY);
    // The brake holds the wheel if it can take up everything that would turn it; otherwise it drags against the turning.
    const still = (-this.inertia * this.omega) / dt + R * this.along(0, v, na) - this.drive;
    let locked = false;
    if (Math.abs(still) <= this.brake) {
      this.omega = 0;
      locked = true;
    } else {
      this.omega = this.balance(still < 0 ? this.drive - this.brake : this.drive + this.brake, dt, v, na);
    }
    if (this.load > 0 && Math.abs(this.vx) > SLIP_SPEED_FLOOR) {
      // What is left of the best slip for this direction beside the sideways one.
      const room = v * this.peakX * Math.sqrt(Math.max(0.15, 1 - na * na));
      const tread = this.omega * R, dir = this.vx < 0 ? -1 : 1;
      if (this.abs && (tread - this.vx) * dir < -room) { this.omega = (this.vx - dir * room) / R; locked = false; this.absWorks = true; }
    }
    if (this.traction && this.load > 0 && this.drive !== 0) {
      const room = v * this.peakX * Math.sqrt(Math.max(0.15, 1 - na * na)), dir = this.drive < 0 ? -1 : 1;
      if ((this.omega * R - this.vx) * dir > room) { this.omega = (this.vx + dir * room) / R; this.tractionWorks = true; }
    }
    this.spin = (this.spin + this.omega * dt) % (2 * Math.PI);
    let fx = this.along(this.omega, v, na);
    let fy = -this.friction * this.load * gripPerSlip(this.slip) * na;

    // Never more than stops the motion within this step, and near standstill exactly that much.
    const speed = Math.sqrt(this.vx * this.vx + this.vy * this.vy);
    const t = (speed - HOLD_BELOW) / (HOLD_GONE - HOLD_BELOW), follow = t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
    const holdY = -this.mass * ((this.giveY * this.vy) / dt + this.gy);
    fy = holdY + (within(fy, -this.mass * (this.vy / dt + this.gy)) - holdY) * follow;
    if (locked) {
      const holdX = -this.mass * ((this.giveX * this.vx) / dt + this.gx);
      fx = holdX + (within(fx, -this.mass * (this.vx / dt + this.gx)) - holdX) * follow;
    }
    const top = this.friction * this.load, f = Math.sqrt(fx * fx + fy * fy);
    const k = f > top ? top / f : 1;
    this.fx = fx * k;
    this.fy = fy * k;
  }

  /** How much the tyre rubs over the road, 0..1: past its best slip, and with the tread really moving over it. */
  get slide(): number {
    if (this.load <= 0 || this.slip <= 1.05) return 0;
    const rub = Math.hypot(this.omega * this.radius - this.vx, this.vy);
    return Math.min(1, (this.slip - 1.05) / 1.2) * Math.min(1, Math.max(0, (rub - 1) / 4));
  }

  /** How hard it works short of sliding, 0..1: heard, but it leaves no marks. The aids hold a tyre at its best slip, so `slide` alone stays silent. */
  get scrub(): number {
    if (this.load <= 0) return 0;
    const t = Math.min(1, Math.max(0, (this.slip - 0.6) / 0.4));
    return t * t * Math.min(1, Math.abs(this.vx) / 12);
  }

  /** The wheel rolls along at road speed `v` (after the car was put somewhere, or its speed was set). */
  roll(v: number): void {
    this.omega = v / this.radius;
    this.fx = this.fy = this.slip = 0;
  }
}

/** `f`, but not past `limit` when both point the same way. */
function within(f: number, limit: number): number {
  return f * limit > 0 && Math.abs(f) > Math.abs(limit) ? limit : f;
}
