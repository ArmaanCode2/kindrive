// Ghost wrecks (P4): another player's crashed car snaps to the crash pose with a 100 ms blend and coasts
// on this client's timeline (E's model is injected); claimed traffic cars become ghost wrecks too, and the
// claimed id is hidden from the drawn schedule.
import { describe, expect, it } from 'vitest';
import { newWorldPose, type WorldPose } from '../../src/game/crashPorts';
import {
  GhostWrecks, scheduledCarLook, WRECK_BLEND_MS, WRECK_CORRECT_MS, WRECK_DESPAWN_BEHIND, WRECK_DESPAWN_REST_MS, type WreckModel,
} from '../../src/game/wrecks';
import { ghostWreckRestTime, PLAYER_REST_HEIGHT, trafficRestHeight } from '../../src/render/ghostWreck';
import { carsInRange, type TrafficCar } from '../../src/traffic/conveyor';
import type { CrashReport } from '../../src/net/protocol';

/** A crash with a sideways impact direction, so the +z velocity survives crashWreckStart unchanged. */
const state = (over: Partial<CrashReport> = {}): CrashReport => ({
  px: 0, py: 0.6, pz: 1000, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 10, wx: 0, wy: 0, wz: 0, dx: 1, dy: 0, dz: 0, ...over,
});

/** Test model: moves along +z at the state's vz for t seconds, keeps the rotation; records t and rest height. */
const times: number[] = [];
const rests: number[] = [];
const coast: WreckModel = (s, t, rest, out) => {
  times.push(t);
  rests.push(rest);
  out.px = s.px; out.py = s.py; out.pz = s.pz + s.vz * t;
  out.qx = s.qx; out.qy = s.qy; out.qz = s.qz; out.qw = s.qw;
  return out;
};

const pose = (over: Partial<WorldPose> = {}): WorldPose => ({ ...newWorldPose(), ...over });

describe('player wrecks', () => {
  it('coasts from the crash state on the timeline', () => {
    const w = new GhostWrecks();
    w.startPlayer(3, state(), 5000, 0, null);
    const out = newWorldPose();
    expect(w.playerPose(3, 7000, 1000, coast, out)).toBe(true);
    expect(out.pz).toBeCloseTo(1020, 9); // 2 s at 10 m/s
    expect(w.hasPlayer(3)).toBe(true);
    expect(w.hasPlayer(2)).toBe(false);
    expect(w.playerPose(2, 7000, 1000, coast, out)).toBe(false);
  });

  it('coasts from E\'s crash start (the speed into the obstacle taken out) at the player rest height', () => {
    const w = new GhostWrecks();
    w.startPlayer(1, state({ dx: 0, dz: 1 }), 5000, 0, null); // head-on: 10 m/s into the wall
    rests.length = 0;
    const out = newWorldPose();
    w.playerPose(1, 6000, 1000, coast, out);
    expect(out.pz).toBeLessThan(1000); // a small bounce back, not through the wall
    expect(rests).toEqual([PLAYER_REST_HEIGHT]);
  });

  it('never runs the model backwards (timeline before the crash, or NaN)', () => {
    const w = new GhostWrecks();
    w.startPlayer(1, state(), 5000, 0, null);
    times.length = 0;
    w.playerPose(1, 4000, 0, coast, newWorldPose());
    w.playerPose(1, Number.NaN, 0, coast, newWorldPose());
    expect(times).toEqual([0, 0]);
  });

  it('blends from the last drawn pose to the wreck over WRECK_BLEND_MS', () => {
    const w = new GhostWrecks();
    // The extrapolated car had run 4 m past the crash point.
    w.startPlayer(0, state({ vz: 0 }), 5000, 100, pose({ pz: 1004, px: 2 }));
    const out = newWorldPose();
    w.playerPose(0, 5000, 100, coast, out);
    expect(out.pz).toBeCloseTo(1004, 9);
    expect(out.px).toBeCloseTo(2, 9);
    w.playerPose(0, 5050, 100 + WRECK_BLEND_MS / 2, coast, out);
    expect(out.pz).toBeCloseTo(1002, 9);
    expect(out.px).toBeCloseTo(1, 9);
    w.playerPose(0, 5100, 100 + WRECK_BLEND_MS, coast, out);
    expect(out.pz).toBeCloseTo(1000, 9);
    expect(out.px).toBeCloseTo(0, 9);
  });

  it('blends the rotation along the short way and keeps it unit length', () => {
    const w = new GhostWrecks();
    const half = Math.SQRT1_2;
    // From a 90 degree yaw (stored with the opposite sign) back to identity.
    w.startPlayer(0, state({ vz: 0 }), 0, 0, pose({ qy: -half, qw: -half }));
    const out = newWorldPose();
    w.playerPose(0, 0, WRECK_BLEND_MS / 2, coast, out);
    expect(Math.hypot(out.qx, out.qy, out.qz, out.qw)).toBeCloseTo(1, 9);
    expect(Math.abs(out.qw)).toBeGreaterThan(0.9); // 45 degrees: cos(22.5) = 0.92
  });

  it('a frozen wreck (your own, from the physics wreck) stays where it is', () => {
    const w = new GhostWrecks();
    w.freezePlayer(4, pose({ px: 3, pz: 2500, qy: 1, qw: 0 }));
    const out = newWorldPose();
    times.length = 0;
    expect(w.playerPose(4, 99_999, 99_999, coast, out)).toBe(true);
    expect([out.px, out.pz, out.qy]).toEqual([3, 2500, 1]);
    expect(times).toEqual([]);
  });

  it('starting a slot twice keeps the first crash; reset clears all', () => {
    const w = new GhostWrecks();
    w.startPlayer(2, state({ pz: 100 }), 1000, 0, null);
    w.startPlayer(2, state({ pz: 900 }), 2000, 0, null);
    const out = newWorldPose();
    w.playerPose(2, 1000, 500, coast, out);
    expect(out.pz).toBe(100);
    w.reset();
    expect(w.hasPlayer(2)).toBe(false);
  });
});

describe('player wreck despawn', () => {
  it('goes once far behind the camera', () => {
    const w = new GhostWrecks();
    w.startPlayer(2, state({ vz: 0 }), 5000, 0, null);
    w.playerPose(2, 6000, 0, coast, newWorldPose()); // at z 1000
    w.despawnPlayers(6000, 1000 + WRECK_DESPAWN_BEHIND - 1);
    expect(w.hasPlayer(2)).toBe(true);
    w.despawnPlayers(6000, 1000 + WRECK_DESPAWN_BEHIND + 1);
    expect(w.hasPlayer(2)).toBe(false);
  });

  it('goes once at rest for WRECK_DESPAWN_REST_MS, and does not come back', () => {
    const w = new GhostWrecks();
    const s = state({ vz: 0 });
    w.startPlayer(2, s, 5000, 0, null);
    const restAt = 5000 + ghostWreckRestTime(s) * 1000;
    w.despawnPlayers(restAt + WRECK_DESPAWN_REST_MS - 1, 1000);
    expect(w.hasPlayer(2)).toBe(true);
    w.despawnPlayers(restAt + WRECK_DESPAWN_REST_MS + 1, 1000);
    expect(w.hasPlayer(2)).toBe(false);
    w.startPlayer(2, s, 5000, 0, null);
    expect(w.hasPlayer(2)).toBe(false);
  });

  it('our own frozen wreck goes WRECK_DESPAWN_REST_MS after it was first frozen, and freezing again does not revive it', () => {
    const w = new GhostWrecks();
    const p = pose({ pz: 1000 });
    w.freezePlayer(1, p, 10_000);
    w.freezePlayer(1, p, 20_000); // frozen every frame while we watch our ragdoll
    w.despawnPlayers(10_000 + WRECK_DESPAWN_REST_MS + 1, 1000);
    expect(w.hasPlayer(1)).toBe(false);
    w.freezePlayer(1, p, 80_000);
    expect(w.hasPlayer(1)).toBe(false);
    w.reset();
    w.freezePlayer(1, p, 0);
    expect(w.hasPlayer(1)).toBe(true);
  });
});

describe('a crashed car whose page says where it is', () => {
  it('is drawn there, keeps the time of its crash, and one that is gone or frozen stays so', () => {
    const w = new GhostWrecks(), out = newWorldPose();
    w.correctPlayer(2, state({ pz: 100, vz: 10 }), 5500, 5500, 0, coast);
    expect(w.hasPlayer(2)).toBe(false);
    w.startPlayer(2, state({ pz: 100, vz: 10 }), 5000, 0, null);
    w.correctPlayer(2, state({ pz: 120, vz: 4 }), 6000, 6000, 1000, coast);
    w.playerPose(2, 7000, 1000 + WRECK_CORRECT_MS, coast, out); expect(out.pz).toBeCloseTo(124, 6);
    expect(w.secondsSince(2, 7000)).toBeCloseTo(2, 6);
    w.freezePlayer(1, pose({ pz: 50 }), 6000);
    w.correctPlayer(1, state({ pz: 80 }), 6500, 6500, 1500, coast);
    w.playerPose(1, 7000, 2000, coast, out); expect(out.pz).toBe(50);
  });
});

describe('claimed traffic wrecks', () => {
  it('hides a claimed id and coasts its wreck from the claim state', () => {
    const w = new GhostWrecks();
    expect(w.isClaimed(77)).toBe(false);
    w.addTraffic(77, state({ pz: 300, vz: 5 }), 4000, 2, 6);
    expect(w.isClaimed(77)).toBe(true);
    expect(w.trafficCount).toBe(1);
    const t = w.trafficAt(0);
    expect([t.id, t.model, t.colorIndex]).toEqual([77, 2, 6]);
    const out = newWorldPose();
    rests.length = 0;
    w.trafficPose(0, 6000, 0, coast, out);
    expect(out.pz).toBeCloseTo(310, 9);
    expect(rests).toEqual([trafficRestHeight(2)]); // the claim state is the box centre: its own rest height
  });

  it('does not stop and leap when a note only says what was drawn already, and a small difference fades evenly', () => {
    const w = new GhostWrecks(), out = newWorldPose();
    w.addTraffic(77, state({ pz: 300, vz: 20 }), 4000, 2, 6);
    w.correctTraffic(77, state({ pz: 320, vz: 20 }), 5000, 5000, 1000, coast);
    for (let ms = 0; ms <= 300; ms += 50) { w.trafficPose(0, 5000 + ms, 1000 + ms, coast, out); expect(out.pz).toBeCloseTo(320 + 0.02 * ms, 6); }
    w.correctTraffic(77, state({ pz: 327, vz: 20 }), 5300, 5300, 1300, coast); // 1 m ahead of what is drawn
    let before = 326;
    for (let ms = 25; ms <= 300; ms += 25) { w.trafficPose(0, 5300 + ms, 1300 + ms, coast, out); const step = out.pz - before; expect(step).toBeGreaterThan(0.49); expect(step).toBeLessThan(0.64); before = out.pz; }
    expect(before).toBeCloseTo(333, 6);
  });

  it('goes on from where its simulation says it is, eased over, and lies still as told', () => {
    const w = new GhostWrecks(), out = newWorldPose();
    w.addTraffic(77, state({ pz: 300, vz: 5 }), 4000, 2, 6);
    w.correctTraffic(77, state({ pz: 312, vz: 3 }), 6000, 6200, 1000, coast); // drawn at 311 now, really at 312.6
    w.trafficPose(0, 6200, 1000, coast, out); expect(out.pz).toBeCloseTo(311, 6);
    w.trafficPose(0, 6200 + WRECK_CORRECT_MS / 2, 1000 + WRECK_CORRECT_MS / 2, coast, out); expect(out.pz).toBeGreaterThan(311.8); expect(out.pz).toBeLessThan(313);
    w.trafficPose(0, 6200 + WRECK_CORRECT_MS, 1000 + WRECK_CORRECT_MS, coast, out); expect(out.pz).toBeCloseTo(312 + 3 * (0.2 + WRECK_CORRECT_MS / 1000), 6);
    w.correctTraffic(77, state({ pz: 200, vz: 9 }), 5000, 7000, 2000, coast); // an older one that came late
    w.trafficPose(0, 7000, 2000, coast, out); expect(out.pz).toBeCloseTo(315, 6);
    const asleep = state({ pz: 316, qx: Math.SQRT1_2, qy: 0, qz: 0, qw: Math.SQRT1_2, vz: 0 });
    w.correctTraffic(77, asleep, 7000, 7000, 2000, coast);
    w.trafficPose(0, 60_000, 60_000, coast, out); expect([out.pz, out.qx, out.qw]).toEqual([316, Math.SQRT1_2, Math.SQRT1_2]); // on its nose, as it lies
    expect(w.trafficInRange(0, 315, 317)).toBe(true);
    w.correctTraffic(99, asleep, 7000, 7000, 2000, coast); // of a car nobody claimed: nothing
    expect(w.trafficCount).toBe(1);
  });

  it('marks our own claims (drawn as ghosts only once we stop simulating them)', () => {
    const w = new GhostWrecks();
    w.addTraffic(5, state(), 0, 1, 1, true);
    w.addTraffic(6, state(), 0, 1, 1);
    expect([w.trafficAt(0).own, w.trafficAt(1).own]).toEqual([true, false]);
    expect(w.isClaimed(5)).toBe(true);
  });

  it('culls by distance before running the model: the start plus the farthest it can slide', () => {
    const w = new GhostWrecks();
    w.addTraffic(1, state({ pz: 300, vz: 5 }), 0, 1, 1);
    w.addTraffic(2, state({ pz: 300, vz: 40 }), 0, 1, 1);
    expect(w.trafficInRange(0, 0, 1000)).toBe(true);
    expect(w.trafficInRange(0, 2000, 3000)).toBe(false);
    expect(w.trafficInRange(0, 320, 400)).toBe(false); // 5 m/s slides about 3 m
    expect(w.trafficInRange(1, 320, 400)).toBe(true); // 40 m/s slides about 51 m
    expect(w.trafficInRange(1, 400, 500)).toBe(false);
    expect(w.trafficInRange(1, -500, 250)).toBe(true); // reach counts both ways (a bounce, a reversing car)
  });

  it('ignores a second claim of the same id and keeps at most its capacity', () => {
    const w = new GhostWrecks(2);
    w.addTraffic(1, state(), 0, 0, 0);
    w.addTraffic(1, state({ pz: 5 }), 0, 0, 0);
    w.addTraffic(2, state(), 0, 0, 0);
    w.addTraffic(3, state(), 0, 0, 0); // full: still hidden from the schedule, just not drawn
    expect(w.trafficCount).toBe(2);
    expect(w.isClaimed(3)).toBe(true);
    w.reset();
    expect(w.isClaimed(1)).toBe(false);
    expect(w.trafficCount).toBe(0);
  });
});

describe('scheduledCarLook', () => {
  it('finds the model and colour of a scheduled car from its id alone', () => {
    const seed = 123456;
    const t = 37.5;
    const cars: TrafficCar[] = [];
    const n = carsInRange(seed, t, -400, 3000, cars);
    expect(n).toBeGreaterThan(20);
    const look = { model: -1, colorIndex: -1 };
    for (let i = 0; i < n; i++) {
      const c = cars[i];
      expect(scheduledCarLook(seed, c.id, t, look)).toBe(true);
      expect([look.model, look.colorIndex]).toEqual([c.model, c.colorIndex]);
      // At another time too (the slot keeps its car).
      expect(scheduledCarLook(seed, c.id, t + 20, look)).toBe(true);
      expect([look.model, look.colorIndex]).toEqual([c.model, c.colorIndex]);
    }
  });

  it('says false for an id that is no scheduled car', () => {
    const look = { model: -1, colorIndex: -1 };
    expect(scheduledCarLook(1, 99 * 16777216, 0, look)).toBe(false);
  });

  it('the traffic somebody hit goes when they are back on the road, what others hit stays, and what is told late of it is not drawn either', () => {
    const w = new GhostWrecks(), gone: number[] = [], left = () => Array.from({ length: w.trafficCount }, (_, i) => w.trafficAt(i).id).sort();
    for (const [id, by, ms] of [[1, 0, 1000], [2, 1, 1500], [3, 0, 2000], [4, 0, 9000], [5, 1, 2500]]) w.addTraffic(id, state(), ms, 1, 1, false, by);
    w.clearOf(0, Number.NEGATIVE_INFINITY);
    expect(left()).toEqual([1, 2, 3, 4, 5]);
    w.clearOf(0, 6000, (i) => gone.push(w.trafficAt(i).id));
    expect(gone.sort()).toEqual([1, 3]);
    expect(left()).toEqual([2, 4, 5]);
    w.addTraffic(6, state(), 5000, 1, 1, false, 0);
    expect(left()).toEqual([2, 4, 5]);
    for (const id of [1, 3, 6]) expect(w.isClaimed(id)).toBe(true); // (they do not come back on the schedule)
    w.reset();
    w.addTraffic(1, state(), 1000, 1, 1, false, 0);
    expect(left()).toEqual([1]); // another run
  });
});
