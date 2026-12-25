// Shared harness for the playback-timeline tests: a synthetic car with lane changes, and a network
// leg that behaves like withFaults (delay, seeded jitter, periodic stalls, order kept per direction).
import { Rng } from '../../src/core/prng';
import type { CarStateRecord } from '../../src/net/contracts';

export const LANE = 3.7;
/** Car states are sent at 20 Hz. */
export const SEND_MS = 50;

interface LaneChange { start: number; dur: number; from: number; to: number }

/** A car at a constant speed down +z, changing lanes at random, on a gently rolling road. */
export class SyntheticCar {
  private readonly changes: LaneChange[] = [];

  constructor(rng: Rng, durationMs: number, private readonly speed: number) {
    let t = 500;
    let lane = 1;
    while (t < durationMs + 5000) {
      t += rng.range(800, 3500);
      const to = lane === 0 ? 1 : lane === 3 ? 2 : lane + (rng.next() < 0.5 ? -1 : 1);
      const dur = rng.range(1500, 3000);
      this.changes.push({ start: t, dur, from: lane * LANE, to: to * LANE });
      lane = to;
      t += dur;
    }
  }

  /** Lateral position and velocity at time t (ms). */
  private lateral(t: number): [number, number] {
    let x = this.changes[0].from;
    for (const c of this.changes) {
      if (t < c.start) break;
      const u = (t - c.start) / c.dur;
      if (u >= 1) { x = c.to; continue; }
      const d = c.to - c.from;
      return [c.from + d * (1 - Math.cos(Math.PI * u)) / 2, d * Math.PI / (2 * c.dur / 1000) * Math.sin(Math.PI * u)];
    }
    return [x, 0];
  }

  private yaw(t: number): number {
    const [, vx] = this.lateral(t);
    return Math.atan2(vx, this.speed);
  }

  /** Heading (rad, about +y) at time t, for orientation checks. */
  heading(t: number): number {
    return this.yaw(t);
  }

  state(t: number, out: CarStateRecord): void {
    const [x, vx] = this.lateral(t);
    const z = this.speed * t / 1000;
    out.px = x; out.pz = z;
    out.py = 2 * Math.sin(z / 200);
    out.vx = vx; out.vz = this.speed;
    out.vy = 2 * Math.cos(z / 200) * this.speed / 200;
    const yaw = this.yaw(t);
    out.qx = 0; out.qy = Math.sin(yaw / 2); out.qz = 0; out.qw = Math.cos(yaw / 2);
    out.wx = 0; out.wz = 0;
    out.wy = (this.yaw(t + 1) - this.yaw(t - 1)) / 0.002;
    out.steer = 0; out.throttle = 0.6; out.brake = 0; out.flags = 0;
  }
}

export interface LinkProfile {
  delayMs: number;
  /** Uniform jitter, +-jitterMs. */
  jitterMs: number;
  /** Every stallEveryMs, nothing gets through for stallMs (0 disables). */
  stallEveryMs: number;
  stallMs: number;
  /** The line stands still from here for so long, `[at, for]` ms: what is under way comes in one go at the end. */
  standstills?: readonly (readonly [number, number])[];
  /** Frames may overtake each other (not over a WebSocket; for the out-of-order rules only). */
  reorder?: boolean;
}

/** One network leg, as withFaults computes release times: delay + jitter, pushed past a stall, in order. */
export class FaultLink {
  private last = -Infinity;

  constructor(private readonly p: LinkProfile, private readonly rng: Rng) {}

  release(t: number): number {
    const p = this.p;
    let at = t + p.delayMs + (p.jitterMs > 0 ? this.rng.range(-p.jitterMs, p.jitterMs) : 0);
    if (p.stallEveryMs > 0 && p.stallMs > 0) {
      const windowStart = Math.floor(at / p.stallEveryMs) * p.stallEveryMs;
      if (windowStart > 0 && at < windowStart + p.stallMs) at = windowStart + p.stallMs;
    }
    for (const [from, ms] of p.standstills ?? []) if (at >= from && at < from + ms) at = from + ms;
    if (!p.reorder) at = Math.max(at, this.last);
    this.last = Math.max(this.last, at);
    return at;
  }

  /** True while time t (ms) is inside a stall window of this link. */
  stalled(t: number): boolean {
    const p = this.p;
    if (!(p.stallEveryMs > 0 && p.stallMs > 0)) return false;
    const windowStart = Math.floor(t / p.stallEveryMs) * p.stallEveryMs;
    return windowStart > 0 && t < windowStart + p.stallMs;
  }
}

/** A sample on its way: which car, its run time and tick, and when the receiver gets it. */
export interface Arrival { at: number; car: number; runMs: number; tick: number }

/**
 * Arrival times of `cars` senders at 20 Hz (each with its own send phase) through the given legs in
 * series (sender to server, server to receiver). `dropRate` drops samples before the first leg.
 */
export function arrivals(legs: LinkProfile[], cars: number, durationMs: number, seed: number, dropRate = 0): Arrival[] {
  const rng = new Rng(seed);
  const out: Arrival[] = [];
  // Each sender has its own uplink; the server-to-receiver leg is shared by every car.
  const up = Array.from({ length: cars }, (_, c) => (legs.length > 1 ? new FaultLink(legs[0], new Rng(seed * 31 + c)) : null));
  const down = new FaultLink(legs[legs.length - 1], new Rng(seed * 17 + 5));
  const events: { t: number; car: number; runMs: number; tick: number }[] = [];
  for (let c = 0; c < cars; c++) {
    const phase = (c * 17) % SEND_MS;
    for (let k = 0; k * SEND_MS + phase <= durationMs; k++) {
      if (dropRate > 0 && rng.next() < dropRate) continue;
      const sent = k * SEND_MS + phase;
      const atServer = up[c] ? up[c]!.release(sent) : sent;
      events.push({ t: atServer, car: c, runMs: sent, tick: (65000 + 3 * k) & 0xffff });
    }
  }
  events.sort((a, b) => a.t - b.t);
  for (const e of events) out.push({ at: down.release(e.t), car: e.car, runMs: e.runMs, tick: e.tick });
  out.sort((a, b) => a.at - b.at);
  return out;
}

/** Frame times of a viewer at `fps`, with an optional chance per frame of a 28-80 ms hitch. */
export function frameTimes(fps: number, durationMs: number, seed: number, hitchChance = 0): number[] {
  const rng = new Rng(seed);
  const out: number[] = [];
  for (let t = 0; t <= durationMs;) {
    t += hitchChance > 0 && rng.next() < hitchChance ? rng.range(28, 80) : 1000 / fps;
    out.push(t);
  }
  return out;
}

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}
