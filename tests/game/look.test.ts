import { describe, expect, it } from 'vitest';
import { HEAD_YAW_LIMIT, headFromLook, scaleLook, smoothAngle, wrapAngle } from '../../src/game/look';
import { decodeHeadState, encodeHeadState, newHeadStateRecord } from '../../src/net/headState';
import { HEAD_STATE_BYTES } from '../../src/net/protocol';
import { newPosture, posture } from '../../src/render/lookRound';

describe('head direction from free-look', () => {
  const out = { yaw: 0, pitch: 0 };

  it('sends the cockpit free-look angles (yaw positive = left, pitch positive = up)', () => {
    headFromLook('cockpit', 0.8, -0.3, out);
    expect(out.yaw).toBeCloseTo(0.8, 9);
    expect(out.pitch).toBeCloseTo(-0.3, 9);
  });

  it('looks straight ahead in the chase views (free-look there orbits the camera, not the head)', () => {
    headFromLook('chase', 1.2, 0.4, out);
    expect(out).toEqual({ yaw: 0, pitch: 0 });
    headFromLook('wide', -1, 0.2, out);
    expect(out).toEqual({ yaw: 0, pitch: 0 });
  });

  it('clamps to what the head-direction frame can carry', () => {
    headFromLook('cockpit', 9, 3, out);
    expect(out.yaw).toBe(HEAD_YAW_LIMIT);
    expect(HEAD_YAW_LIMIT).toBeGreaterThan(Math.PI - 0.05);
    expect(out.pitch).toBeCloseTo(Math.PI / 2, 9);
    headFromLook('cockpit', Number.NaN, Number.NaN, out);
    expect(out).toEqual({ yaw: 0, pitch: 0 });
  });
});

describe('somebody who looks straight behind them', () => {
  it('is seen over the shoulder they turned over, however long they look', () => {
    const view = new DataView(new ArrayBuffer(HEAD_STATE_BYTES)), sent = newHeadStateRecord(), got = newHeadStateRecord();
    for (const way of [1, -1]) for (const from of [0, way * 1.5, way * 3]) {
      headFromLook('cockpit', way * 3.5, 0, sent); encodeHeadState(sent, view); expect(decodeHeadState(view, got)).toBe(true);
      let yaw = from;
      for (let i = 0; i < 1200; i++) { yaw = smoothAngle(yaw, got.yaw, 1 / 60); expect(Math.sign(yaw), `${from} to ${way * 3.5}, ${i}`).toBe(way); }
      for (const seat of [0, 1]) { const p = posture('swift', seat, yaw, newPosture()); expect(p.share).toBe(1); expect(Math.sign(p.head)).toBe(way); expect(Math.sign(p.body)).toBe(way); }
    }
  });
});

describe('angle smoothing', () => {
  it('wraps angles into (-PI, PI]', () => {
    expect(wrapAngle(3 * Math.PI / 2)).toBeCloseTo(-Math.PI / 2, 9);
    expect(wrapAngle(-3 * Math.PI / 2)).toBeCloseTo(Math.PI / 2, 9);
    expect(wrapAngle(0.5)).toBeCloseTo(0.5, 9);
  });

  it('approaches the received direction smoothly, the short way round', () => {
    const a = smoothAngle(0, 1, 1 / 60);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(1);
    // From just left of behind to just right of behind: through PI, not through 0.
    const b = smoothAngle(3.0, -3.0, 1 / 60);
    expect(Math.abs(b)).toBeGreaterThan(3.0);
    // Converges.
    let c = 0;
    for (let i = 0; i < 120; i++) c = smoothAngle(c, 1, 1 / 60);
    expect(c).toBeCloseTo(1, 3);
    // No time, no change; a long frame lands on the target.
    expect(smoothAngle(0.2, 1, 0)).toBe(0.2);
    expect(smoothAngle(0.2, 1, 10)).toBeCloseTo(1, 6);
  });
});

describe('mouse look settings', () => {
  it('scales both axes by the sensitivity and inverts the vertical one only', () => {
    const out = { x: 0, y: 0 };
    scaleLook(0.01, 0.02, 2, false, out);
    expect(out.x).toBeCloseTo(0.02, 9);
    expect(out.y).toBeCloseTo(0.04, 9);
    scaleLook(0.01, 0.02, 1, true, out);
    expect(out.x).toBeCloseTo(0.01, 9);
    expect(out.y).toBeCloseTo(-0.02, 9);
  });
});
