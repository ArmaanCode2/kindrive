// Property-style test of RemoteCarTracker over a bad network: a synthetic car at 40 m/s doing lane
// changes on a rolling road, sent at 20 Hz through the real codec, received with a 50-150 ms delay,
// +-30 ms jitter, 3% drops and occasional 200 ms stalls, and drawn at 60 Hz. The drawn pose must never
// jump more than 1 m between consecutive frames, and must stay close to where the car really is.
import { describe, expect, it } from 'vitest';
import { createRemoteCarTracker, MAX_EXTRAPOLATION_MS } from '../../src/net/remoteCars';
import { decodeCarState, encodeCarState, newCarStateRecord } from '../../src/net/codec';
import { CAR_STATE_BYTES } from '../../src/net/protocol';
import type { CarStateRecord, RemotePose } from '../../src/net/contracts';
import { Rng } from '../../src/core/prng';

const SPEED = 40;
const LANE = 3.7;
const SEND_MS = 50;
const FRAME_MS = 1000 / 60;

interface LaneChange { start: number; dur: number; from: number; to: number }

/** A car at a constant 40 m/s down +z, changing lanes at random, on a gently rolling road. */
class SyntheticCar {
  private readonly changes: LaneChange[] = [];

  constructor(rng: Rng, durationMs: number) {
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
    return Math.atan2(vx, SPEED);
  }

  state(t: number, out: CarStateRecord): void {
    const [x, vx] = this.lateral(t);
    const z = SPEED * t / 1000;
    out.px = x; out.pz = z;
    out.py = 2 * Math.sin(z / 200);
    out.vx = vx; out.vz = SPEED;
    out.vy = 2 * Math.cos(z / 200) * SPEED / 200;
    const yaw = this.yaw(t);
    out.qx = 0; out.qy = Math.sin(yaw / 2); out.qz = 0; out.qw = Math.cos(yaw / 2);
    out.wx = 0; out.wz = 0;
    out.wy = (this.yaw(t + 1) - this.yaw(t - 1)) / 0.002;
    out.steer = 0; out.throttle = 0.6; out.brake = 0; out.flags = 0;
  }
}

interface Scenario {
  name: string;
  seed: number;
  baseDelayMs: number;
  /** The base delay swings this much either way over a 20 s period. */
  driftMs: number;
  inOrder: boolean;
  duplicates: number;
}

interface Packet { arrival: number; bytes: ArrayBuffer }

function buildPackets(sc: Scenario, car: SyntheticCar, rng: Rng, durationMs: number): { packets: Packet[]; stalls: number[] } {
  const rec = newCarStateRecord();
  const packets: Packet[] = [];
  const stalls: number[] = [];
  for (let s = rng.range(2000, 6000); s < durationMs; s += rng.range(3000, 8000)) stalls.push(s);
  let last = 0;
  for (let k = 0; k * SEND_MS <= durationMs; k++) {
    if (rng.next() < 0.03) continue; // dropped
    const sent = k * SEND_MS;
    car.state(sent, rec);
    rec.runMs = sent;
    rec.tick = (65000 + 3 * k) & 0xffff; // wraps during the run
    rec.playerId = 1;
    const bytes = new ArrayBuffer(CAR_STATE_BYTES);
    encodeCarState(rec, new DataView(bytes));
    const copies = rng.next() < sc.duplicates ? 2 : 1;
    for (let c = 0; c < copies; c++) {
      const base = sc.baseDelayMs + sc.driftMs * Math.sin(2 * Math.PI * sent / 20000);
      let arrival = sent + base + rng.range(-30, 30);
      for (const s of stalls) if (arrival >= s && arrival < s + 200) arrival = s + 200;
      if (sc.inOrder) arrival = Math.max(arrival, last);
      last = arrival;
      packets.push({ arrival, bytes });
    }
  }
  packets.sort((a, b) => a.arrival - b.arrival); // stable: in-order streams keep their order
  return { packets, stalls };
}

interface Result { maxJump: number; p95Error: number; maxSteadyError: number; maxRecoveredError: number; staleFraction: number }

function run(sc: Scenario, durationMs = 120_000): Result {
  const rng = new Rng(sc.seed);
  const car = new SyntheticCar(rng, durationMs);
  const { packets, stalls } = buildPackets(sc, car, rng, durationMs);
  const tracker = createRemoteCarTracker();
  const rec = newCarStateRecord();
  const truth = newCarStateRecord();
  const pose: RemotePose = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false };
  let next = 0;
  let prevX = 0, prevY = 0, prevZ = 0, hasPrev = false;
  let maxJump = 0, maxSteadyError = 0, maxRecoveredError = 0, staleFrames = 0, frames = 0;
  let lastDisturbance = -Infinity;
  const errors: number[] = [];
  for (let f = 0; f * FRAME_MS <= durationMs; f++) {
    const now = f * FRAME_MS;
    // The newest sample is past the extrapolation cap (the car is held) even if a fresh one arrives
    // this very frame: that frame's catch-up is a disturbance too.
    if (now - tracker.lastRunMs > MAX_EXTRAPOLATION_MS) lastDisturbance = now;
    while (next < packets.length && packets[next].arrival <= now) {
      expect(decodeCarState(new DataView(packets[next].bytes), rec)).toBe(true);
      tracker.push(rec);
      next++;
    }
    if (!tracker.sample(now, pose)) continue;
    frames++;
    if (pose.stale) staleFrames++;
    if (hasPrev) {
      maxJump = Math.max(maxJump, Math.hypot(pose.px - prevX, pose.py - prevY, pose.pz - prevZ));
    }
    prevX = pose.px; prevY = pose.py; prevZ = pose.pz; hasPrev = true;
    car.state(now, truth);
    const err = Math.hypot(pose.px - truth.px, pose.py - truth.py, pose.pz - truth.pz);
    // During a stall, while the car is held (a stall, or drops on top of a long delay), and for a
    // second afterwards, the car is frozen or catching up; that stretch is judged by the jump limit
    // alone, and the error must be small again one second after it.
    for (const s of stalls) if (now >= s && now < s + 200) lastDisturbance = Math.max(lastDisturbance, now);
    const since = now - lastDisturbance;
    if (since > 1200) {
      errors.push(err);
      maxSteadyError = Math.max(maxSteadyError, err);
    } else if (since > 1000) {
      maxRecoveredError = Math.max(maxRecoveredError, err);
    }
  }
  errors.sort((a, b) => a - b);
  return {
    maxJump,
    p95Error: errors[Math.floor(errors.length * 0.95)],
    maxSteadyError,
    maxRecoveredError,
    staleFraction: staleFrames / frames,
  };
}

const scenarios: Scenario[] = [
  { name: '50 ms', seed: 1, baseDelayMs: 50, driftMs: 0, inOrder: true, duplicates: 0 },
  { name: '100 ms', seed: 2, baseDelayMs: 100, driftMs: 0, inOrder: true, duplicates: 0 },
  { name: '150 ms', seed: 3, baseDelayMs: 150, driftMs: 0, inOrder: true, duplicates: 0 },
  { name: '150 ms, second seed', seed: 4, baseDelayMs: 150, driftMs: 0, inOrder: true, duplicates: 0 },
  { name: 'drifting 50-150 ms', seed: 6, baseDelayMs: 100, driftMs: 50, inOrder: true, duplicates: 0 },
  { name: '100 ms, reordered and duplicated', seed: 5, baseDelayMs: 100, driftMs: 0, inOrder: false, duplicates: 0.05 },
];

describe('RemoteCarTracker over a bad network (40 m/s, lane changes)', () => {
  let worstJump = 0;
  for (const sc of scenarios) {
    it(`never jumps more than 1 m per 60 Hz frame and tracks the car: ${sc.name}`, () => {
      const r = run(sc);
      worstJump = Math.max(worstJump, r.maxJump);
      console.log(`[${sc.name}] max jump ${r.maxJump.toFixed(3)} m, p95 error ${r.p95Error.toFixed(3)} m, ` +
        `max steady error ${r.maxSteadyError.toFixed(3)} m, max error 1 s after a stall ${r.maxRecoveredError.toFixed(3)} m, ` +
        `stale ${(100 * r.staleFraction).toFixed(1)}% of frames (worst jump so far ${worstJump.toFixed(3)} m)`);
      expect(r.maxJump).toBeLessThanOrEqual(1);
      // A frozen or lagging tracker would pass the jump test; it must also be where the car is.
      expect(r.p95Error).toBeLessThan(0.15);
      expect(r.maxSteadyError).toBeLessThan(0.5);
      expect(r.maxRecoveredError).toBeLessThan(0.5);
      expect(r.staleFraction).toBeLessThan(0.05);
    });
  }
});
