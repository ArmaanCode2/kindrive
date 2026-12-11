// Property-style tests of RemoteCarTracker over bad networks, drawn at 60 Hz. The drawn pose must never
// jump more than 1 m between consecutive frames, and must stay close to where the car really is.
// - One-link profiles: a car at 40 m/s doing lane changes on a rolling road, sent at 20 Hz through the
//   real codec, received with a 50-150 ms delay, +-30 ms jitter, 3% drops and occasional 200 ms stalls.
// - Two-sided profiles (sender and receiver both on bad links, as two faulty bots): 35 m/s, each side
//   adding its own delay, jitter and 200 ms stalls, so one-way latency reaches 700 ms and more.
// - A car that pauses at speed and brakes to a stop, received 150-400 ms late.
import { describe, expect, it } from 'vitest';
import { createRemoteCarTracker, MAX_EXTRAPOLATION_MS } from '../../src/net/remoteCars';
import { decodeCarState, encodeCarState, newCarStateRecord } from '../../src/net/codec';
import { CAR_FLAG, CAR_STATE_BYTES } from '../../src/net/protocol';
import type { CarStateRecord, RemotePose } from '../../src/net/contracts';
import { Rng } from '../../src/core/prng';

const LANE = 3.7;
const SEND_MS = 50;
const FRAME_MS = 1000 / 60;

interface LaneChange { start: number; dur: number; from: number; to: number }

/** A car at a constant speed down +z, changing lanes at random, on a gently rolling road. */
class SyntheticCar {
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

/** One network leg: frames keep their order, and a frame due inside a stall waits for its end. */
interface Link {
  delayMs: number;
  jitterMs: number;
  /** The delay swings this much either way over a 20 s period. */
  driftMs: number;
  /** Gaps between 200 ms stalls are drawn from [min, max] ms. */
  stallGapMin: number;
  stallGapMax: number;
}

interface Scenario {
  name: string;
  seed: number;
  speed: number;
  /** Legs in series (sender to server, server to receiver). */
  links: Link[];
  inOrder: boolean;
  duplicates: number;
  /** p95 error of the first (freezing) tracker on this profile; the error may not grow by over 20%. */
  p95Baseline?: number;
}

const STALL_MS = 200;

interface Packet { arrival: number; bytes: ArrayBuffer }

function buildPackets(sc: Scenario, car: SyntheticCar, rng: Rng, durationMs: number): { packets: Packet[]; stalls: number[] } {
  const rec = newCarStateRecord();
  const packets: Packet[] = [];
  const stalls: number[] = [];
  const linkStalls = sc.links.map((l) => {
    const list: number[] = [];
    for (let s = rng.range(2000, 6000); s < durationMs + 2000; s += rng.range(l.stallGapMin, l.stallGapMax)) list.push(s);
    stalls.push(...list);
    return list;
  });
  const last = sc.links.map(() => 0);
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
      let t = sent;
      sc.links.forEach((l, i) => {
        t += l.delayMs + l.driftMs * Math.sin(2 * Math.PI * sent / 20000) + rng.range(-l.jitterMs, l.jitterMs);
        for (const s of linkStalls[i]) if (t >= s && t < s + STALL_MS) t = s + STALL_MS;
        if (sc.inOrder) t = Math.max(t, last[i]);
        last[i] = t;
      });
      packets.push({ arrival: t, bytes });
    }
  }
  packets.sort((a, b) => a.arrival - b.arrival); // stable: in-order streams keep their order
  return { packets, stalls };
}

/** How the viewer draws: its frame rate, occasional long frames, and tab hides (no frames at all). */
interface Viewer {
  fps: number;
  /** Chance per frame of a hitch: a frame of 28-80 ms. */
  hitchChance: number;
  /** Hide the viewer's tab for 5 s every 20 s (no sample() calls; samples keep arriving). */
  hides: boolean;
}

const SMOOTH_60: Viewer = { fps: 60, hitchChance: 0, hides: false };

/** The bot harness's gate: a frame's displacement minus the car's own reported motion. */
const RESIDUAL_LIMIT = 0.9;

interface Result {
  maxJump: number;
  /**
   * Largest |drawn(n) - drawn(n-1) - (v(n-1) + v(n)) / 2 * dt| over consecutive frames, v being the
   * velocity sample() reports and dt the viewer's frame interval (the first frame after a hide, where
   * the tracker may snap, is left out).
   */
  maxResidual: number;
  /** p95 position error outside stalls, glides and the second after them (NaN if there is no such frame). */
  p95Error: number;
  /** p95 position error over every frame. */
  p95AllError: number;
  maxSteadyError: number;
  maxRecoveredError: number;
  staleFraction: number;
}

function run(sc: Scenario, durationMs = 120_000, viewer: Viewer = SMOOTH_60): Result {
  const rng = new Rng(sc.seed);
  const frameRng = new Rng(sc.seed * 7 + viewer.fps);
  const car = new SyntheticCar(rng, durationMs, sc.speed);
  const { packets, stalls } = buildPackets(sc, car, rng, durationMs);
  const tracker = createRemoteCarTracker();
  const rec = newCarStateRecord();
  const truth = newCarStateRecord();
  const pose: RemotePose = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false };
  let next = 0;
  let prevX = 0, prevY = 0, prevZ = 0, hasPrev = false;
  let prevVx = 0, prevVy = 0, prevVz = 0, prevNow = 0, maxResidual = 0;
  let maxJump = 0, maxSteadyError = 0, maxRecoveredError = 0, staleFrames = 0, frames = 0;
  let lastDisturbance = -Infinity;
  const errors: number[] = [];
  const allErrors: number[] = [];
  for (let now = 0; now <= durationMs;) {
    const frameMs = viewer.hitchChance > 0 && frameRng.next() < viewer.hitchChance
      ? frameRng.range(28, 80) : 1000 / viewer.fps;
    now += frameMs;
    const hidden = viewer.hides && now % 20000 >= 10000 && now % 20000 < 15000;
    // The newest sample is past the extrapolation cap (the car is gliding) even if a fresh one arrives
    // this very frame: that frame's catch-up is a disturbance too.
    if (now - tracker.lastRunMs > MAX_EXTRAPOLATION_MS) lastDisturbance = now;
    while (next < packets.length && packets[next].arrival <= now) {
      expect(decodeCarState(new DataView(packets[next].bytes), rec)).toBe(true);
      tracker.push(rec);
      next++;
    }
    if (hidden) {
      hasPrev = false;
      continue;
    }
    if (!tracker.sample(now, pose)) continue;
    frames++;
    if (pose.stale) staleFrames++;
    if (hasPrev) {
      maxJump = Math.max(maxJump, Math.hypot(pose.px - prevX, pose.py - prevY, pose.pz - prevZ));
      const dt = (now - prevNow) / 1000;
      maxResidual = Math.max(maxResidual, Math.hypot(
        pose.px - prevX - 0.5 * (prevVx + pose.vx) * dt,
        pose.py - prevY - 0.5 * (prevVy + pose.vy) * dt,
        pose.pz - prevZ - 0.5 * (prevVz + pose.vz) * dt));
    }
    prevX = pose.px; prevY = pose.py; prevZ = pose.pz; hasPrev = true;
    prevVx = pose.vx; prevVy = pose.vy; prevVz = pose.vz; prevNow = now;
    car.state(now, truth);
    const err = Math.hypot(pose.px - truth.px, pose.py - truth.py, pose.pz - truth.pz);
    // During a stall, while the car is gliding (a stall, or drops on top of a long delay), and for a
    // second afterwards, the car is behind or catching up; that stretch is judged by the jump limit
    // alone, and the error must be small again one second after it.
    for (const s of stalls) if (now >= s && now < s + STALL_MS) lastDisturbance = Math.max(lastDisturbance, now);
    const since = now - lastDisturbance;
    allErrors.push(err);
    if (since > 1200) {
      errors.push(err);
      maxSteadyError = Math.max(maxSteadyError, err);
    } else if (since > 1000) {
      maxRecoveredError = Math.max(maxRecoveredError, err);
    }
  }
  errors.sort((a, b) => a - b);
  allErrors.sort((a, b) => a - b);
  return {
    maxJump,
    maxResidual,
    p95Error: errors.length ? errors[Math.floor(errors.length * 0.95)] : NaN,
    p95AllError: allErrors[Math.floor(allErrors.length * 0.95)],
    maxSteadyError,
    maxRecoveredError,
    staleFraction: staleFrames / frames,
  };
}

const oneLink = (delayMs: number, driftMs = 0): Link[] =>
  [{ delayMs, jitterMs: 30, driftMs, stallGapMin: 3000, stallGapMax: 8000 }];

const scenarios: Scenario[] = [
  { name: '50 ms', seed: 1, speed: 40, links: oneLink(50), inOrder: true, duplicates: 0, p95Baseline: 0.039 },
  { name: '100 ms', seed: 2, speed: 40, links: oneLink(100), inOrder: true, duplicates: 0, p95Baseline: 0.065 },
  { name: '150 ms', seed: 3, speed: 40, links: oneLink(150), inOrder: true, duplicates: 0, p95Baseline: 0.092 },
  { name: '150 ms, second seed', seed: 4, speed: 40, links: oneLink(150), inOrder: true, duplicates: 0, p95Baseline: 0.110 },
  { name: 'drifting 50-150 ms', seed: 6, speed: 40, links: oneLink(100, 50), inOrder: true, duplicates: 0, p95Baseline: 0.079 },
  { name: '100 ms, reordered and duplicated', seed: 5, speed: 40, links: oneLink(100), inOrder: false, duplicates: 0.05, p95Baseline: 0.055 },
];

/** Both bots faulty, as in the bot run: each side 150 ms +-50 ms with 200 ms stalls every 5 s. */
const botSide: Link = { delayMs: 150, jitterMs: 50, driftMs: 0, stallGapMin: 5000, stallGapMax: 5000 };
/** Harsher: each side 300 ms +-100 ms with 200 ms stalls every 3-8 s (one-way latency up to ~1.4 s). */
const badSide: Link = { delayMs: 300, jitterMs: 100, driftMs: 0, stallGapMin: 3000, stallGapMax: 8000 };

const twoSided: Scenario[] = [
  { name: 'two-sided 2 x (150 +-50 ms)', seed: 11, speed: 35, links: [botSide, botSide], inOrder: true, duplicates: 0 },
  { name: 'two-sided 2 x (150 +-50 ms), second seed', seed: 12, speed: 35, links: [botSide, botSide], inOrder: true, duplicates: 0 },
  { name: 'two-sided 2 x (300 +-100 ms)', seed: 13, speed: 35, links: [badSide, badSide], inOrder: true, duplicates: 0 },
  { name: 'two-sided 2 x (300 +-100 ms) at 40 m/s', seed: 14, speed: 40, links: [badSide, badSide], inOrder: true, duplicates: 0 },
];

function describeResult(name: string, r: Result): string {
  return `[${name}] max jump ${r.maxJump.toFixed(3)} m, max residual ${r.maxResidual.toFixed(3)} m, p95 error ${r.p95Error.toFixed(3)} m (all frames ${r.p95AllError.toFixed(3)} m), ` +
    `max steady error ${r.maxSteadyError.toFixed(3)} m, max error 1 s after a stall ${r.maxRecoveredError.toFixed(3)} m, ` +
    `stale ${(100 * r.staleFraction).toFixed(1)}% of frames`;
}

describe('RemoteCarTracker over a bad network (40 m/s, lane changes)', () => {
  for (const sc of scenarios) {
    it(`never jumps more than 1 m per 60 Hz frame and tracks the car: ${sc.name}`, () => {
      const r = run(sc);
      console.log(describeResult(sc.name, r));
      expect(r.maxJump).toBeLessThanOrEqual(1);
      expect(r.maxResidual).toBeLessThanOrEqual(RESIDUAL_LIMIT);
      // A frozen or lagging tracker would pass the jump test; it must also be where the car is.
      expect(r.p95Error).toBeLessThan(0.15);
      expect(r.p95Error).toBeLessThan(sc.p95Baseline! * 1.2);
      expect(r.maxSteadyError).toBeLessThan(0.5);
      expect(r.maxRecoveredError).toBeLessThan(0.5);
      expect(r.staleFraction).toBeLessThan(0.05);
    });
  }
});

describe('RemoteCarTracker with both ends on bad links (one-way latency up to ~700 ms and beyond)', () => {
  for (const sc of twoSided) {
    it(`never jumps more than 1 m per 60 Hz frame: ${sc.name}`, () => {
      const r = run(sc);
      console.log(describeResult(sc.name, r));
      expect(r.maxJump).toBeLessThanOrEqual(1);
      expect(r.maxResidual).toBeLessThanOrEqual(RESIDUAL_LIMIT);
      // The car is often stale here, so it lags; but it still follows the car.
      expect(r.p95AllError).toBeLessThan(sc.links[0] === botSide ? 5 : 15);
    });
  }
});

/** Viewers as in the bot run: a 15 fps one, a 60 fps one with hitches, and ones that hide their tab. */
const viewers: [string, Viewer][] = [
  ['15 fps', { fps: 15, hitchChance: 0, hides: false }],
  ['60 fps with 28-80 ms hitches', { fps: 60, hitchChance: 0.03, hides: false }],
  ['60 fps, hiding 5 s in every 20 s', { fps: 60, hitchChance: 0.01, hides: true }],
  ['15 fps, hiding 5 s in every 20 s', { fps: 15, hitchChance: 0, hides: true }],
];

const viewerScenarios: Scenario[] = [
  { name: 'two-sided 2 x (300 +-100 ms), 50 m/s', seed: 21, speed: 50, links: [badSide, badSide], inOrder: true, duplicates: 0 },
  { name: 'two-sided 2 x (150 +-50 ms), 50 m/s', seed: 22, speed: 50, links: [botSide, botSide], inOrder: true, duplicates: 0 },
  { name: 'two-sided 2 x (300 +-100 ms), 32 m/s', seed: 23, speed: 32, links: [badSide, badSide], inOrder: true, duplicates: 0 },
  { name: '150 ms, 50 m/s', seed: 24, speed: 50, links: oneLink(150), inOrder: true, duplicates: 0 },
];

describe('RemoteCarTracker: the drawn car never moves more than 0.9 m off its own reported motion per frame', () => {
  for (const [vname, viewer] of viewers) {
    for (const sc of viewerScenarios) {
      it(`${sc.name}, viewer ${vname}`, () => {
        const r = run(sc, 120_000, viewer);
        console.log(describeResult(`${sc.name}, ${vname}`, r));
        expect(r.maxResidual).toBeLessThanOrEqual(RESIDUAL_LIMIT + 1e-9);
      });
    }
  }

  it('keeps the one-link accuracy at 15 fps', () => {
    const r = run(scenarios[2], 120_000, viewers[0][1]);
    console.log(describeResult('150 ms, 15 fps', r));
    expect(r.maxResidual).toBeLessThanOrEqual(RESIDUAL_LIMIT + 1e-9);
    // Every frame counts here (at 15 fps the 'steady' classification above rarely applies); at 60 fps
    // the same profile's all-frames p95 is 0.12 m.
    expect(r.p95AllError).toBeLessThan(0.25);
  });
});

/** A car at 35 m/s that pauses (tab hidden) at pauseMs and brakes to a stop at 8 m/s^2. */
function brakingState(t: number, pauseMs: number, out: CarStateRecord): void {
  const v0 = 35, b = 8;
  out.px = 3.7; out.py = 0.5; out.vx = 0; out.vy = 0;
  out.qx = 0; out.qy = 0; out.qz = 0; out.qw = 1; out.wx = 0; out.wy = 0; out.wz = 0;
  out.steer = 0; out.throttle = 0; out.brake = 0;
  if (t < pauseMs) {
    out.pz = v0 * t / 1000; out.vz = v0; out.flags = 0;
    return;
  }
  const tb = (t - pauseMs) / 1000;
  const v = Math.max(0, v0 - b * tb);
  out.pz = v0 * pauseMs / 1000 + (v > 0 ? v0 * tb - 0.5 * b * tb * tb : v0 * v0 / (2 * b));
  out.vz = v;
  out.brake = 1;
  out.flags = CAR_FLAG.PAUSED | CAR_FLAG.GHOST | CAR_FLAG.BRAKING;
}

/**
 * Pause at speed, received latencyMs (+-30 ms) late. `keepSending`: the paused sender keeps sending
 * while it brakes (a bot); otherwise it sends one PAUSED frame and goes quiet (a hidden tab).
 */
function runPause(latencyMs: number, keepSending: boolean, seed: number) {
  const rng = new Rng(seed);
  const pauseMs = 3000;
  const endMs = 12000;
  const rec = newCarStateRecord();
  const packets: Packet[] = [];
  let last = 0;
  for (let k = 0; k * SEND_MS <= endMs; k++) {
    const sent = k * SEND_MS;
    if (!keepSending && sent > pauseMs) break;
    brakingState(sent, pauseMs, rec);
    rec.runMs = sent;
    rec.tick = 3 * k;
    const bytes = new ArrayBuffer(CAR_STATE_BYTES);
    encodeCarState(rec, new DataView(bytes));
    last = Math.max(last, sent + latencyMs + rng.range(-30, 30));
    packets.push({ arrival: last, bytes });
  }
  const tracker = createRemoteCarTracker();
  const pose: RemotePose = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false };
  const truth = newCarStateRecord();
  let next = 0, prevZ = NaN, maxJump = 0, maxBack = 0;
  for (let f = 0; f * FRAME_MS <= endMs; f++) {
    const now = f * FRAME_MS;
    while (next < packets.length && packets[next].arrival <= now) {
      decodeCarState(new DataView(packets[next].bytes), rec);
      tracker.push(rec);
      next++;
    }
    if (!tracker.sample(now, pose)) continue;
    if (prevZ === prevZ) {
      maxJump = Math.max(maxJump, Math.abs(pose.pz - prevZ));
      maxBack = Math.max(maxBack, prevZ - pose.pz);
    }
    prevZ = pose.pz;
  }
  brakingState(endMs, pauseMs, truth);
  return { maxJump, maxBack, finalZ: pose.pz, stopZ: truth.pz };
}

describe('RemoteCarTracker: a car pausing at 35 m/s and braking to a stop', () => {
  for (const latency of [150, 250, 400]) {
    it(`does not jump back or over 1 m per frame when the PAUSED frames arrive ${latency} ms late`, () => {
      const r = runPause(latency, true, latency);
      console.log(`[pause, ${latency} ms, sender keeps sending] max jump ${r.maxJump.toFixed(3)} m, ` +
        `max backwards ${r.maxBack.toFixed(3)} m, final ${r.finalZ.toFixed(2)} m vs stop ${r.stopZ.toFixed(2)} m`);
      expect(r.maxJump).toBeLessThanOrEqual(1);
      expect(r.maxBack).toBeLessThan(0.2);
      expect(r.finalZ).toBeCloseTo(r.stopZ, 1);
    });

    it(`glides smoothly after a single PAUSED frame arriving ${latency} ms late (hidden tab)`, () => {
      const r = runPause(latency, false, latency + 1);
      console.log(`[pause, ${latency} ms, one frame] max jump ${r.maxJump.toFixed(3)} m, max backwards ${r.maxBack.toFixed(3)} m`);
      expect(r.maxJump).toBeLessThanOrEqual(1);
      expect(r.maxBack).toBeLessThan(0.2);
    });
  }
});
