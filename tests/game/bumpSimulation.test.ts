// Friends' cars one can bump into, inside the simulation (Simulation.setBumps): off unless asked for, never where a friend
// has to be driven through, and what they do to our car counts for the crash rules as any hit does.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Friend, StandIn } from '../../src/game/bumpCars';
import { BODY_ORIGIN_HEIGHT, REBASE_DISTANCE, Simulation } from '../../src/game/simulation';
import type { CarStateRecord } from '../../src/net/contracts';
import { createRemoteCarTracker, newCarStateRecord } from '../../src/net/index';
import { CAR_FLAG } from '../../src/net/protocol';
import { GROUP, groups, initPhysics, interacts } from '../../src/physics/physics';
import { CRASH_DV, HARD_HIT_DV } from '../../src/vehicle/crashDetector';
import { Road, ROAD } from '../../src/world/road';

beforeAll(async () => {
  await initPhysics();
});

const coast = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const friendGroups = groups(GROUP.FRIEND, GROUP.CAR);

/** Straight for a while from about `from` on. */
function straight(from: number): number {
  const road = new Road(42);
  for (let z = from; ; z += 5) {
    let most = 0;
    for (let d = 0; d <= 80; d += 10) most = Math.max(most, Math.abs(road.lateralBend(z + d)));
    if (most <= 0.0007) return z;
  }
}

/** Our car at `speed` on an empty road, `seconds` into the run, and a friend in slot 1 who drives as `tell` says. */
class Pair {
  readonly sim = new Simulation(42);
  readonly tracker = createRemoteCarTracker();
  readonly friend: StandIn;
  /** The line both start on: a point and a direction. */
  private readonly x: number;
  private readonly z: number;
  private readonly fx: number;
  private readonly fz: number;
  private readonly from: number;
  private tick = 0;

  constructor(speed: number, seconds = 10, z0 = straight(2600)) {
    const { sim } = this;
    sim.traffic.preStep = () => {}; // no traffic
    sim.restartRun(7, 0);
    sim.setBumps(true);
    const p = sim.road.pointAt(z0, ROAD.laneOffset(1, -1)), t = sim.road.tangent(z0), yaw = Math.atan2(t.x, t.z);
    sim.restoreCar({
      px: p.x, py: p.y + BODY_ORIGIN_HEIGHT, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
      vx: t.x * speed, vy: 0, vz: t.z * speed, wx: 0, wy: 0, wz: 0,
    });
    sim.syncRunTime(seconds);
    this.x = p.x; this.z = p.z; this.fx = t.x; this.fz = t.z;
    this.from = seconds;
    this.friend = sim.bumps!.friends[1];
    this.is({ inRun: true, direct: true, tracker: this.tracker });
  }

  is(what: Partial<Friend>): void {
    Object.assign(this.friend.friend, what);
  }

  /** The friend started `ahead` of our start and `left` of it and drives `speed` along the line; its state is from right now. */
  tell(ahead: number, left: number, speed: number, over: Partial<CarStateRecord> = {}): void {
    const { sim, fx, fz } = this, along = ahead + speed * (sim.runTime - this.from), yaw = Math.atan2(fx, fz);
    this.tracker.push({
      ...newCarStateRecord(), playerId: 1, tick: ++this.tick, runMs: Math.round(sim.runTime * 1000),
      px: this.x + fx * along + fz * left, py: sim.snapshot.carCurr.y, pz: this.z + fz * along - fx * left,
      qy: Math.sin(yaw / 2), qw: Math.cos(yaw / 2), vx: fx * speed, vz: fz * speed, ...over,
    });
  }

  get speed(): number {
    const v = this.sim.snapshot.velocity;
    return v.x * this.fx + v.z * this.fz;
  }
}

describe('bumping is off unless it is asked for', () => {
  it('then nothing of it exists, and our car touches no friend', () => {
    const sim = new Simulation(42), bodies = sim.physics.world.bodies.len();
    expect(sim.bumps).toBeNull();
    expect(interacts(sim.car.chassis.collisionGroups(), friendGroups)).toBe(false);
    sim.setBumps(false);
    expect(sim.physics.world.bodies.len()).toBe(bodies);
    sim.setBumps(true);
    expect(sim.physics.world.bodies.len()).toBeGreaterThan(bodies);
    sim.dispose();
  });

  it('on and off again: solid, then not; a ghost touches no friend either way', () => {
    const sim = new Simulation(42), touches = () => interacts(sim.car.chassis.collisionGroups(), friendGroups);
    sim.setBumps(true);
    expect(touches()).toBe(true);
    const bodies = sim.physics.world.bodies.len();
    sim.setPaused(true);
    expect(touches()).toBe(false);
    sim.setPaused(false);
    expect(touches()).toBe(false); // (still a ghost for a moment)
    sim.setBumps(false);
    expect(sim.bumps).toBeNull();
    sim.setBumps(true);
    expect(sim.physics.world.bodies.len()).toBe(bodies); // the same bodies again
    sim.dispose();
  });

  it('a stand-in touches cars only: no road, no traffic, no thrown-out people, no other stand-in', () => {
    for (const other of [GROUP.WORLD, GROUP.TRAFFIC, GROUP.RAGDOLL, GROUP.FRIEND]) expect(interacts(friendGroups, groups(other, 0xffff))).toBe(false);
    expect(interacts(friendGroups, groups(GROUP.CAR, 0xffff))).toBe(true);
  });
});

describe('who is solid', () => {
  /** A friend 8 m ahead for ten steps; `change` makes it special. Is there something to bump into? */
  function solid(change: (p: Pair) => void = () => {}, opts: { seconds?: number; ahead?: number; flags?: number } = {}): boolean {
    const p = new Pair(20, opts.seconds ?? 10);
    change(p);
    for (let k = 0; k < 10; k++) {
      p.tell(opts.ahead ?? 8, 0, 20, { flags: opts.flags ?? 0 });
      p.sim.step(coast);
    }
    const is = p.friend.solid;
    p.sim.dispose();
    return is;
  }

  it('a friend who drives near us', () => expect(solid()).toBe(true));
  it('nobody in the first 5 s of a run', () => {
    expect(solid(undefined, { seconds: 4 })).toBe(false);
    expect(solid(undefined, { seconds: 4.95 })).toBe(true); // ten steps later it is over
  });
  it('no paused friend, and no ghost', () => {
    expect(solid(undefined, { flags: CAR_FLAG.PAUSED })).toBe(false);
    expect(solid(undefined, { flags: CAR_FLAG.GHOST })).toBe(false);
  });
  it('nobody who is out of the run, or reached only through the room', () => {
    expect(solid((p) => p.is({ inRun: false }))).toBe(false);
    expect(solid((p) => p.is({ direct: false }))).toBe(false);
  });
  it('nobody further than 40 m away', () => {
    expect(solid(undefined, { ahead: 43 })).toBe(false);
    expect(solid(undefined, { ahead: 37 })).toBe(true);
  });
  it('nobody while we are paused ourselves', () => expect(solid((p) => p.sim.setPaused(true))).toBe(false));
  it('nobody we have not heard of for half a second', () => {
    const p = new Pair(20);
    p.tell(8, 0, 20);
    for (let k = 0; k < 10; k++) p.sim.step(coast);
    expect(p.friend.solid).toBe(true);
    for (let k = 0; k < 25; k++) p.sim.step(coast);
    expect(p.friend.solid).toBe(false);
    p.sim.dispose();
  });
  it('and nobody after a new start', () => {
    const p = new Pair(20);
    for (let k = 0; k < 5; k++) { p.tell(8, 0, 20); p.sim.step(coast); }
    expect(p.friend.solid).toBe(true);
    p.sim.restartRun(8, 0);
    expect(p.friend.solid).toBe(false);
    expect(p.friend.body.isEnabled()).toBe(false);
    p.sim.dispose();
  });
});

describe('what a bump does to us', () => {
  /** A friend `faster` than us runs into our back. */
  function hit(faster: number): { gained: number; hard: number; crashed: boolean; after: boolean } {
    const p = new Pair(20), { sim } = p;
    let hard = 0;
    for (let k = 0; k < 60 && p.friend.touches === 0; k++) {
      p.tell(-4.4 - 0.25 * faster, 0, 20 + faster);
      sim.step(coast);
      hard = Math.max(hard, sim.snapshot.hardHit);
    }
    expect(p.friend.touches).toBe(1);
    for (let k = 0; k < 8; k++) {
      sim.step(coast);
      hard = Math.max(hard, sim.snapshot.hardHit);
    }
    const r = { gained: p.speed - 20, hard, crashed: sim.snapshot.crash !== null, after: p.friend.solid };
    expect(sim.traffic.hits).toBe(0);
    expect(sim.snapshot.newHitCount).toBe(0); // no claim: it is no traffic
    sim.dispose();
    return r;
  }

  it('a gentle one: a push, and nothing else', () => {
    const r = hit(3);
    expect(r.gained).toBeGreaterThan(0.9);
    expect(r.gained).toBeLessThan(2);
    expect([r.hard, r.crashed, r.after]).toEqual([0, false, true]);
  });

  it('a hard one is a hard hit, as it is with traffic', () => {
    const r = hit(12);
    expect(r.hard).toBeGreaterThanOrEqual(HARD_HIT_DV);
    expect(r.hard).toBeLessThan(CRASH_DV);
    expect(r.crashed).toBe(false);
  });

  it('a very hard one ends the run, and then nobody can bump the wreck', () => {
    const r = hit(26);
    expect(r.crashed).toBe(true);
    expect(r.after).toBe(false);
  });

  it('the friend stays at our side when the floating origin moves', () => {
    const p = new Pair(30, 10, 3 * REBASE_DISTANCE - 30), { sim } = p; // (it moves after a second)
    let shifts = 0, off = 0, seen = 0;
    for (let k = 0; k < 90; k++) {
      p.tell(3, 3.2, 30);
      sim.step(coast);
      if (sim.lastShift !== 0) shifts++;
      if (!p.friend.solid) continue;
      seen++;
      const c = p.friend.curr, at = p.friend.at;
      off = Math.max(off, Math.hypot(c.x - at.px, c.z - at.pz), Math.abs(c.z - p.friend.prev.z - 0.5 * p.friend.v.z / 30));
    }
    expect(shifts).toBe(1);
    expect(seen).toBeGreaterThan(85);
    expect(off).toBeLessThan(0.05);
    sim.dispose();
  });
});
