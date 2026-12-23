// RemoteCarTracker.predict: where physics puts a friend's car (game/bumpCars.ts).
import { describe, expect, it } from 'vitest';
import { newPredictedCar } from '../../src/game/bumpCars';
import type { CarStateRecord, RemotePose } from '../../src/net/contracts';
import { createRemoteCarTracker, newCarStateRecord } from '../../src/net/index';
import { CAR_FLAG } from '../../src/net/protocol';

const newPose = (): RemotePose => ({ px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false });
const state = (runMs: number, over: Partial<CarStateRecord> = {}): CarStateRecord => ({ ...newCarStateRecord(), tick: Math.round(runMs * 0.06), runMs, pz: runMs * 0.04, vz: 40, ...over });

describe('predict', () => {
  it('says what a tracker that has just met the car would draw', () => {
    for (const [age, flags] of [[-30, 0], [0, 0], [120, 0], [249, 0], [400, 0], [90, CAR_FLAG.PAUSED]] as const) {
      const s = state(5000, { px: 2, vx: 1.5, wy: 0.4, flags, throttle: 0.5, brake: 0.25 }), a = createRemoteCarTracker(), b = createRemoteCarTracker();
      const pose = newPose(), at = newPredictedCar();
      a.push(s);
      b.push(s);
      expect(a.sample(5000 + age, pose)).toBe(true);
      expect(b.predict!(5000 + age, at)).toBe(true);
      for (const k of ['px', 'py', 'pz', 'qx', 'qy', 'qz', 'qw', 'vx', 'vy', 'vz'] as const) expect(at[k], `${k} at ${age} ms`).toBeCloseTo(pose[k], 9);
      expect([at.runMs, at.flags, at.throttle, at.brake]).toEqual([5000, flags, 0.5, 0.25]);
    }
  });

  it('knows nothing before the first state', () => {
    expect(createRemoteCarTracker().predict!(1000, newPredictedCar())).toBe(false);
  });

  it('takes the newest state at once, and leaves the drawn car alone', () => {
    const asked = createRemoteCarTracker(), left = createRemoteCarTracker(), at = newPredictedCar(), a = newPose(), b = newPose();
    for (let ms = 1000, k = 0; ms < 4000; ms += 1000 / 60, k++) {
      if (k % 3 === 0) {
        const s = state(Math.round(ms) - 80, { px: Math.sin(ms / 300), vx: Math.cos(ms / 300) * 3 });
        asked.push(s);
        left.push(s);
        asked.predict!(ms, at);
        expect(at.px).toBeCloseTo(s.px + s.vx * (ms - s.runMs) / 1000, 0);
      }
      for (let i = 0; i < 3; i++) asked.predict!(ms - i * 16, at);
      asked.sample(ms, a);
      left.sample(ms, b);
      expect(a).toEqual(b);
    }
  });

  /** What it says after states 50 ms apart with these speeds (left, ahead). */
  function changing(...speeds: [number, number][]): { ax: number; az: number; vz: number } {
    const t = createRemoteCarTracker(), at = newPredictedCar();
    speeds.forEach(([vx, vz], i) => t.push(state(1000 + 50 * i, { vx, vz })));
    t.predict!(1000 + 50 * speeds.length, at);
    return at;
  }

  it('says how the speed changes once two gaps agree on it, and leaves the speed as it was sent', () => {
    expect(changing([0, 40], [0.5, 40])).toMatchObject({ ax: 0, az: 0 }); // the first gap: who knows
    const bend = changing([0, 40], [0.5, 40], [0.9, 40]);
    expect(bend.ax).toBeCloseTo(8, 9); // the smaller of the two
    expect(bend.vz).toBe(40);
    expect(changing([0, 40], [0, 39.1], [0, 38.2]).az).toBeCloseTo(-18, 9); // full brakes at 140 km/h: tyres can do that there
    expect(changing([0, 40], [0.5, 40], [0.2, 40])).toMatchObject({ ax: 0, az: 0 }); // to and fro
  });

  it('does not carry a hit on', () => {
    expect(changing([0, 40], [0, 40], [0, 37])).toMatchObject({ ax: 0, az: 0 }); // hard, in the newest gap
    expect(changing([0, 40], [0, 37], [0, 37])).toMatchObject({ ax: 0, az: 0 }); // and in the one before
    expect(changing([0, 40], [0, 40], [0.7, 40])).toMatchObject({ ax: 0, az: 0 }); // a gentle one looks like steering, but only once
    const braking = changing([0, 40], [0, 39.4], [0.6, 38.8]); // pushed aside while it brakes
    expect(braking.az).toBeCloseTo(-12, 9);
    expect(braking.ax).toBeCloseTo(0, 9);
  });
});
