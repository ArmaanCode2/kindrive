// Where a bot driver or rider looks, as a player does in the cockpit: a slow drift around straight
// ahead, and every few seconds a glance (left or right mirror, the rear-view mirror, now and then over a
// shoulder), eased out, held and eased back. The bot writes it into the game session's ownHead, and the
// session decides what to send (a change of one i8 step, at most HEAD_STATE_HZ, plus a keepalive).
// Seeded, smooth (no jumps) and allocation-free; `still` keeps the head straight ahead.
import { hashInts, Rng } from '../src/core/prng';
import type { HeadAngles } from '../src/game/look';

/** Glance targets (radians, relative to the car; yaw positive = left) and how often each is picked. */
const GLANCES: readonly { yaw: number; pitch: number; weight: number }[] = [
  { yaw: 0.75, pitch: -0.05, weight: 0.3 }, // left mirror
  { yaw: -0.65, pitch: -0.05, weight: 0.3 }, // right mirror
  { yaw: 0.3, pitch: 0.15, weight: 0.24 }, // rear-view mirror
  { yaw: 1.7, pitch: 0, weight: 0.08 }, // over the left shoulder
  { yaw: -1.6, pitch: 0, weight: 0.08 }, // over the right shoulder
];

const smoothstep = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

export class HeadMotion {
  /** Glances started so far. */
  glances = 0;
  private readonly rng: Rng;
  private readonly phase: Float64Array;
  private nextGlance: number;
  private start = -Infinity;
  private outS = 0;
  private holdS = 0;
  private backS = 0;
  private targetYaw = 0;
  private targetPitch = 0;

  constructor(seed: number, readonly still = false) {
    this.rng = new Rng(hashInts(seed, 0x4ead));
    this.phase = new Float64Array(4);
    for (let i = 0; i < 4; i++) this.phase[i] = this.rng.range(0, 2 * Math.PI);
    this.nextGlance = this.rng.range(1, 4);
  }

  /** Head angles at time `t` (seconds, never decreasing) into `out`. */
  update(t: number, out: HeadAngles): void {
    if (this.still) {
      out.yaw = 0;
      out.pitch = 0;
      return;
    }
    const p = this.phase;
    const driftYaw = 0.25 * Math.sin(0.45 * t + p[0]) + 0.06 * Math.sin(1.7 * t + p[1]);
    const driftPitch = 0.06 * Math.sin(0.7 * t + p[2]) + 0.02 * Math.sin(2.3 * t + p[3]);
    const end = this.start + this.outS + this.holdS + this.backS;
    if (t >= end && t >= this.nextGlance) this.beginGlance(t);
    const s = t - this.start;
    let w = 0;
    if (s < this.outS) w = smoothstep(s / this.outS);
    else if (s < this.outS + this.holdS) w = 1;
    else if (s < this.outS + this.holdS + this.backS) w = 1 - smoothstep((s - this.outS - this.holdS) / this.backS);
    out.yaw = driftYaw + w * (this.targetYaw - driftYaw);
    out.pitch = driftPitch + w * (this.targetPitch - driftPitch);
  }

  private beginGlance(t: number): void {
    const r = this.rng;
    let pick = r.next();
    let g = GLANCES[GLANCES.length - 1];
    for (const c of GLANCES) {
      if (pick < c.weight) { g = c; break; }
      pick -= c.weight;
    }
    this.start = t;
    this.outS = r.range(0.25, 0.35) * (Math.abs(g.yaw) > 1 ? 1.5 : 1);
    this.holdS = r.range(0.4, 1.2);
    this.backS = r.range(0.3, 0.45) * (Math.abs(g.yaw) > 1 ? 1.5 : 1);
    this.targetYaw = g.yaw + r.range(-0.05, 0.05);
    this.targetPitch = g.pitch + r.range(-0.03, 0.03);
    this.nextGlance = t + this.outS + this.holdS + this.backS + r.range(2, 6);
    this.glances++;
  }
}
