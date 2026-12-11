import { describe, expect, it } from 'vitest';
import { BotMetrics, JumpMeter, findFailures, formatReport, type PoseLike } from '../../tools/metrics';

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

  it('does not fail a fast car whose raw move per frame is over 1 m', () => {
    const a = new BotMetrics('bot0', false);
    const b = new BotMetrics('bot1', false);
    a.slot = 0;
    b.slot = 1;
    cruise(a.meter(1), 50, 600, 0, 1, 1000 / 15);
    cruise(b.meter(0), 50, 600);
    expect(a.meter(1).maxJump).toBeGreaterThan(3);
    expect(findFailures([a, b], { jumpLimit: 1, minFrames: 300 })).toEqual([]);
  });
});
