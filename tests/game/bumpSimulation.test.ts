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
import { firstWorks } from '../../src/world/works';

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

  constructor(speed: number, seconds = 10, z0 = straight(2600), offset = ROAD.laneOffset(1, -1)) {
    const { sim } = this;
    sim.traffic.preStep = () => {}; // no traffic
    sim.restartRun(7, 0);
    sim.setBumps(true);
    const p = sim.road.pointAt(z0, offset), t = sim.road.tangent(z0), yaw = Math.atan2(t.x, t.z);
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
  tell(ahead: number, left: number, speed: number, over: Partial<CarStateRecord> = {}, tracker = this.tracker): void {
    const { sim, fx, fz } = this, along = ahead + speed * (sim.runTime - this.from), yaw = Math.atan2(fx, fz);
    tracker.push({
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
  it('no car that cannot be there like that', () => {
    const like = (over: (p: Pair) => Partial<CarStateRecord>): boolean => {
      const p = new Pair(20);
      for (let k = 0; k < 10; k++) { p.tell(8, 0, 20, over(p)); p.sim.step(coast); }
      const is = p.friend.solid;
      p.sim.dispose();
      return is;
    };
    expect(like(() => ({}))).toBe(true);
    expect(like(() => ({ vy: 20 }))).toBe(false);
    expect(like(() => ({ vz: 200 }))).toBe(false);
    expect(like(() => ({ wx: 14 }))).toBe(false);
    expect(like((p) => ({ py: p.sim.snapshot.carCurr.y + 1.6 }))).toBe(false);
    expect(like((p) => ({ py: p.sim.snapshot.carCurr.y - 1.4 }))).toBe(false);
    expect(like(() => ({ qx: 0, qy: 0, qz: Math.SQRT1_2, qw: Math.SQRT1_2 }))).toBe(false);
  });
  it('and one that says it stands a little higher, or rises, stands on the road all the same', () => {
    const p = new Pair(20);
    let y = 0;
    for (let k = 0; k < 30; k++) { p.tell(8, 0, 20, { py: p.sim.snapshot.carCurr.y + 0.9, vy: 11 }); p.sim.step(coast); y = Math.max(y, p.friend.curr.y - p.sim.snapshot.carCurr.y); }
    expect(p.friend.solid).toBe(true);
    expect(y).toBeLessThan(0.6);
    p.sim.dispose();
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

  /** Two seconds with friends who go where `tell` says (seconds since the start); the largest change of speed in a step, and how it ends. */
  function squeezed(p: Pair, speed: number, tell: (t: number) => void) {
    const { sim } = p, from = sim.runTime;
    const height = () => { const c = sim.snapshot.carCurr; return c.y - sim.road.elevation(c.z + sim.snapshot.originZ); }; // (the road goes up and down)
    const y = height();
    let was = p.speed, knock = 0, hard = 0, high = 0;
    for (let k = 0; k < 120; k++) {
      tell(sim.runTime - from);
      sim.step({ ...coast, throttle: 0.2 });
      knock = Math.max(knock, Math.abs(p.speed - was));
      was = p.speed;
      hard = Math.max(hard, sim.snapshot.hardHit);
      high = Math.max(high, Math.abs(height() - y));
    }
    const c = sim.snapshot.carCurr, off = sim.road.offsetAt(c.x, c.z + sim.snapshot.originZ);
    return { knock, hard, high, off, speed: p.speed / speed, crashed: sim.snapshot.crash !== null };
  }

  it('two friends at once, one before us and one behind: pressed, not thrown, and nobody is out', () => {
    const p = new Pair(20), other = createRemoteCarTracker(), back = p.sim.bumps!.friends[2];
    Object.assign(back.friend, { inRun: true, direct: true, tracker: other });
    const r = squeezed(p, 20, (t) => {
      p.tell(4.9 - Math.min(0.7, t), 0, 20); // each wants to be 20 cm inside our car
      p.tell(-4.9 + Math.min(0.7, t), 0, 20, {}, other);
    });
    expect(p.friend.touches).toBeGreaterThan(0);
    expect(back.touches).toBeGreaterThan(0);
    expect([r.crashed, r.hard]).toEqual([false, 0]);
    expect(r.knock).toBeLessThan(1.5);
    expect(r.high).toBeLessThan(0.4);
    expect(r.speed).toBeGreaterThan(0.85);
    expect(r.speed).toBeLessThan(1.15);
    p.sim.dispose();
  });

  /** The friend is right beside us, `offset` from the middle of the road, and as fast as we are. */
  function beside(p: Pair, offset: number): void {
    const { sim } = p, { road } = sim, c = sim.snapshot.carCurr, z = c.z + sim.snapshot.originZ, v = p.speed;
    const t = road.tangent(z), yaw = Math.atan2(t.x, t.z), left = offset - road.offsetAt(c.x, z); // (square to the road, which may run far to the side here)
    p.tell(0, 0, 0, { px: c.x + t.z * left, py: c.y, pz: z - t.x * left, qy: Math.sin(yaw / 2), qw: Math.cos(yaw / 2), vx: t.x * v, vz: t.z * v });
  }

  // Our side is a little less than half a metre from the wall, and the friend wants to push us a quarter of a metre into it.
  it.each([
    { wall: 'the barrier in the middle', face: 0.3, side: 1, z: () => straight(2600) },
    { wall: 'the wall of a tunnel', face: ROAD.outerEdge + 0.2, side: -1, z: () => firstWorks(42).tunnel + 60 },
  ])('between a friend and $wall: rubs along it, and is neither thrown nor out', ({ face, side, z }) => {
    const z0 = z(), ours = side > 0 ? -(face + 1.35) : -(face - 1.35);
    expect(z0).toBeGreaterThan(1000);
    const p = new Pair(20, 10, z0, ours);
    const r = squeezed(p, 20, (t) => beside(p, ours - side * Math.max(1.1, 2.3 - t)));
    expect(p.friend.touches).toBeGreaterThan(0);
    expect([r.crashed, r.hard]).toEqual([false, 0]);
    expect(r.high).toBeLessThan(0.4);
    expect(side * (-face - r.off)).toBeGreaterThan(0.6); // (its middle: it is still on the road's side of the wall)
    expect(r.speed).toBeGreaterThan(0.4);
    expect(r.speed).toBeLessThan(1.1);
    p.sim.dispose();
  });

  // The friend drives along the wall, half a metre from it, and we steer into it: its own page has it at the wall, so ours must, too.
  it.each([
    { wall: 'the rail', face: ROAD.outerEdge + 0.2, side: -1, z: () => straight(2600) },
    { wall: 'the barrier in the middle', face: 0.3, side: 1, z: () => straight(2600) },
    { wall: 'the wall of a tunnel', face: ROAD.outerEdge + 0.2, side: -1, z: () => firstWorks(42).tunnel + 60 },
  ])('we push the friend against $wall: it stays on the road, and we are held up there', ({ face, side, z }) => {
    const wall = side > 0 ? -(face + 0.9) : -(face - 0.9), ours = wall - side * 2.6, p = new Pair(20, 10, z(), ours), { sim } = p;
    let out = -Infinity, inside = 0;
    for (let k = 0; k < 90; k++) {
      beside(p, wall - side * 0.3);
      // Sideways at 6 m/s until they touch: then it is up to the cars.
      if (p.friend.touches === 0) {
        const v = sim.car.body.linvel(), t = sim.road.tangent(sim.worldZ()), across = v.x * t.z - v.z * t.x, more = side * 6 - across;
        sim.car.body.setLinvel({ x: v.x + t.z * more, y: v.y, z: v.z - t.x * more }, true);
      }
      sim.step({ ...coast, throttle: 0.2 });
      const c = p.friend.curr, o = sim.snapshot.carCurr, zero = sim.snapshot.originZ;
      if (p.friend.solid) out = Math.max(out, side * (sim.road.offsetAt(c.x, c.z + zero) - wall));
      inside = Math.max(inside, side * (sim.road.offsetAt(o.x, o.z + zero) - (wall - side * 1.8)));
    }
    expect(p.friend.touches).toBeGreaterThan(0);
    expect(out).toBeLessThan(0.2);
    expect(inside).toBeLessThan(0.45);
    expect(sim.snapshot.crash).toBeNull();
    p.sim.dispose();
  });

  it('they lean on each other when the news stop for a moment: afterwards the friend is solid again at once', () => {
    const p = new Pair(20), { sim } = p;
    let k = 0;
    const lean = (tell: boolean) => { if (tell) p.tell(0, 1.7, 20); sim.step({ ...coast, throttle: 0.15 }); k++; };
    for (let d = 0; d < 40; d++) { p.tell(0, 2.2 - Math.min(0.5, d / 60), 20); sim.step({ ...coast, throttle: 0.15 }); }
    expect(p.friend.touches).toBeGreaterThan(0);
    while (k < 39) lean(false); // 650 ms
    expect(p.friend.solid).toBe(false);
    const was = p.speed;
    for (let d = 0; d < 3; d++) lean(true);
    expect(p.friend.solid).toBe(true);
    let hard = 0;
    for (let d = 0; d < 60; d++) { lean(true); hard = Math.max(hard, sim.snapshot.hardHit); }
    expect(hard).toBe(0);
    expect(Math.abs(p.speed - was)).toBeLessThan(1.5);
    sim.dispose();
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
