import { describe, expect, it } from 'vitest';
import { BotMetrics, ErrorStats, JumpMeter, PoseHistory, findFailures, formatReport, type PoseLike } from '../../tools/metrics';

const FRAME_MS = 1000 / 60;
const pose = (pz: number, vz: number, stale = false): PoseLike => ({ px: 1, py: 0, pz, vx: 0, vy: 0, vz, stale });

/** Feed a car moving at `speed` m/s for `frames` frames of `frameMs`, starting at frame `from`. */
function cruise(m: JumpMeter, speed: number, frames: number, from = 0, runId = 1, frameMs = FRAME_MS) {
  for (let i = from; i < from + frames; i++) m.observe(pose((speed * i * frameMs) / 1000, speed), i * frameMs, runId, true);
}

describe('JumpMeter', () => {
  it('reports the raw move of a smoothly moving car but no residual', () => {
    const m = new JumpMeter();
    cruise(m, 30, 120);
    expect(m.frames).toBe(120);
    expect(m.maxJump).toBeCloseTo(0.5, 6);
    expect(m.maxResidual).toBeLessThan(1e-9);
    expect(m.overLimit).toBe(0);
  });

  it('gates on the residual: a car at top speed, drawn at 15 fps, moves 3.8 m a frame without jumping', () => {
    const m = new JumpMeter(1);
    cruise(m, 57, 60, 0, 1, 1000 / 15);
    expect(m.maxJump).toBeCloseTo(3.8, 6);
    expect(m.maxResidual).toBeLessThan(1e-9);
    expect(m.overLimit).toBe(0);
  });

  it('catches a teleport and remembers when it happened', () => {
    const m = new JumpMeter(1);
    cruise(m, 30, 60);
    m.observe(pose(30 + 2, 30), 60 * FRAME_MS, 3, true); // 2 m ahead of where it should be
    expect(m.maxJump).toBeCloseTo(2.5, 6);
    expect(m.maxResidual).toBeCloseTo(2, 6);
    expect(m.overLimit).toBe(1);
    expect(m.worstRunId).toBe(3);
    expect(m.worstRunMs).toBeCloseTo(1000, 6);
  });

  it('does not count the jump across a break (new run, car not drawn)', () => {
    const m = new JumpMeter();
    cruise(m, 30, 60);
    m.break();
    m.observe(pose(-500, 30), 0, 2, true);
    expect(m.maxJump).toBeCloseTo(0.5, 6);
    expect(m.frames).toBe(61);
  });

  it('leaves excluded frames out but measures the next frame against the last excluded one', () => {
    const m = new JumpMeter(1);
    cruise(m, 30, 10);
    m.exclude(pose(400, 30), 10 * FRAME_MS); // a snap in an excluded frame
    m.observe(pose(400.5, 30), 11 * FRAME_MS, 1, true);
    expect(m.excluded).toBe(1);
    expect(m.frames).toBe(12);
    expect(m.maxResidual).toBeLessThan(1e-9);
    m.observe(pose(410, 30), 12 * FRAME_MS, 1, true); // and a jump right after is caught
    expect(m.overLimit).toBe(1);
  });

  it("allows for the viewer's designed clock slew but counts a jump of the viewer's run clock", () => {
    const m = new JumpMeter(1);
    // 15 fps viewer whose run clock runs 10% fast (slewing): the car moves with the run time drawn.
    for (let i = 0; i < 60; i++) m.observe(pose((50 * i * 73.3) / 1000, 50), i * 73.3, 1, true, i * 66.7);
    expect(m.maxResidual).toBeLessThan(0.01);
    // Then the viewer's clock snaps 250 ms in one frame: the car is seen to jump 12.5 m.
    m.observe(pose((50 * (59 * 73.3 + 66.7 + 250)) / 1000, 50), 59 * 73.3 + 66.7 + 250, 1, true, 60 * 66.7);
    expect(m.maxResidual).toBeCloseTo(12.5, 1);
    expect(m.overLimit).toBe(1);
  });

  it('adds up stale time only for frames flagged stale while counting is on', () => {
    const m = new JumpMeter();
    m.observe(pose(0, 0, true), 0, 1, true);
    for (let i = 1; i <= 30; i++) m.observe(pose(0, 0, true), i * FRAME_MS, 1, true); // 0.5 s stale
    for (let i = 31; i <= 60; i++) m.observe(pose(0, 0, true), i * FRAME_MS, 1, false); // not counted
    for (let i = 61; i <= 90; i++) m.observe(pose(0, 0, false), i * FRAME_MS, 1, true);
    expect(m.staleMs).toBeCloseTo(500, 6);
  });
});

function sampleBots(): BotMetrics[] {
  const a = new BotMetrics('bot0', false);
  const b = new BotMetrics('bot1', true);
  a.slot = 0;
  b.slot = 1;
  a.sent = b.sent = 600;
  cruise(a.meter(1), 30, 600);
  cruise(b.meter(0), 33, 600);
  a.runs.push({ runId: 1, seed: 11 }, { runId: 2, seed: 22 });
  b.runs.push({ runId: 1, seed: 11 }, { runId: 2, seed: 22 });
  return [a, b];
}

describe('report and failures', () => {
  it('prints a row per bot and residual and raw jump matrices', () => {
    const text = formatReport(sampleBots(), 1);
    expect(text).toContain('bot0');
    expect(text).toContain('bot1');
    expect(text).toMatch(/resid m/);
    expect(text).toMatch(/raw jump m/);
    expect(text).toContain('0.50');
    expect(text).toContain('0.55');
  });

  it('passes a clean run', () => {
    expect(findFailures(sampleBots(), { jumpLimit: 1, minFrames: 300 })).toEqual([]);
  });

  it('fails on errors, residual jumps over the limit, and pairs that saw too few frames', () => {
    const bots = sampleBots();
    bots[1].errors.push('fatal ROOM_FULL: full');
    bots[0].meter(1).observe(pose(1000, 30), 600 * FRAME_MS, 2, true);
    const failures = findFailures(bots, { jumpLimit: 1, minFrames: 300 });
    expect(failures.some((f) => f.includes('bot1') && f.includes('ROOM_FULL'))).toBe(true);
    expect(failures.some((f) => f.includes('bot0') && f.includes('car 1') && f.includes('beyond its own motion'))).toBe(true);
    expect(findFailures(sampleBots(), { jumpLimit: 1, minFrames: 1000 }).length).toBe(2);
  });

  it('only bots that had a car must be drawn, and frames on the playback timeline count', () => {
    const [a, b] = sampleBots();
    const rider = new BotMetrics('bot2', true);
    rider.slot = 2; // never drove: nobody has to draw it
    cruise(rider.viewMeter(0), 30, 400);
    cruise(rider.viewMeter(1), 30, 100);
    const failures = findFailures([a, b, rider], { jumpLimit: 1, minFrames: 300 });
    expect(failures).toEqual(['bot2 drew car 1 (bot1) for only 100 frames (need 300)']);
    cruise(rider.meter(1), 30, 250); // as a driver earlier in the run
    expect(findFailures([a, b, rider], { jumpLimit: 1, minFrames: 300 })).toEqual([]);
  });

  it('prints the riders-and-spectators table and the P3 table', () => {
    const [a, b] = sampleBots();
    const rider = new BotMetrics('bot2', true);
    rider.slot = 2;
    rider.viewFrames = 400;
    rider.statuses.push('riding', 'spectating');
    rider.denied.push('seat-taken');
    cruise(rider.viewMeter(0), 30, 400);
    for (let i = 0; i < 100; i++) rider.nearMiss.add(0.1);
    rider.nearMiss.add(0.9);
    const text = formatReport([a, b, rider], 1);
    expect(text).toContain('riders and spectators, playback timeline');
    expect(text).toContain('riding>spectating');
    expect(text).toContain('seat-taken');
    expect(text).toMatch(/bot2 +2 +yes +riding>spectating +400/);
  });

  it('does not fail a fast car whose raw move per frame is over 1 m', () => {
    const a = new BotMetrics('bot0', false);
    const b = new BotMetrics('bot1', false);
    a.slot = 0;
    b.slot = 1;
    a.sent = b.sent = 600;
    cruise(a.meter(1), 50, 600, 0, 1, 1000 / 15);
    cruise(b.meter(0), 50, 600);
    expect(a.meter(1).maxJump).toBeGreaterThan(3);
    expect(findFailures([a, b], { jumpLimit: 1, minFrames: 300 })).toEqual([]);
  });
});

describe('ErrorStats (near-miss distribution)', () => {
  it('gives conservative quantiles from 5 mm bins, and the max', () => {
    const e = new ErrorStats();
    expect(Number.isNaN(e.quantile(0.95))).toBe(true);
    for (let i = 0; i < 95; i++) e.add(0.1);
    for (let i = 0; i < 5; i++) e.add(2);
    expect(e.count).toBe(100);
    expect(e.quantile(0.5)).toBeCloseTo(0.105, 6);
    expect(e.quantile(0.95)).toBeCloseTo(0.105, 6);
    expect(e.quantile(0.96)).toBeCloseTo(2, 6);
    expect(e.max).toBe(2);
    expect(e.mean).toBeCloseTo(0.195, 6);
  });

  it('puts errors beyond 5 m in an overflow bin reported as the max, and ignores NaN', () => {
    const e = new ErrorStats();
    e.add(Number.NaN);
    e.add(12);
    expect(e.count).toBe(1);
    expect(e.quantile(0.95)).toBe(12);
  });
});

describe('PoseHistory (driver ground truth)', () => {
  it('interpolates the recorded pose at a run time, within the record and the run only', () => {
    const h = new PoseHistory();
    for (let i = 0; i <= 60; i++) h.record(4, i * FRAME_MS, 1, 0, (40 * i * FRAME_MS) / 1000);
    const out = { x: 0, y: 0, z: 0 };
    expect(h.at(4, 500, out)).toBe(true);
    expect(out.z).toBeCloseTo(20, 9);
    expect(out.x).toBe(1);
    expect(h.at(4, 1000 + 1, out)).toBe(false); // newer than the last record
    expect(h.at(4, -1, out)).toBe(false);
    expect(h.at(5, 500, out)).toBe(false); // another run
  });

  it('keeps only the last 1024 records, and starts afresh on a new run or when run time jumps back', () => {
    const h = new PoseHistory();
    for (let i = 0; i < 2000; i++) h.record(1, i * 10, 0, 0, i);
    expect(h.size).toBe(1024);
    const out = { x: 0, y: 0, z: 0 };
    expect(h.at(1, 500, out)).toBe(false);
    expect(h.at(1, 19_000, out)).toBe(true);
    expect(out.z).toBeCloseTo(1900, 9);
    h.record(1, 100, 0, 0, 0); // run time went far back
    expect(h.size).toBe(1);
    h.record(2, 200, 0, 0, 0);
    expect(h.runId).toBe(2);
    expect(h.size).toBe(1);
  });

  it('skips a frame whose run time did not advance (no physics step that frame, or a small slew back)', () => {
    const h = new PoseHistory();
    h.record(1, 1000, 0, 0, 40);
    h.record(1, 1000, 0, 0, 40); // a frame without a step
    h.record(1, 998.5, 0, 0, 40); // the clock slewed back 1.5 ms
    h.record(1, 1016.7, 0, 0, 40.668);
    expect(h.size).toBe(2);
    const out = { x: 0, y: 0, z: 0 };
    expect(h.at(1, 1008.35, out)).toBe(true);
    expect(out.z).toBeCloseTo(40.334, 6);
  });
});
