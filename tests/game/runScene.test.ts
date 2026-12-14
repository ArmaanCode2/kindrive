// BUG-010: the simulation's crash scene (ragdolls, traffic hits and claims, the car) must not leak from one
// run into the next for any role. The rule says when the game restarts the simulation as the run on screen
// changes; the simulation test checks that a restart leaves nothing of a spectated run behind.
import { beforeAll, describe, expect, it } from 'vitest';
import { sceneNeedsRestart } from '../../src/game/runScene';
import { BODY_ORIGIN_HEIGHT, Simulation } from '../../src/game/simulation';
import type { CrashReport } from '../../src/net/protocol';
import { initPhysics } from '../../src/physics/physics';
import { ROAD } from '../../src/world/road';

beforeAll(async () => {
  await initPhysics();
});

describe('sceneNeedsRestart', () => {
  it('restarts on every change of the run on screen, for every role', () => {
    expect(sceneNeedsRestart(1, 1, -1)).toBe(false); // same run
    expect(sceneNeedsRestart(-1, 1, -1)).toBe(true); // a viewer's (or waiting player's) new run
    expect(sceneNeedsRestart(1, 2, 1)).toBe(true); // a spectator into the next run
    expect(sceneNeedsRestart(1, -1, 1)).toBe(true); // back to the lobby (any role, crashed or not)
    expect(sceneNeedsRestart(-1, -1, -1)).toBe(false);
  });

  it('not when the session just put that run on the simulation (a driver: startRun reset it already)', () => {
    expect(sceneNeedsRestart(1, 2, 2)).toBe(false);
    expect(sceneNeedsRestart(-1, 3, 3)).toBe(false);
  });
});

describe('a spectated run leaves nothing behind', () => {
  it('spectate run 1 with remote crashes and claims -> lobby -> run 2: no ragdolls, no removed ids, car at its spawn', () => {
    const sim = new Simulation(42);
    sim.restartRun(7, 2);
    // Run 1 as a spectator: ragdolls of a remote crash hosted near the watched car, a claim applied.
    sim.hostRagdolls(5200);
    const p = sim.road.pointAt(5200, ROAD.laneOffset(2, -1));
    const crash: CrashReport = {
      px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 18, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1,
    };
    expect(sim.ejectOccupants(crash, 77, [0, 1]).length).toBe(2);
    for (let i = 0; i < 30; i++) sim.stepRagdolls();
    sim.applyClaim(123_456);
    expect(sim.snapshot.ragdollCount).toBe(2);
    expect(sim.snapshot.removedIds.size).toBe(1);
    // The run ends (lobby): the game restarts the scene on its spawn slot; then run 2 starts for the spectator.
    expect(sceneNeedsRestart(1, -1, -1)).toBe(true);
    sim.restartRun(sim.trafficSeed, 2);
    expect(sceneNeedsRestart(-1, 2, -1)).toBe(true);
    sim.restartRun(9, 2);
    expect(sim.snapshot.ragdollCount).toBe(0);
    expect(sim.snapshot.removedIds.size).toBe(0);
    expect(sim.snapshot.crash).toBeNull();
    expect(sim.worldZ()).toBeLessThan(100); // back at the start, not 5 km down the road
    sim.dispose();
  });
});
