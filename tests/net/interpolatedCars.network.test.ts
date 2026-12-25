// The passenger/spectator timeline end to end: cars at 40 m/s doing lane changes, sent at 20 Hz through
// the real codec, over withFaults-like links, received by a viewer whose PlaybackClock picks the
// playback time and whose InterpolatedCarTrackers draw each car at it.
//
// Definitions (workstream D's metrics use the same ones):
// - Playback-timeline residual of a car between consecutive frames n-1 and n, with playback times
//   T(n-1), T(n) (what advance() returned), drawn positions x and reported velocities v:
//       | x(n) - x(n-1) - (v(n-1) + v(n)) / 2 * (T(n) - T(n-1)) |
//   i.e. the frame-to-frame jump minus the car's own motion on the playback timeline.
// - Error: | x(n) - truth(T(n)) |, the drawn car against where the car really was at the playback time
//   (for a passenger: their view of the host car against the driver's own pose at that run time).
// - Starved: playback has run past the car's newest sample (the tracker is extrapolating or holding).
//   Frames within SETTLE_MS of playback time after a starved frame are "disturbed" (stall releases);
//   the rest are "steady".
import { describe, expect, it } from 'vitest';
import { createInterpolatedCarTracker, EXTRAPOLATE_LIMIT_MS, MAX_FRAME_DEVIATION_M } from '../../src/net/interpolatedCars';
import { createPlaybackClock, MAX_PLAYBACK_DELAY_MS } from '../../src/net/playbackClock';
import { decodeCarState, encodeCarState, newCarStateRecord } from '../../src/net/codec';
import { CAR_FLAG, CAR_STATE_BYTES } from '../../src/net/protocol';
import type { CarStateRecord, InterpolatedCarTracker, RemotePose } from '../../src/net/contracts';
import { Rng } from '../../src/core/prng';
import type { LinkProfile } from './playbackSim';
import { FaultLink, frameTimes, percentile, SEND_MS, SyntheticCar } from './playbackSim';

const SETTLE_MS = 500;
const DURATION_MS = 120_000;
/** The first seconds, while the delay settles from its starting value, are not measured. */
const WARMUP_MS = 30_000;

interface Packet { at: number; car: number; bytes: ArrayBuffer }

interface NetScenario {
  /** The camera watches car 0: playback waits for its data (as in the game). */
  watch?: boolean;
  name: string;
  seed: number;
  legs: LinkProfile[];
  cars?: number;
  speed?: number;
  dropRate?: number;
  /** Chance that a sample is sent twice (only meaningful with reordering legs). */
  duplicates?: number;
  /** Frames before this are not measured (default WARMUP_MS). */
  warmupMs?: number;
}

function buildPackets(sc: NetScenario, cars: SyntheticCar[]): Packet[] {
  const rng = new Rng(sc.seed * 13 + 1);
  const rec = newCarStateRecord();
  const twoLegs = sc.legs.length > 1;
  const up = cars.map((_, c) => new FaultLink(sc.legs[0], new Rng(sc.seed * 31 + c)));
  const down = new FaultLink(sc.legs[sc.legs.length - 1], new Rng(sc.seed * 17 + 5));
  const atServer: Packet[] = [];
  cars.forEach((car, c) => {
    const phase = (c * 17) % SEND_MS;
    for (let k = 0; k * SEND_MS + phase <= DURATION_MS; k++) {
      if (sc.dropRate && rng.next() < sc.dropRate) continue;
      const sent = k * SEND_MS + phase;
      car.state(sent, rec);
      rec.runMs = sent;
      rec.tick = (65000 + 3 * k) & 0xffff; // wraps during the run
      rec.playerId = c;
      const bytes = new ArrayBuffer(CAR_STATE_BYTES);
      encodeCarState(rec, new DataView(bytes));
      const copies = sc.duplicates && rng.next() < sc.duplicates ? 2 : 1;
      for (let i = 0; i < copies; i++) atServer.push({ at: twoLegs ? up[c].release(sent) : sent, car: c, bytes });
    }
  });
  atServer.sort((a, b) => a.at - b.at);
  const out = atServer.map((p) => ({ at: down.release(p.at), car: p.car, bytes: p.bytes }));
  out.sort((a, b) => a.at - b.at);
  return out;
}

interface Viewer { fps: number; hitchChance: number }

interface NetResult {
  maxResidualSteady: number;
  maxResidualAll: number;
  p95ErrorSteady: number;
  p95ErrorAll: number;
  maxErrorSteady: number;
  /** Largest error 1-1.2 s (playback time) after a starved frame. */
  maxErrorAfterStall: number;
  /** p95 heading error (rad) over steady frames. */
  p95HeadingSteady: number;
  steadyFraction: number;
  starvedFraction: number;
  staleFraction: number;
  minDelay: number;
  maxDelay: number;
}

function newPose(): RemotePose {
  return { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false };
}

function runNet(sc: NetScenario, viewer: Viewer): NetResult {
  const n = sc.cars ?? 3;
  const rng = new Rng(sc.seed);
  const cars = Array.from({ length: n }, () => new SyntheticCar(rng, DURATION_MS, sc.speed ?? 40));
  const packets = buildPackets(sc, cars);
  const frames = frameTimes(viewer.fps, DURATION_MS, sc.seed + 7, viewer.hitchChance);
  const clock = createPlaybackClock();
  const trackers: InterpolatedCarTracker[] = cars.map(() => createInterpolatedCarTracker());
  const rec = newCarStateRecord();
  const truth = newCarStateRecord();
  const pose = newPose();
  const prev = cars.map(() => ({ has: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, lastStarved: -Infinity }));
  const steadyErr: number[] = [], allErr: number[] = [], heading: number[] = [];
  let maxResidualSteady = 0, maxResidualAll = 0, maxErrorSteady = 0, maxErrorAfterStall = 0;
  let steady = 0, starved = 0, stale = 0, total = 0;
  let minDelay = Infinity, maxDelay = -Infinity;
  let next = 0, prevT = 0, prevFrame = 0;
  for (const now of frames) {
    while (next < packets.length && packets[next].at <= now) {
      const p = packets[next++];
      expect(decodeCarState(new DataView(p.bytes), rec)).toBe(true);
      clock.observe(rec.runMs, p.at);
      trackers[p.car].push(rec);
    }
    const t = clock.advance(now, now - prevFrame, sc.watch ? trackers[0].lastRunMs + EXTRAPOLATE_LIMIT_MS : Infinity);
    const measured = now > (sc.warmupMs ?? WARMUP_MS);
    if (measured) {
      minDelay = Math.min(minDelay, now - t);
      maxDelay = Math.max(maxDelay, now - t);
    }
    for (let c = 0; c < n; c++) {
      const tr = trackers[c];
      const pv = prev[c];
      if (!tr.sample(t, pose)) continue;
      const isStarved = t > tr.lastRunMs;
      if (isStarved) pv.lastStarved = t;
      if (measured) {
        total++;
        if (isStarved) starved++;
        if (pose.stale) stale++;
        const disturbed = t - pv.lastStarved <= SETTLE_MS;
        if (!disturbed) steady++;
        if (pv.has) {
          const dt = (t - prevT) / 1000;
          const r = Math.hypot(
            pose.px - pv.x - 0.5 * (pv.vx + pose.vx) * dt,
            pose.py - pv.y - 0.5 * (pv.vy + pose.vy) * dt,
            pose.pz - pv.z - 0.5 * (pv.vz + pose.vz) * dt);
          maxResidualAll = Math.max(maxResidualAll, r);
          if (!disturbed) maxResidualSteady = Math.max(maxResidualSteady, r);
        }
        cars[c].state(t, truth);
        const err = Math.hypot(pose.px - truth.px, pose.py - truth.py, pose.pz - truth.pz);
        allErr.push(err);
        if (!disturbed) {
          steadyErr.push(err);
          maxErrorSteady = Math.max(maxErrorSteady, err);
          const dot = Math.abs(pose.qx * truth.qx + pose.qy * truth.qy + pose.qz * truth.qz + pose.qw * truth.qw);
          heading.push(2 * Math.acos(Math.min(1, dot)));
        }
        const since = t - pv.lastStarved;
        if (since > 1000 && since <= 1200) maxErrorAfterStall = Math.max(maxErrorAfterStall, err);
      }
      pv.has = true;
      pv.x = pose.px; pv.y = pose.py; pv.z = pose.pz;
      pv.vx = pose.vx; pv.vy = pose.vy; pv.vz = pose.vz;
    }
    prevT = t;
    prevFrame = now;
  }
  return {
    maxResidualSteady, maxResidualAll,
    p95ErrorSteady: percentile(steadyErr, 0.95),
    p95ErrorAll: percentile(allErr, 0.95),
    maxErrorSteady, maxErrorAfterStall,
    p95HeadingSteady: percentile(heading, 0.95),
    steadyFraction: steady / total,
    starvedFraction: starved / total,
    staleFraction: stale / total,
    minDelay, maxDelay,
  };
}

function describeNet(name: string, r: NetResult): string {
  return `[${name}] residual steady ${r.maxResidualSteady.toFixed(3)} m, all ${r.maxResidualAll.toFixed(3)} m; ` +
    `error p95 steady ${r.p95ErrorSteady.toFixed(3)} m, all frames ${r.p95ErrorAll.toFixed(3)} m, max steady ${r.maxErrorSteady.toFixed(3)} m, ` +
    `max 1 s after a stall ${r.maxErrorAfterStall.toFixed(3)} m; heading p95 ${(r.p95HeadingSteady * 1000).toFixed(2)} mrad; ` +
    `steady ${(100 * r.steadyFraction).toFixed(1)}%, starved ${(100 * r.starvedFraction).toFixed(1)}%, stale ${(100 * r.staleFraction).toFixed(1)}% of frames; ` +
    `delay ${r.minDelay.toFixed(0)}-${r.maxDelay.toFixed(0)} ms`;
}

/** The workstream-B exit profile: the bot faults (150 ms +-50 ms, a 200 ms stall every 5 s) on one leg. */
const botFaults: LinkProfile = { delayMs: 150, jitterMs: 50, stallEveryMs: 5000, stallMs: 200 };
const calm: LinkProfile = { delayMs: 30, jitterMs: 2, stallEveryMs: 0, stallMs: 0 };
const jittery: LinkProfile = { delayMs: 60, jitterMs: 40, stallEveryMs: 0, stallMs: 0 };
const reordering: LinkProfile = { delayMs: 80, jitterMs: 40, stallEveryMs: 0, stallMs: 0, reorder: true };

const viewers: [string, Viewer][] = [
  ['60 fps', { fps: 60, hitchChance: 0 }],
  ['15 fps', { fps: 15, hitchChance: 0 }],
  ['60 fps with 28-80 ms hitches', { fps: 60, hitchChance: 0.03 }],
];

describe('Playback timeline: 20 Hz, 150 ms +-50 ms with 200 ms stalls every 5 s (exit profile)', () => {
  for (const [vname, viewer] of viewers) {
    for (const seed of [1, 2]) {
      it(`residual under 0.1 m steady and 0.5 m at stall releases, error p95 under 0.1 m: ${vname}, seed ${seed}`, () => {
        const r = runNet({ name: 'exit', seed, legs: [botFaults] }, viewer);
        console.log(describeNet(`exit profile, ${vname}, seed ${seed}`, r));
        expect(r.maxResidualSteady).toBeLessThan(0.1);
        expect(r.maxResidualAll).toBeLessThan(0.5);
        expect(r.maxResidualAll).toBeLessThanOrEqual(MAX_FRAME_DEVIATION_M + 1e-9);
        expect(r.p95ErrorSteady).toBeLessThan(0.1);
        expect(r.p95ErrorAll).toBeLessThan(0.1);
        expect(r.maxErrorAfterStall).toBeLessThan(0.2);
        // The steady classification leaves most frames in.
        expect(r.steadyFraction).toBeGreaterThan(0.8);
        expect(r.minDelay).toBeGreaterThanOrEqual(80);
        expect(r.maxDelay).toBeLessThanOrEqual(MAX_PLAYBACK_DELAY_MS + 1);
      });
    }
  }

  // From the first second: the delay starts at what the first samples ask for (~250 ms) and only
  // lengthens at 2% once the stalls show up, so the first stalls do run playback past the newest
  // samples. Their releases are the < 0.5 m gate.
  for (const [vname, viewer] of viewers) {
    it(`stall releases while the delay is still lengthening: residual under 0.5 m, ${vname}`, () => {
      const r = runNet({ name: 'exit from start', seed: 1, legs: [botFaults], warmupMs: 1000 }, viewer);
      console.log(describeNet(`exit profile from the start, ${vname}`, r));
      expect(r.starvedFraction).toBeGreaterThan(0); // the releases did happen
      expect(r.maxResidualSteady).toBeLessThan(0.1);
      expect(r.maxResidualAll).toBeLessThan(0.5);
      expect(r.maxErrorAfterStall).toBeLessThan(0.2);
      expect(r.p95ErrorAll).toBeLessThan(0.1);
    });
  }

  it('a far-away room server (1.2 s late, +-100 ms) is shown from real samples, not guessed', () => {
    const far: LinkProfile = { delayMs: 1200, jitterMs: 100, stallEveryMs: 0, stallMs: 0 };
    const r = runNet({ name: 'far', seed: 5, legs: [far] }, viewers[0][1]);
    console.log(describeNet('1.2 s late', r));
    expect(r.starvedFraction).toBeLessThan(0.001);
    expect(r.p95ErrorAll).toBeLessThan(0.1);
  });

  // A long stall, seen the way the game shows it: the camera watches car 0, and the world waits at its
  // newest sample. Up to the longest delay nothing is guessed: no stale car, no correction afterwards.
  for (const [vname, viewer] of viewers) {
    it(`a 1.2 s stall every 10 s holds the world instead of guessing: error p95 under 0.1 m, ${vname}`, () => {
      const stalls: LinkProfile = { delayMs: 150, jitterMs: 50, stallEveryMs: 10_000, stallMs: 1200 };
      const r = runNet({ name: 'held stalls', seed: 3, legs: [stalls], watch: true, warmupMs: 1000 }, viewer);
      console.log(describeNet(`1.2 s stalls every 10 s, watched, ${vname}`, r));
      // The other cars, sent up to 50 ms before the watched one, while the world waits: at the first two stalls. The second
      // one finds the short delay again (a single standstill is forgotten soon); from then on the line counts as a bad one.
      expect(r.staleFraction).toBeLessThan(0.01);
      expect(runNet({ name: 'held stalls', seed: 3, legs: [stalls], watch: true, warmupMs: 25_000 }, viewer).staleFraction).toBe(0);
      expect(r.p95ErrorAll).toBeLessThan(0.1);
      expect(r.maxResidualAll).toBeLessThan(0.5);
    });
  }

  // Stalls longer than even the longest delay run playback up to ~700 ms past the newest sample (held,
  // stale), and the release brings a correction of 5-20 m, caught up at no more than 10 m/s (0.4 m per
  // frame), so for 1-2 s: only the per-frame residual is a gate here.
  for (const [vname, viewer] of viewers) {
    it(`stalls beyond the 3 s delay cap (3.6 s every 10 s): residual under 0.5 m at the releases, ${vname}`, () => {
      const longStalls: LinkProfile = { delayMs: 150, jitterMs: 50, stallEveryMs: 10_000, stallMs: 3600 };
      const r = runNet({ name: 'long stalls', seed: 3, legs: [longStalls], watch: true, warmupMs: 1000 }, viewer);
      console.log(describeNet(`3.6 s stalls every 10 s, ${vname}`, r));
      expect(r.starvedFraction).toBeGreaterThan(0.01);
      expect(r.staleFraction).toBeGreaterThan(0.01);
      expect(r.maxResidualAll).toBeLessThan(0.5);
      expect(r.maxDelay).toBeLessThanOrEqual(MAX_PLAYBACK_DELAY_MS + 1);
    });
  }
});

describe('Playback timeline: Hermite accuracy against the true car (40 m/s, lane changes)', () => {
  const cases: [string, NetScenario][] = [
    ['calm 30 +-2 ms', { name: 'calm', seed: 3, legs: [calm] }],
    ['jittery 60 +-40 ms, 3% lost', { name: 'jittery', seed: 4, legs: [jittery], dropRate: 0.03 }],
    ['reordered and duplicated 80 +-40 ms (not TCP)', { name: 'reorder', seed: 5, legs: [reordering], duplicates: 0.05 }],
  ];
  for (const [name, sc] of cases) {
    for (const [vname, viewer] of viewers.slice(0, 2)) {
      it(`p95 error under 0.1 m and residual under 0.1 m: ${name}, ${vname}`, () => {
        const r = runNet(sc, viewer);
        console.log(describeNet(`${name}, ${vname}`, r));
        expect(r.p95ErrorAll).toBeLessThan(0.1);
        expect(r.maxErrorSteady).toBeLessThan(0.1);
        expect(r.p95HeadingSteady).toBeLessThan(0.01);
        expect(r.maxResidualAll).toBeLessThan(sc.legs[0].reorder ? 0.5 : 0.1);
        // A lost sample at the latest arrival of the window can starve a frame or two.
        expect(r.starvedFraction).toBeLessThan(sc.dropRate ? 0.01 : 1e-9);
      });
    }
  }
});

describe('Playback timeline: both ends on the bot faults (2 x (150 ms +-50 ms), stalls on both legs)', () => {
  // A faulty rider watching a faulty driver: lateness ~300 ms, up to ~700 ms with stalls on both legs,
  // inside the 3 s delay cap. Workstream D's back-seat gate: the rider's view of the host car against
  // the driver's own pose at the same run time, p95 under 0.3 m.
  for (const [vname, viewer] of viewers) {
    for (const seed of [9, 10]) {
      it(`back-seat error p95 under 0.3 m, residual under 0.5 m: ${vname}, seed ${seed}`, () => {
        const r = runNet({ name: 'two-sided', seed, legs: [botFaults, botFaults] }, viewer);
        console.log(describeNet(`two-sided bot faults, ${vname}, seed ${seed}`, r));
        expect(r.p95ErrorAll).toBeLessThan(0.3);
        expect(r.maxResidualAll).toBeLessThan(0.5);
        expect(r.maxResidualSteady).toBeLessThan(0.1);
        expect(r.maxDelay).toBeLessThanOrEqual(MAX_PLAYBACK_DELAY_MS + 1);
      });
    }
  }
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

function runPause(keepSending: boolean, seed: number) {
  const pauseMs = 3000;
  const endMs = 12_000;
  const link = new FaultLink({ delayMs: 120, jitterMs: 30, stallEveryMs: 0, stallMs: 0 }, new Rng(seed));
  const rec = newCarStateRecord();
  const packets: { at: number; bytes: ArrayBuffer }[] = [];
  for (let k = 0; k * SEND_MS <= endMs; k++) {
    const sent = k * SEND_MS;
    if (!keepSending && sent > pauseMs) break;
    brakingState(sent, pauseMs, rec);
    rec.runMs = sent;
    rec.tick = 3 * k;
    const bytes = new ArrayBuffer(CAR_STATE_BYTES);
    encodeCarState(rec, new DataView(bytes));
    packets.push({ at: link.release(sent), bytes });
  }
  const clock = createPlaybackClock();
  const tracker = createInterpolatedCarTracker();
  const pose = newPose();
  const truth = newCarStateRecord();
  let next = 0, prevZ = NaN, prevV = 0, prevT = 0, maxResidual = 0, maxBack = 0, maxErr = 0, pausedSeenAt = -1;
  for (let f = 1; f * 1000 / 60 <= endMs + 1000; f++) {
    const now = f * 1000 / 60;
    while (next < packets.length && packets[next].at <= now) {
      decodeCarState(new DataView(packets[next].bytes), rec);
      clock.observe(rec.runMs, packets[next].at);
      tracker.push(rec);
      next++;
    }
    const t = clock.advance(now, 1000 / 60);
    if (!tracker.sample(t, pose)) continue;
    if (prevZ === prevZ) {
      maxResidual = Math.max(maxResidual, Math.abs(pose.pz - prevZ - 0.5 * (prevV + pose.vz) * (t - prevT) / 1000));
      maxBack = Math.max(maxBack, prevZ - pose.pz);
    }
    if (pausedSeenAt < 0 && (pose.flags & CAR_FLAG.PAUSED) !== 0) pausedSeenAt = t;
    // Error once the delay has settled (the first second plays from before the first sample).
    if (keepSending && t > 1000 && t < endMs - 200) {
      brakingState(t, pauseMs, truth);
      maxErr = Math.max(maxErr, Math.abs(pose.pz - truth.pz));
    }
    prevZ = pose.pz; prevV = pose.vz; prevT = t;
  }
  brakingState(endMs, pauseMs, truth);
  return { maxResidual, maxBack, maxErr, finalZ: pose.pz, stopZ: truth.pz, pausedSeenAt, pauseMs };
}

describe('Playback timeline: a car pausing at 35 m/s and braking to a stop', () => {
  it('follows the braking car exactly while its PAUSED frames keep coming, and shows the pause on time', () => {
    const r = runPause(true, 1);
    console.log(`[pause, sender keeps sending] max residual ${r.maxResidual.toFixed(4)} m, max error ${r.maxErr.toFixed(4)} m, ` +
      `final ${r.finalZ.toFixed(3)} m vs stop ${r.stopZ.toFixed(3)} m, PAUSED drawn from ${r.pausedSeenAt.toFixed(0)} ms`);
    expect(r.maxResidual).toBeLessThan(0.1);
    expect(r.maxErr).toBeLessThan(0.05);
    // Where the car comes to rest inside a segment, the cubic may settle back by a fraction of the
    // codec's 1 cm step.
    expect(r.maxBack).toBeLessThan(0.005);
    expect(r.finalZ).toBeCloseTo(r.stopZ, 1);
    // The flag appears on the playback timeline when the car paused, not when the frame arrived.
    expect(r.pausedSeenAt).toBeGreaterThanOrEqual(r.pauseMs);
    expect(r.pausedSeenAt).toBeLessThan(r.pauseMs + 20);
  });

  it('holds the car after a single PAUSED frame (hidden tab) without jumping back', () => {
    const r = runPause(false, 2);
    console.log(`[pause, one frame] max residual ${r.maxResidual.toFixed(4)} m, max backwards ${r.maxBack.toFixed(4)} m, final ${r.finalZ.toFixed(2)} m`);
    // Stopping dead from 35 m/s (a hidden tab runs no physics) is spread by the per-frame cap.
    expect(r.maxResidual).toBeLessThanOrEqual(MAX_FRAME_DEVIATION_M + 1e-9);
    expect(r.maxBack).toBeLessThan(1e-9);
    // Held where the PAUSED frame put it (35 m/s x 3 s).
    expect(r.finalZ).toBeCloseTo(105, 6);
  });
});

/**
 * A driver hides its tab at 31 m/s: its last frame carries PAUSED|GHOST and the full velocity, then
 * nothing for 5 s (a hidden tab runs no physics: the car is frozen where it was), then frames resume
 * from that same position at 0.4 m/s (the missed braking applied on resume), braking to a stop, and
 * the driver pulls away again a second later. `sameTick`: the PAUSED frame repeats the last regular
 * frame (same tick, run time and pose); otherwise it is a step of its own.
 */
function hiddenTabSample(t: number, out: CarStateRecord, hideAt: number, resumeAt: number): void {
  out.px = 3.7; out.py = 0.5; out.vx = 0; out.vy = 0;
  out.qx = 0; out.qy = 0; out.qz = 0; out.qw = 1; out.wx = 0; out.wy = 0; out.wz = 0;
  out.steer = 0; out.throttle = 0; out.brake = 0; out.flags = 0;
  const v0 = 31;
  const frozen = v0 * hideAt / 1000;
  if (t < resumeAt) {
    // Driving until the hide; while hidden, frozen where it was (with the velocity it had).
    out.pz = v0 * Math.min(t, hideAt) / 1000; out.vz = v0;
    return;
  }
  // Resumed: 0.4 m/s braking at 8 m/s^2 (stopped after 50 ms), then from resumeAt + 1000 pulling away at 3 m/s^2.
  const s = (t - resumeAt) / 1000;
  const stopS = 0.4 / 8;
  out.flags = CAR_FLAG.GHOST;
  if (s < stopS) {
    out.pz = frozen + 0.4 * s - 4 * s * s; out.vz = 0.4 - 8 * s; out.brake = 1;
  } else if (s < 1) {
    out.pz = frozen + 0.01; out.vz = 0; out.brake = 1;
  } else {
    out.pz = frozen + 0.01 + 1.5 * (s - 1) * (s - 1); out.vz = 3 * (s - 1); out.throttle = 1;
  }
}

function runHiddenTab(fps: number, latency: LinkProfile | null, sameTick: boolean, seed: number) {
  const hideAt = 3000, resumeAt = 8000, endMs = 12_000;
  const link = latency ? new FaultLink(latency, new Rng(seed)) : null;
  const rec = newCarStateRecord();
  const packets: { at: number; bytes: ArrayBuffer }[] = [];
  const send = (sent: number, tick: number, paused: boolean) => {
    hiddenTabSample(sent, rec, hideAt, resumeAt);
    rec.runMs = sent;
    rec.tick = tick & 0xffff;
    if (paused) rec.flags = CAR_FLAG.PAUSED | CAR_FLAG.GHOST;
    const bytes = new ArrayBuffer(CAR_STATE_BYTES);
    encodeCarState(rec, new DataView(bytes));
    packets.push({ at: link ? link.release(sent) : sent, bytes });
  };
  let tick = 100;
  for (let sent = 0; sent < hideAt || (sameTick && sent === hideAt); sent += SEND_MS) send(sent, tick += 3, false);
  // The PAUSED frame: repeating the last regular one, or a step of its own.
  send(hideAt, sameTick ? tick : (tick += 3), true);
  for (let sent = resumeAt; sent <= endMs; sent += SEND_MS) send(sent, tick += 3, false);

  const clock = createPlaybackClock();
  const tracker = createInterpolatedCarTracker();
  const pose = newPose();
  const truth = newCarStateRecord();
  let next = 0, prevT = NaN, maxResidual = 0, maxJumpAfterHide = 0, maxErrAfterResume = 0;
  let px = 0, py = 0, pz = 0, pvx = 0, pvy = 0, pvz = 0;
  const frameMs = 1000 / fps;
  for (let now = frameMs; now <= endMs; now += frameMs) {
    while (next < packets.length && packets[next].at <= now) {
      decodeCarState(new DataView(packets[next].bytes), rec);
      clock.observe(rec.runMs, packets[next].at);
      tracker.push(rec);
      next++;
    }
    const t = clock.advance(now, frameMs);
    if (!tracker.sample(t, pose)) continue;
    if (prevT === prevT) {
      const dt = (t - prevT) / 1000;
      const r = Math.hypot(pose.px - px - 0.5 * (pvx + pose.vx) * dt, pose.py - py - 0.5 * (pvy + pose.vy) * dt,
        pose.pz - pz - 0.5 * (pvz + pose.vz) * dt);
      maxResidual = Math.max(maxResidual, r);
      // From the moment the car froze until it pulls away again (1 s after the resume) it moves at most
      // 0.4 m/s: any displacement is a jump.
      if (prevT >= hideAt && t <= resumeAt + 1000) {
        maxJumpAfterHide = Math.max(maxJumpAfterHide, Math.hypot(pose.px - px, pose.py - py, pose.pz - pz));
      }
    }
    // Where the car really was: frozen while hidden, then resumed.
    if (t > hideAt + 500) {
      hiddenTabSample(t, truth, hideAt, resumeAt);
      maxErrAfterResume = Math.max(maxErrAfterResume, Math.abs(pose.pz - truth.pz));
    }
    px = pose.px; py = pose.py; pz = pose.pz; pvx = pose.vx; pvy = pose.vy; pvz = pose.vz; prevT = t;
  }
  return { maxResidual, maxJumpAfterHide, maxErrAfterResume };
}

describe('Playback timeline: a driver hides its tab at 31 m/s and comes back 5 s later', () => {
  for (const fps of [60, 15]) {
    for (const latency of [null, { delayMs: 150, jitterMs: 50, stallEveryMs: 0, stallMs: 0 } as LinkProfile]) {
      for (const sameTick of [true, false]) {
        const name = `${fps} fps, ${latency ? '150 +-50 ms' : 'no delay'}, PAUSED frame ${sameTick ? 'on the same tick' : 'on its own tick'}`;
        it(`holds the car where it froze: residual and jumps under 0.5 m around the resume (${name})`, () => {
          const r = runHiddenTab(fps, latency, sameTick, fps + (sameTick ? 1 : 2));
          console.log(`[hidden tab, ${name}] max residual ${r.maxResidual.toFixed(3)} m, max jump after the hide ` +
            `${r.maxJumpAfterHide.toFixed(3)} m, max error from 0.5 s after the hide ${r.maxErrAfterResume.toFixed(3)} m`);
          expect(r.maxResidual).toBeLessThanOrEqual(0.5);
          expect(r.maxJumpAfterHide).toBeLessThanOrEqual(0.5);
          // Drawn where it really was: frozen, then resumed (no catch-up from a coast).
          expect(r.maxErrAfterResume).toBeLessThan(0.05);
        });
      }
    }
  }
});
